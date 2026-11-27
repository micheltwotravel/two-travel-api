import type { FastifyPluginAsync } from 'fastify';
import { readFile } from 'node:fs/promises';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import * as s from '../db/schema.js';
import { handlePaymentEvent, type Ctx } from '../domain/bookings.js';
import type { MockProvider } from '../providers/payments.js';
import { notFound } from '../lib/errors.js';

/** NUNCA se registra en producción ni con Stripe real (ver app.ts). */
export const devRoutes = (ctx: Ctx, _mock: MockProvider): FastifyPluginAsync => async (app) => {
  const page = new URL('../../public/playground.html', import.meta.url);
  app.get('/playground', async (_req, reply) => reply.type('text/html; charset=utf-8').header('content-security-policy', "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'").send(await readFile(page, 'utf8')));

  // Sitio de staging (pantallas del diseño de Figma contra esta misma API). Rutas SPA + estáticos.
  const site = new URL('../../public/site/', import.meta.url);
  const csp = "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; img-src 'self' data:";
  const index = async (_req: unknown, reply: any) => reply.type('text/html; charset=utf-8').header('content-security-policy', csp).send(await readFile(new URL('index.html', site), 'utf8'));
  for (const p of ['/', '/villas', '/villas/:slug', '/checkout', '/trip', '/experiences', '/boats', '/services', '/experiences/:slug', '/boats/:slug', '/services/:slug', '/occasions', '/journal', '/journal/:slug']) app.get(p, index);
  app.get('/site/:file', async (req, reply) => {
    const f = (req.params as { file: string }).file;
    if (!['app.js', 'style.css'].includes(f)) throw notFound('Archivo');
    return reply.type(f.endsWith('.js') ? 'text/javascript' : 'text/css').send(await readFile(new URL(f, site), 'utf8'));
  });

  // Hace lo mismo que haría Stripe al cobrar: llama al mismo manejador del webhook
  app.post('/v1/dev/simulate-payment', async (req) => {
    const b = z.object({ code: z.string(), outcome: z.enum(['success', 'fail']).default('success') }).parse(req.body);
    const [booking] = await ctx.db.select().from(s.bookings).where(eq(s.bookings.code, b.code.toUpperCase())).limit(1);
    if (!booking?.stripePaymentIntentId) throw notFound('Reserva con pago pendiente');
    return handlePaymentEvent(ctx, { id: 'evt_dev_' + Date.now() + Math.random(), type: b.outcome === 'success' ? 'payment.succeeded' : 'payment.failed', intentId: booking.stripePaymentIntentId, amountCents: booking.totalCents });
  });
};
