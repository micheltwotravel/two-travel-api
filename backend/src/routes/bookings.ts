import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { buildQuote, cancelBooking, createBooking, getBookingByCode, handlePaymentEvent, type Ctx } from '../domain/bookings.js';
import { createExperienceRequest, addItemToBooking } from '../domain/experienceBookings.js';
import { isIsoDate } from '../lib/dates.js';
import { AppError } from '../lib/errors.js';

const date = z.string().refine(isIsoDate, 'YYYY-MM-DD');
const addOn = z.object({ experienceSlug: z.string(), format: z.enum(['private', 'shared']).optional(), date: date.optional(), units: z.number().int().min(1).max(20).optional() });
const quoteBody = z.object({ villaSlug: z.string(), checkIn: date, checkOut: date, guests: z.number().int().min(1).max(60), addOns: z.array(addOn).max(10).optional(), insurance: z.boolean().optional() });
const lead = z.object({ name: z.string().trim().min(1).max(120), email: z.email().max(200), phone: z.string().trim().max(40).optional() });
const traveler = z.object({ firstName: z.string().trim().min(1).max(80), lastName: z.string().trim().min(1).max(80), dateOfBirth: date.optional(), email: z.email().optional(), countryOfResidence: z.string().length(2).optional() });
const bookingBody = quoteBody.extend({ lead, travelers: z.array(traveler).max(60).optional(), specialRequests: z.string().max(2000).optional(), insuranceDisclosureAccepted: z.boolean().optional() });

const serializeQuote = (q: Awaited<ReturnType<typeof buildQuote>>) => ({
  villa: { slug: q.villa.slug, name: q.villa.name, bookingMode: q.villa.bookingMode },
  currency: q.currency, lines: q.lines, nightly: q.nightly, cancellation: q.cancellation,
  addOns: q.addOns.map((a) => ({ slug: a.exp.slug, name: a.exp.name, format: a.format, date: a.date, quantity: a.quantity, unitPriceCents: a.unitPriceCents, totalCents: a.totalCents })),
  insurance: q.insurance ? { provider: q.insurance.provider, planCode: q.insurance.planCode, premiumCents: q.insurance.premiumCents, disclosure: q.insurance.disclosure } : null,
});

export const bookingRoutes = (ctx: Ctx): FastifyPluginAsync => async (app) => {
  // Resumen de precio en vivo para el checkout (pasos 1–3 y panel "Price details")
  app.post('/quotes', async (req) => serializeQuote(await buildQuote(ctx, quoteBody.parse(req.body))));

  app.post('/bookings', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const out = await createBooking(ctx, bookingBody.parse(req.body));
    return reply.code(201).send(out);
  });

  app.post('/experience-bookings', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const b = z.object({ experienceSlug: z.string(), date, guests: z.number().int().min(1), format: z.enum(['private', 'shared']).optional(), units: z.number().int().min(1).optional(), lead, specialRequests: z.string().max(2000).optional() }).parse(req.body);
    return reply.code(201).send(await createExperienceRequest(ctx, b));
  });

  const tokenQ = z.object({ token: z.string().min(10) });
  app.get<{ Params: { code: string } }>('/bookings/:code', async (req) => getBookingByCode(ctx.db, req.params.code.toUpperCase(), tokenQ.parse(req.query).token));
  app.post<{ Params: { code: string } }>('/bookings/:code/items', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const b = z.object({ experienceSlug: z.string(), date, guests: z.number().int().min(1), format: z.enum(['private', 'shared']).optional(), units: z.number().int().min(1).optional() }).parse(req.body);
    return reply.code(201).send(await addItemToBooking(ctx, req.params.code.toUpperCase(), tokenQ.parse(req.query).token, b));
  });
  app.post<{ Params: { code: string } }>('/bookings/:code/cancel', async (req) => cancelBooking(ctx, req.params.code.toUpperCase(), tokenQ.parse(req.query).token));
};

/** Webhook de pagos: necesita el cuerpo crudo para validar la firma. */
export const webhookRoutes = (ctx: Ctx): FastifyPluginAsync => async (app) => {
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => done(null, body));
  app.post('/webhooks/payments', async (req, reply) => {
    const sig = (req.headers['stripe-signature'] ?? req.headers['x-mock-signature']) as string | undefined;
    let ev;
    try { ev = ctx.payments.parseWebhook(req.body as string, sig); } catch { throw new AppError(400, 'bad_signature', 'Firma inválida'); }
    const r = await handlePaymentEvent(ctx, ev);
    return reply.send({ received: true, ...r });
  });
};
