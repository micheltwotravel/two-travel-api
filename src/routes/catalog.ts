import type { FastifyPluginAsync } from 'fastify';
import { and, asc, desc, eq, gte, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import * as s from '../db/schema.js';
import type { Ctx } from '../domain/bookings.js';
import { buildQuote } from '../domain/bookings.js';
import { blockedRanges, unavailableVillaIds } from '../domain/availability.js';
import { addDays, isIsoDate, today } from '../lib/dates.js';
import { buildIcs } from '../domain/ical.js';
import { AppError, badRequest, notFound } from '../lib/errors.js';
import { experienceCard, experienceDetail, villaCard, villaDetail } from './serializers.js';

const bool = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');
const date = z.string().refine(isIsoDate, 'YYYY-MM-DD');

const listQuery = z.object({
  destination: z.string().optional(),
  checkIn: date.optional(), checkOut: date.optional(),
  guests: z.coerce.number().int().min(1).optional(),
  instantBook: bool.optional(), pool: bool.optional(), oceanView: bool.optional(),
  minBedrooms: z.coerce.number().int().min(1).optional(),
  sort: z.enum(['recommended', 'price_asc', 'price_desc']).default('recommended'),
  limit: z.coerce.number().int().min(1).max(48).default(12),
  offset: z.coerce.number().int().min(0).default(0),
});

export const catalogRoutes = (ctx: Ctx): FastifyPluginAsync => async (app) => {
  const { db } = ctx;
  const destById = async () => new Map((await db.select().from(s.destinations)).map((d) => [d.id, d]));

  app.get('/destinations', async () => ({
    items: await db.select({ slug: s.destinations.slug, name: s.destinations.name, country: s.destinations.country }).from(s.destinations).where(eq(s.destinations.status, 'published')).orderBy(asc(s.destinations.sortOrder)),
  }));

  app.get('/villas', async (req) => {
    const q = listQuery.parse(req.query);
    if (!!q.checkIn !== !!q.checkOut) throw badRequest('invalid_dates', 'Envía checkIn y checkOut juntos');
    if (q.checkIn && q.checkOut && q.checkOut <= q.checkIn) throw badRequest('invalid_dates', 'La salida debe ser posterior a la llegada');
    const dests = await destById();
    const destFilter = q.destination ? [...dests.values()].find((d) => d.slug === q.destination) : undefined;
    if (q.destination && !destFilter) return { total: 0, showing: 0, items: [] };

    const conds = [eq(s.villas.status, 'published')];
    if (destFilter) conds.push(eq(s.villas.destinationId, destFilter.id));
    if (q.guests) conds.push(gte(s.villas.maxGuests, q.guests));
    if (q.instantBook) conds.push(eq(s.villas.bookingMode, 'instant'));
    if (q.pool) conds.push(eq(s.villas.hasPool, true));
    if (q.oceanView) conds.push(eq(s.villas.oceanView, true));
    if (q.minBedrooms) conds.push(gte(s.villas.bedrooms, q.minBedrooms));
    if (q.checkIn && q.checkOut) {
      const busy = await unavailableVillaIds(db, q.checkIn, q.checkOut);
      if (busy.size) conds.push(sql`${s.villas.id} not in (${sql.join([...busy].map((id) => sql`${id}`), sql`, `)})`);
    }
    const order = q.sort === 'price_asc' ? [asc(s.villas.baseNightlyUsd)] : q.sort === 'price_desc' ? [desc(s.villas.baseNightlyUsd)] : [asc(s.villas.sortOrder), asc(s.villas.name)];
    const where = and(...conds);
    const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(s.villas).where(where);
    const rows = await db.select().from(s.villas).where(where).orderBy(...order).limit(q.limit).offset(q.offset);

    const items = [];
    for (const v of rows) {
      const d = dests.get(v.destinationId)!;
      let quote;
      if (q.checkIn && q.checkOut) {
        try {
          const r = await buildQuote(ctx, { villaSlug: v.slug, checkIn: q.checkIn, checkOut: q.checkOut, guests: q.guests ?? 1 }, { checkAvailability: false });
          quote = { totalCents: r.lines.subtotalCents + r.lines.cleaningFeeCents + r.lines.serviceFeeCents, avgNightlyCents: r.lines.avgNightlyCents, nights: r.lines.nights };
        } catch (e) { if (!(e instanceof AppError)) throw e; /* ej. estancia mínima: se lista sin precio total */ }
      }
      items.push(villaCard(v, d, quote));
    }
    return { total: n, showing: items.length, items };
  });

  app.get<{ Params: { slug: string } }>('/villas/:slug', async (req) => {
    const [v] = await db.select().from(s.villas).where(and(eq(s.villas.slug, req.params.slug), eq(s.villas.status, 'published'))).limit(1);
    if (!v) throw notFound('Villa');
    const dests = await destById();
    const d = dests.get(v.destinationId)!;
    const q = z.object({ checkIn: date.optional(), checkOut: date.optional(), guests: z.coerce.number().int().min(1).optional() }).parse(req.query);
    let quote = null;
    if (q.checkIn && q.checkOut) {
      try {
        const r = await buildQuote(ctx, { villaSlug: v.slug, checkIn: q.checkIn, checkOut: q.checkOut, guests: q.guests ?? 1 });
        quote = { available: true, ...r.lines, nightly: r.nightly, cancellation: r.cancellation };
      } catch (e) {
        if (e instanceof AppError && ['unavailable', 'min_nights', 'guests_exceeded', 'invalid_dates', 'dates_in_past'].includes(e.code)) quote = { available: false, reason: e.code, message: e.message };
        else throw e;
      }
    }
    // "More in Cartagena": otras villas y experiencias del mismo destino
    const more = await db.select().from(s.villas).where(and(eq(s.villas.destinationId, v.destinationId), eq(s.villas.status, 'published'), ne(s.villas.id, v.id))).orderBy(asc(s.villas.sortOrder)).limit(3);
    return { ...villaDetail(v, d), quote, more: more.map((m) => villaCard(m, d)) };
  });

  app.get<{ Params: { slug: string } }>('/villas/:slug/availability', async (req) => {
    const q = z.object({ from: date, to: date }).parse(req.query);
    const [v] = await db.select({ id: s.villas.id }).from(s.villas).where(and(eq(s.villas.slug, req.params.slug), eq(s.villas.status, 'published'))).limit(1);
    if (!v) throw notFound('Villa');
    const ranges = await blockedRanges(db, v.id, q.from, q.to);
    return { blocked: ranges.map((r) => ({ start: r.start, end: r.end })) };
  });

  app.get<{ Params: { slug: string } }>('/villas/:slug/calendar.ics', async (req, reply) => {
    const [v] = await db.select({ id: s.villas.id, name: s.villas.name, slug: s.villas.slug }).from(s.villas).where(and(eq(s.villas.slug, req.params.slug), eq(s.villas.status, 'published'))).limit(1);
    if (!v) throw notFound('Villa');
    const from = today(), to = addDays(from, 730);
    const ranges = (await blockedRanges(db, v.id, from, to)).filter((r) => r.reason !== 'ical');
    return reply.header('content-type', 'text/calendar; charset=utf-8').send(buildIcs(v.name, v.slug, ranges.map((r) => ({ start: r.start, end: r.end }))));
  });

  app.get<{ Params: { id: string } }>('/media/:id', async (req, reply) => {
    if (!/^[0-9a-f-]{36}$/.test(req.params.id)) throw notFound('Imagen');
    const [m] = await db.select({ data: s.media.data, type: s.media.contentType }).from(s.media).where(eq(s.media.id, req.params.id)).limit(1);
    if (!m?.data || !m.type) throw notFound('Imagen');
    return reply.header('content-type', m.type).header('cache-control', 'public, max-age=31536000, immutable').header('cross-origin-resource-policy', 'cross-origin').send(m.data);
  });

  app.get('/experiences', async (req) => {
    const q = z.object({ destination: z.string().optional(), kind: z.enum(['experience', 'boat', 'service']).optional(), limit: z.coerce.number().int().min(1).max(48).default(12), offset: z.coerce.number().int().min(0).default(0) }).parse(req.query);
    const dests = await destById();
    const dest = q.destination ? [...dests.values()].find((d) => d.slug === q.destination) : undefined;
    if (q.destination && !dest) return { total: 0, items: [] };
    const conds = [eq(s.experiences.status, 'published')];
    if (dest) conds.push(eq(s.experiences.destinationId, dest.id));
    if (q.kind) conds.push(eq(s.experiences.kind, q.kind));
    const where = and(...conds);
    const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(s.experiences).where(where);
    const rows = await db.select().from(s.experiences).where(where).orderBy(asc(s.experiences.sortOrder), asc(s.experiences.name)).limit(q.limit).offset(q.offset);
    return { total: n, items: rows.map((e) => experienceCard(e, dests.get(e.destinationId)!)) };
  });

  app.get<{ Params: { slug: string } }>('/experiences/:slug', async (req) => {
    const [e] = await db.select().from(s.experiences).where(and(eq(s.experiences.slug, req.params.slug), eq(s.experiences.status, 'published'))).limit(1);
    if (!e) throw notFound('Experiencia');
    const dests = await destById();
    const more = await db.select().from(s.experiences).where(and(eq(s.experiences.destinationId, e.destinationId), eq(s.experiences.status, 'published'), ne(s.experiences.id, e.id))).orderBy(asc(s.experiences.sortOrder)).limit(3);
    return { ...experienceDetail(e, dests.get(e.destinationId)!), more: more.map((m) => experienceCard(m, dests.get(m.destinationId)!)) };
  });

  // Cotización de una experiencia suelta (panel "$X / person": formato, fecha, huéspedes)
  app.post('/experiences/:slug/quote', async (req) => {
    const { slug } = req.params as { slug: string };
    const b = z.object({ guests: z.number().int().min(1), format: z.enum(['private', 'shared']).default('private'), units: z.number().int().min(1).optional() }).parse(req.body);
    const [e] = await db.select().from(s.experiences).where(and(eq(s.experiences.slug, slug), eq(s.experiences.status, 'published'))).limit(1);
    if (!e) throw notFound('Experiencia');
    if (b.guests > e.maxGroup) throw badRequest('guests_exceeded', `Máximo ${e.maxGroup} personas`);
    const { quoteExperience } = await import('../domain/pricing.js');
    const unit = b.format === 'shared' ? (e.sharedPriceUsd ?? e.basePriceUsd) : e.basePriceUsd;
    const q = quoteExperience({ pricingUnit: e.pricingUnit, unitPriceUsd: unit, guests: b.guests, units: b.units });
    const serviceFeeCents = Math.round((q.totalCents * ctx.cfg.SERVICE_FEE_PERCENT) / 100);
    return { ...q, serviceFeeCents, totalWithFeeCents: q.totalCents + serviceFeeCents, currency: 'USD' };
  });
};
