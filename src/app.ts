import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { ZodError } from 'zod';
import { loadConfig, type Config } from './config.js';
import { createDb, type DbHandle } from './db/index.js';
import { AppError } from './lib/errors.js';
import { createPaymentProvider, type PaymentProvider } from './providers/payments.js';
import { createInsuranceProvider, type InsuranceProvider } from './providers/insurance.js';
import type { Ctx } from './domain/bookings.js';
import { catalogRoutes } from './routes/catalog.js';
import { bookingRoutes, webhookRoutes } from './routes/bookings.js';
import { contentRoutes } from './routes/content.js';
import { adminRoutes } from './routes/admin.js';
import { devRoutes } from './routes/dev.js';
import { MockProvider } from './providers/payments.js';

export async function buildApp(opts: { cfg?: Config; handle?: DbHandle; payments?: PaymentProvider; insurance?: InsuranceProvider } = {}) {
  const cfg = opts.cfg ?? loadConfig();
  const handle = opts.handle ?? (await createDb(cfg));
  const ctx: Ctx = { db: handle.db, cfg, payments: opts.payments ?? createPaymentProvider(cfg), insurance: opts.insurance ?? createInsuranceProvider() };

  const app = Fastify({ logger: cfg.NODE_ENV === 'test' ? false : { redact: ['req.headers.authorization'] }, trustProxy: true, bodyLimit: 1_000_000 });
  await app.register(helmet);
  await app.register(cors, { origin: cfg.CORS_ORIGINS.split(',').map((o) => o.trim()), methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] });
  await app.register(rateLimit, { max: 300, timeWindow: '1 minute' });

  // Acepta POST con content-type JSON y cuerpo vacío (p. ej. /cancel); el webhook usa su propio parser de cuerpo crudo
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    if (!body) return done(null, {});
    try { done(null, JSON.parse(body as string)); } catch { done(new AppError(400, 'invalid_json', 'JSON inválido')); }
  });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: { code: 'validation_error', message: 'Datos inválidos', details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) } });
    if (err instanceof AppError) return reply.code(err.status).send({ error: { code: err.code, message: err.message, details: err.details } });
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) app.log.error(err);
    return reply.code(status).send({ error: { code: status === 429 ? 'rate_limited' : 'internal_error', message: status >= 500 ? 'Error interno' : (err as Error).message } });
  });

  // BOOK-21: fuera de producción (staging) ninguna página se indexa en Google
  if (cfg.NODE_ENV !== 'production') app.addHook('onSend', async (_req, reply) => { reply.header('X-Robots-Tag', 'noindex, nofollow'); });
  
  app.get('/health', async () => ({ ok: true }));
  await app.register(catalogRoutes(ctx), { prefix: '/v1' });
  await app.register(bookingRoutes(ctx), { prefix: '/v1' });
  await app.register(webhookRoutes(ctx), { prefix: '/v1' });
  await app.register(contentRoutes(ctx), { prefix: '/v1' });
  await app.register(adminRoutes(ctx), { prefix: '/v1/admin' });
  // Solo staging/desarrollo con pagos simulados: playground didáctico + simulador de pago
  if (cfg.NODE_ENV !== 'production' && ctx.payments instanceof MockProvider) await app.register(devRoutes(ctx, ctx.payments));
  app.addHook('onClose', async () => { await handle.close(); });
  return { app, ctx, handle };
}
