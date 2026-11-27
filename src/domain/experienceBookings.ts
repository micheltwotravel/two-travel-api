import { and, eq } from 'drizzle-orm';
import { timingSafeEqual } from 'node:crypto';
import * as s from '../db/schema.js';
import type { Db } from '../db/index.js';
import type { Ctx } from './bookings.js';
import { badRequest, notFound } from '../lib/errors.js';
import { accessToken, bookingCode } from '../lib/ids.js';
import { isIsoDate, today } from '../lib/dates.js';
import { quoteExperience } from './pricing.js';

/**
 * Reserva de una experiencia/barco sin villa ("BOOK NOW" en la página de producto).
 * No hay modelo de capacidad ni calendario de operadores todavía, así que queda como SOLICITUD:
 * un concierge confirma disponibilidad y el cobro se hace después. Cuando exista inventario, se
 * puede pasar a `pending_payment` con Stripe igual que las villas.
 */
export async function createExperienceRequest(ctx: Ctx, input: {
  experienceSlug: string; date: string; guests: number; format?: 'private' | 'shared'; units?: number;
  lead: { name: string; email: string; phone?: string }; specialRequests?: string;
}) {
  if (!isIsoDate(input.date) || input.date < today()) throw badRequest('invalid_dates', 'Fecha inválida');
  const [e] = await ctx.db.select().from(s.experiences).where(and(eq(s.experiences.slug, input.experienceSlug), eq(s.experiences.status, 'published'))).limit(1);
  if (!e) throw notFound('Experiencia');
  const format = input.format ?? 'private';
  if ((format === 'private' && !e.allowsPrivate) || (format === 'shared' && !e.allowsShared)) throw badRequest('format_unavailable', 'Formato no disponible');
  if (input.guests < 1 || input.guests > e.maxGroup) throw badRequest('guests_exceeded', `Máximo ${e.maxGroup} personas`);
  const unit = format === 'shared' ? (e.sharedPriceUsd ?? e.basePriceUsd) : e.basePriceUsd;
  const q = quoteExperience({ pricingUnit: e.pricingUnit, unitPriceUsd: unit, guests: input.guests, units: input.units });
  const serviceFeeCents = Math.round((q.totalCents * ctx.cfg.SERVICE_FEE_PERCENT) / 100);
  const totalCents = q.totalCents + serviceFeeCents;
  const token = accessToken();
  return ctx.db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    const [b] = await t.insert(s.bookings).values({
      code: bookingCode(), accessToken: token, status: 'requested', guests: input.guests, checkIn: input.date, checkOut: input.date, nights: 0,
      subtotalCents: q.totalCents, serviceFeeCents, totalCents, priceBreakdown: { ...q, serviceFeeCents }, cancellationSnapshot: e.cancellationPolicy,
      leadName: input.lead.name, leadEmail: input.lead.email.toLowerCase(), leadPhone: input.lead.phone, specialRequests: input.specialRequests,
    }).returning();
    await t.insert(s.bookingItems).values({ bookingId: b!.id, experienceId: e.id, format, date: input.date, quantity: q.quantity, unitPriceCents: q.unitPriceCents, totalCents: q.totalCents });
    await t.insert(s.outbox).values({ channel: 'email', topic: 'booking.requested', payload: { code: b!.code, experience: e.name, leadName: b!.leadName, leadEmail: b!.leadEmail, date: input.date } });
    return { code: b!.code, accessToken: token, status: b!.status, totalCents, currency: 'USD', requiresPayment: false };
  });
}

/**
 * "Already have a reservation? Add it": agrega una experiencia/barco a una reserva existente (villa confirmada o en solicitud).
 * No modifica lo ya cobrado: queda como item `requested` y el equipo confirma disponibilidad y cobra aparte.
 */
export async function addItemToBooking(ctx: Ctx, code: string, token: string, input: { experienceSlug: string; date: string; guests: number; format?: 'private' | 'shared'; units?: number }) {
  const [b] = await ctx.db.select().from(s.bookings).where(eq(s.bookings.code, code)).limit(1);
  if (!b || !safeEq(b.accessToken, token)) throw notFound('Reserva');
  if (!['confirmed', 'requested'].includes(b.status)) throw badRequest('booking_not_open', 'Solo se pueden agregar extras a reservas confirmadas o en solicitud');
  if (!isIsoDate(input.date) || input.date < today()) throw badRequest('invalid_dates', 'Fecha inválida');
  if (b.checkIn && b.checkOut && (b.nights ?? 0) > 0 && (input.date < b.checkIn || input.date > b.checkOut)) throw badRequest('date_outside_stay', 'La fecha debe estar dentro de tu estadía');
  const [e] = await ctx.db.select().from(s.experiences).where(and(eq(s.experiences.slug, input.experienceSlug), eq(s.experiences.status, 'published'))).limit(1);
  if (!e) throw notFound('Experiencia');
  const format = input.format ?? 'private';
  if ((format === 'private' && !e.allowsPrivate) || (format === 'shared' && !e.allowsShared)) throw badRequest('format_unavailable', 'Formato no disponible');
  if (input.guests < 1 || input.guests > e.maxGroup) throw badRequest('guests_exceeded', `Máximo ${e.maxGroup} personas`);
  const unit = format === 'shared' ? (e.sharedPriceUsd ?? e.basePriceUsd) : e.basePriceUsd;
  const q = quoteExperience({ pricingUnit: e.pricingUnit, unitPriceUsd: unit, guests: input.guests, units: input.units });
  const serviceFeeCents = Math.round((q.totalCents * ctx.cfg.SERVICE_FEE_PERCENT) / 100);
  return ctx.db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    await t.insert(s.bookingItems).values({ bookingId: b.id, experienceId: e.id, format, date: input.date, quantity: q.quantity, unitPriceCents: q.unitPriceCents, totalCents: q.totalCents, status: 'requested' });
    await t.insert(s.outbox).values({ channel: 'email', topic: 'booking.addon_requested', payload: { code: b.code, experience: e.name, leadName: b.leadName, leadEmail: b.leadEmail, date: input.date, estimateCents: q.totalCents + serviceFeeCents } });
    return { code: b.code, experience: e.name, date: input.date, status: 'requested', estimateCents: q.totalCents + serviceFeeCents, currency: 'USD' };
  });
}
const safeEq = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
