import { and, eq, inArray, lt } from 'drizzle-orm';
import type { Config } from '../config.js';
import type { Db } from '../db/index.js';
import * as s from '../db/schema.js';
import { AppError, badRequest, conflict, notFound } from '../lib/errors.js';
import { accessToken, bookingCode } from '../lib/ids.js';
import { isIsoDate, nightsBetween, today } from '../lib/dates.js';
import { cancellationDeadlines, refundPercent } from './cancellation.js';
import { isAvailable, lockVilla } from './availability.js';
import { quoteExperience, quoteVilla } from './pricing.js';
import type { PaymentProvider } from '../providers/payments.js';
import type { InsuranceProvider } from '../providers/insurance.js';

export type Ctx = { db: Db; cfg: Config; payments: PaymentProvider; insurance: InsuranceProvider };

export type AddOnInput = { experienceSlug: string; format?: 'private' | 'shared'; date?: string; units?: number };
export type QuoteInput = { villaSlug: string; checkIn: string; checkOut: string; guests: number; addOns?: AddOnInput[]; insurance?: boolean };

export async function buildQuote(ctx: Ctx, input: QuoteInput, opts: { checkAvailability?: boolean; db?: Pick<Db, 'select'> } = {}) {
  const db = opts.db ?? ctx.db;
  if (!isIsoDate(input.checkIn) || !isIsoDate(input.checkOut)) throw badRequest('invalid_dates', 'Fechas inválidas (YYYY-MM-DD)');
  const nights = nightsBetween(input.checkIn, input.checkOut);
  if (nights < 1) throw badRequest('invalid_dates', 'La salida debe ser posterior a la llegada');
  if (input.checkIn < today()) throw badRequest('dates_in_past', 'La llegada no puede estar en el pasado');

  const [villa] = await db.select().from(s.villas).where(and(eq(s.villas.slug, input.villaSlug), eq(s.villas.status, 'published'))).limit(1);
  if (!villa) throw notFound('Villa');
  if (input.guests < 1 || input.guests > villa.maxGuests) throw badRequest('guests_exceeded', `Esta villa admite hasta ${villa.maxGuests} huéspedes`);
  if (nights < villa.minNights) throw badRequest('min_nights', `Estancia mínima: ${villa.minNights} noches`);
  if (opts.checkAvailability !== false && !(await isAvailable(db, villa.id, input.checkIn, input.checkOut))) {
    throw conflict('unavailable', 'La villa no está disponible en esas fechas');
  }

  const rates = await db.select().from(s.villaRates).where(eq(s.villaRates.villaId, villa.id));
  const v = quoteVilla({ checkIn: input.checkIn, checkOut: input.checkOut, baseNightlyUsd: villa.baseNightlyUsd, cleaningFeeUsd: villa.cleaningFeeUsd, rates, serviceFeePercent: ctx.cfg.SERVICE_FEE_PERCENT });

  const addOns: { exp: typeof s.experiences.$inferSelect; format: 'private' | 'shared'; date: string | null; quantity: number; unitPriceCents: number; totalCents: number }[] = [];
  for (const a of input.addOns ?? []) {
    const [exp] = await db.select().from(s.experiences).where(and(eq(s.experiences.slug, a.experienceSlug), eq(s.experiences.status, 'published'))).limit(1);
    if (!exp) throw notFound(`Experiencia ${a.experienceSlug}`);
    const format = a.format ?? 'private';
    if ((format === 'private' && !exp.allowsPrivate) || (format === 'shared' && !exp.allowsShared)) throw badRequest('format_unavailable', `${exp.name}: formato ${format} no disponible`);
    if (a.date && (!isIsoDate(a.date) || a.date < input.checkIn || a.date >= input.checkOut)) throw badRequest('addon_date', `${exp.name}: la fecha debe estar dentro de la estancia`);
    const unitUsd = format === 'shared' ? (exp.sharedPriceUsd ?? exp.basePriceUsd) : exp.basePriceUsd;
    const q = quoteExperience({ pricingUnit: exp.pricingUnit, unitPriceUsd: unitUsd, guests: input.guests, units: a.units });
    addOns.push({ exp, format, date: a.date ?? null, ...q });
  }
  const addOnsCents = addOns.reduce((t, a) => t + a.totalCents, 0);

  let insurance: Awaited<ReturnType<InsuranceProvider['quote']>> | null = null;
  if (input.insurance) {
    insurance = await ctx.insurance.quote({ tripCostCents: v.subtotalCents + v.cleaningFeeCents + addOnsCents, travelers: input.guests, checkIn: input.checkIn, checkOut: input.checkOut, destination: villa.destinationId });
  }
  const insuranceCents = insurance?.premiumCents ?? 0;
  const totalCents = v.subtotalCents + v.cleaningFeeCents + v.serviceFeeCents + addOnsCents + insuranceCents;

  return {
    villa, addOns, insurance,
    currency: 'USD',
    lines: {
      nights: v.nights, avgNightlyCents: v.avgNightlyCents, subtotalCents: v.subtotalCents, cleaningFeeCents: v.cleaningFeeCents,
      serviceFeeCents: v.serviceFeeCents, addOnsCents, insuranceCents, totalCents,
    },
    nightly: v.nightly,
    cancellation: cancellationDeadlines(villa.cancellationPolicy, input.checkIn),
  };
}

export type BookingInput = QuoteInput & {
  lead: { name: string; email: string; phone?: string };
  travelers?: { firstName: string; lastName: string; dateOfBirth?: string; email?: string; countryOfResidence?: string }[];
  specialRequests?: string;
  insuranceDisclosureAccepted?: boolean;
};

export async function createBooking(ctx: Ctx, input: BookingInput) {
  if (input.insurance && !input.insuranceDisclosureAccepted) throw badRequest('disclosure_required', 'Hay que aceptar la divulgación del seguro para contratarlo');
  if (input.insurance && (input.travelers?.length ?? 0) !== input.guests) throw badRequest('travelers_required', 'El seguro requiere los datos de cada viajero');

  const now = new Date();
  const result = await ctx.db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    const probe = await buildQuote(ctx, input, { checkAvailability: false, db: t });
    const villa = probe.villa;
    await lockVilla(t, villa.id);
    const instant = villa.bookingMode === 'instant';
    if (instant && !(await isAvailable(t, villa.id, input.checkIn, input.checkOut, now))) throw conflict('unavailable', 'La villa no está disponible en esas fechas');

    const expiresAt = instant ? new Date(now.getTime() + ctx.cfg.HOLD_MINUTES * 60_000) : null;
    const token = accessToken();
    const [b] = await t.insert(s.bookings).values({
      code: bookingCode(), accessToken: token, status: instant ? 'pending_payment' : 'requested', villaId: villa.id,
      checkIn: input.checkIn, checkOut: input.checkOut, nights: probe.lines.nights, guests: input.guests, currency: 'USD',
      subtotalCents: probe.lines.subtotalCents + probe.lines.cleaningFeeCents, serviceFeeCents: probe.lines.serviceFeeCents,
      addOnsCents: probe.lines.addOnsCents, insuranceCents: probe.lines.insuranceCents, totalCents: probe.lines.totalCents,
      priceBreakdown: { ...probe.lines, nightly: probe.nightly }, cancellationSnapshot: villa.cancellationPolicy,
      leadName: input.lead.name, leadEmail: input.lead.email.toLowerCase(), leadPhone: input.lead.phone, specialRequests: input.specialRequests, expiresAt,
    }).returning();
    if (!b) throw new AppError(500, 'insert_failed', 'No se pudo crear la reserva');

    if (instant) {
      await t.insert(s.villaBlocks).values({ villaId: villa.id, startDate: input.checkIn, endDate: input.checkOut, reason: 'hold', bookingId: b.id, holdExpiresAt: expiresAt });
    }
    if (probe.addOns.length) {
      await t.insert(s.bookingItems).values(probe.addOns.map((a) => ({
        bookingId: b.id, experienceId: a.exp.id, format: a.format, date: a.date, quantity: a.quantity, unitPriceCents: a.unitPriceCents, totalCents: a.totalCents,
      })));
    }
    if (input.travelers?.length) {
      await t.insert(s.travelers).values(input.travelers.map((tr, i) => ({ bookingId: b.id, isLead: i === 0, ...tr })));
    }
    if (probe.insurance) {
      await t.insert(s.insuranceOffers).values({
        bookingId: b.id, provider: probe.insurance.provider, planCode: probe.insurance.planCode, premiumCents: probe.insurance.premiumCents,
        accepted: true, providerQuoteId: probe.insurance.quoteId, disclosureAcceptedAt: now,
      });
    }
    await t.insert(s.leads).values({ source: 'other', name: input.lead.name, email: input.lead.email, phone: input.lead.phone, guests: input.guests, checkIn: input.checkIn, checkOut: input.checkOut, payload: { bookingCode: b.code, villa: villa.slug, kind: instant ? 'booking' : 'booking_request' } });
    if (!instant) await t.insert(s.outbox).values({ channel: 'email', topic: 'booking.requested', payload: { code: b.code, villa: villa.name, leadName: b.leadName, leadEmail: b.leadEmail, checkIn: b.checkIn, checkOut: b.checkOut } });
    return { booking: b, token, instant, villaName: villa.name };
  });

  let clientSecret: string | null = null;
  if (result.instant) {
    try {
      const intent = await ctx.payments.createIntent({ amountCents: result.booking.totalCents, currency: 'USD', bookingCode: result.booking.code, email: result.booking.leadEmail, idempotencyKey: `booking-${result.booking.id}` });
      clientSecret = intent.clientSecret;
      await ctx.db.update(s.bookings).set({ stripePaymentIntentId: intent.id, paymentStatus: 'processing', updatedAt: new Date() }).where(eq(s.bookings.id, result.booking.id));
    } catch (e) {
      await releaseBooking(ctx.db, result.booking.id, 'expired');
      throw new AppError(502, 'payment_provider_error', 'No se pudo iniciar el pago, intenta de nuevo');
    }
  }
  return { code: result.booking.code, accessToken: result.token, status: result.booking.status, totalCents: result.booking.totalCents, currency: 'USD', expiresAt: result.booking.expiresAt, paymentClientSecret: clientSecret, requiresPayment: result.instant };
}

async function releaseBooking(db: Db, bookingId: string, status: 'expired' | 'cancelled') {
  await db.delete(s.villaBlocks).where(and(eq(s.villaBlocks.bookingId, bookingId), eq(s.villaBlocks.reason, 'hold')));
  await db.update(s.bookings).set({ status, updatedAt: new Date(), ...(status === 'cancelled' ? { cancelledAt: new Date() } : {}) }).where(eq(s.bookings.id, bookingId));
}

/** Procesa un evento de pago (webhook). Idempotente por id de evento. */
export async function handlePaymentEvent(ctx: Ctx, ev: { id: string; type: string; intentId?: string; amountCents?: number }) {
  if (ev.type === 'ignored' || !ev.intentId) return { handled: false };
  return ctx.db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    const inserted = await t.insert(s.webhookEvents).values({ id: ev.id, provider: ctx.payments.name, type: ev.type }).onConflictDoNothing().returning();
    if (inserted.length === 0) return { handled: false, duplicate: true };
    const [b] = await t.select().from(s.bookings).where(eq(s.bookings.stripePaymentIntentId, ev.intentId!)).limit(1);
    if (!b) return { handled: false };
    if (ev.type === 'payment.failed') {
      if (b.status === 'pending_payment') await t.update(s.bookings).set({ paymentStatus: 'failed', updatedAt: new Date() }).where(eq(s.bookings.id, b.id));
      return { handled: true };
    }
    // payment.succeeded
    if (b.status === 'expired' || b.status === 'cancelled') {
      // pagó tarde: no confirmamos automáticamente (las fechas pudieron liberarse); se marca para reembolso manual/automático
      await t.update(s.bookings).set({ paymentStatus: 'paid', updatedAt: new Date() }).where(eq(s.bookings.id, b.id));
      await t.insert(s.outbox).values({ channel: 'webhook', topic: 'booking.paid_after_expiry', payload: { code: b.code, intentId: ev.intentId } });
      return { handled: true, lateFunds: true };
    }
    if (b.status === 'confirmed') return { handled: true };
    await t.update(s.bookings).set({ status: 'confirmed', paymentStatus: 'paid', confirmedAt: new Date(), expiresAt: null, updatedAt: new Date() }).where(eq(s.bookings.id, b.id));
    await t.update(s.villaBlocks).set({ reason: 'booking', holdExpiresAt: null }).where(and(eq(s.villaBlocks.bookingId, b.id), eq(s.villaBlocks.reason, 'hold')));
    await t.insert(s.payments).values({ bookingId: b.id, provider: ctx.payments.name, providerRef: ev.intentId!, amountCents: ev.amountCents ?? b.totalCents, currency: b.currency, status: 'succeeded', kind: 'charge' }).onConflictDoNothing();
    await t.insert(s.outbox).values([
      { channel: 'email', topic: 'booking.confirmed', payload: { code: b.code, token: b.accessToken, leadName: b.leadName, leadEmail: b.leadEmail, checkIn: b.checkIn, checkOut: b.checkOut, totalCents: b.totalCents } },
      { channel: 'whatsapp', topic: 'booking.confirmed', payload: { code: b.code, token: b.accessToken, leadName: b.leadName, phone: b.leadPhone, checkIn: b.checkIn, checkOut: b.checkOut } },
    ]);
    return { handled: true, confirmed: true, code: b.code };
  });
}

/** Libera holds vencidos y marca reservas sin pago como expiradas. Pensado para un intervalo. */
export async function expireStaleBookings(db: Db, now = new Date()) {
  const stale = await db.select({ id: s.bookings.id }).from(s.bookings).where(and(eq(s.bookings.status, 'pending_payment'), lt(s.bookings.expiresAt, now)));
  if (!stale.length) return 0;
  const ids = stale.map((r) => r.id);
  await db.delete(s.villaBlocks).where(and(inArray(s.villaBlocks.bookingId, ids), eq(s.villaBlocks.reason, 'hold')));
  await db.update(s.bookings).set({ status: 'expired', updatedAt: now }).where(inArray(s.bookings.id, ids));
  return ids.length;
}

export async function getBookingByCode(db: Db, code: string, token: string) {
  const [b] = await db.select().from(s.bookings).where(eq(s.bookings.code, code)).limit(1);
  if (!b || !safeEqual(b.accessToken, token)) throw notFound('Reserva'); // mismo error para no revelar códigos válidos
  const [villa] = b.villaId ? await db.select().from(s.villas).where(eq(s.villas.id, b.villaId)).limit(1) : [];
  const items = await db.select({ name: s.experiences.name, slug: s.experiences.slug, format: s.bookingItems.format, date: s.bookingItems.date, quantity: s.bookingItems.quantity, totalCents: s.bookingItems.totalCents, status: s.bookingItems.status })
    .from(s.bookingItems).innerJoin(s.experiences, eq(s.experiences.id, s.bookingItems.experienceId)).where(eq(s.bookingItems.bookingId, b.id));
  const confirmed = b.status === 'confirmed';
  return {
    code: b.code, status: b.status, paymentStatus: b.paymentStatus, checkIn: b.checkIn, checkOut: b.checkOut, nights: b.nights, guests: b.guests, currency: b.currency,
    totals: { subtotalCents: b.subtotalCents, serviceFeeCents: b.serviceFeeCents, addOnsCents: b.addOnsCents, insuranceCents: b.insuranceCents, totalCents: b.totalCents },
    cancellation: b.checkIn ? cancellationDeadlines(b.cancellationSnapshot, b.checkIn) : [],
    villa: villa ? { name: villa.name, slug: villa.slug, locationLabel: villa.locationLabel, checkInTime: villa.checkInTime, checkOutTime: villa.checkOutTime, exactAddress: confirmed ? villa.exactAddress : null } : null,
    items, expiresAt: b.expiresAt,
  };
}

import { timingSafeEqual } from 'node:crypto';
const safeEqual = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

export async function cancelBooking(ctx: Ctx, code: string, token: string, now = new Date()) {
  const view = await getBookingByCode(ctx.db, code, token);
  const [b] = await ctx.db.select().from(s.bookings).where(eq(s.bookings.code, code)).limit(1);
  if (!b) throw notFound('Reserva');
  if (b.status === 'cancelled' || b.status === 'refunded') throw conflict('already_cancelled', 'La reserva ya está cancelada');
  if (b.status === 'expired') throw conflict('expired', 'La reserva expiró');
  const pct = b.status === 'confirmed' && b.checkIn ? refundPercent(b.cancellationSnapshot, b.checkIn, now) : 100;
  const paid = b.paymentStatus === 'paid';
  // el cargo de servicio no se devuelve en parcial; para simplicidad se aplica el % al total pagado
  const refundCents = paid ? Math.round((b.totalCents * pct) / 100) : 0;
  let refundId: string | null = null;
  if (refundCents > 0 && b.stripePaymentIntentId) {
    const r = await ctx.payments.refund({ intentId: b.stripePaymentIntentId, amountCents: refundCents, idempotencyKey: `refund-${b.id}` });
    refundId = r.id;
  }
  await ctx.db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    await t.delete(s.villaBlocks).where(eq(s.villaBlocks.bookingId, b.id));
    await t.update(s.bookings).set({ status: refundCents > 0 ? 'refunded' : 'cancelled', paymentStatus: paid ? (refundCents >= b.totalCents ? 'refunded' : refundCents > 0 ? 'partially_refunded' : 'paid') : b.paymentStatus, cancelledAt: now, updatedAt: now }).where(eq(s.bookings.id, b.id));
    if (refundId) await t.insert(s.payments).values({ bookingId: b.id, provider: ctx.payments.name, providerRef: refundId, amountCents: refundCents, currency: b.currency, status: 'succeeded', kind: 'refund' });
    await t.insert(s.outbox).values({ channel: 'email', topic: 'booking.cancelled', payload: { code: b.code, leadName: b.leadName, leadEmail: b.leadEmail, refundCents } });
  });
  return { code: b.code, status: refundCents > 0 ? 'refunded' : 'cancelled', refundPercent: paid ? pct : 0, refundCents, currency: b.currency, previousStatus: view.status };
}
