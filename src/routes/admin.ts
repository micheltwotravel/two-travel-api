import type { FastifyPluginAsync } from 'fastify';
import { and, desc, eq } from 'drizzle-orm';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import * as s from '../db/schema.js';
import type { Ctx } from '../domain/bookings.js';
import { AppError, notFound } from '../lib/errors.js';
import { isIsoDate } from '../lib/dates.js';
import { syncIcal } from '../domain/ical.js';
import { catalogItem, importCatalog } from '../domain/catalog.js';

const date = z.string().refine(isIsoDate, 'YYYY-MM-DD');
const tier = z.object({ daysBeforeArrival: z.number().int().min(0), refundPercent: z.number().int().min(0).max(100) });
const photoUrl = z.string().refine((u) => /^\/v1\/media\/[0-9a-f-]{36}$/.test(u) || z.url().safeParse(u).success, 'URL absoluta o /v1/media/:id');
const photos = z.array(z.object({ url: photoUrl, alt: z.string().default('') }));
const seo = z.object({ title: z.string().optional(), description: z.string().optional() });
const matchesType = (b: Buffer, t: string) =>
  t === 'image/png' ? b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  : t === 'image/jpeg' ? b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
  : t === 'image/webp' ? b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP'
  : b.subarray(4, 12).toString().startsWith('ftypavif');
const status = z.enum(['draft', 'published']);

const villaSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/), destinationSlug: z.string(), name: z.string().min(1), neighborhood: z.string().min(1),
  tagline: z.string().optional(), description: z.string().default(''),
  bedrooms: z.number().int().min(1), beds: z.number().int().min(1), bathrooms: z.number().min(0.5), maxGuests: z.number().int().min(1), areaM2: z.number().int().optional(),
  bookingMode: z.enum(['instant', 'request']).default('request'), ownedByTwoTravel: z.boolean().default(false),
  hasPool: z.boolean().default(false), oceanView: z.boolean().default(false),
  baseNightlyUsd: z.number().int().min(1), minNights: z.number().int().min(1).default(1), cleaningFeeUsd: z.number().int().min(0).default(0),
  checkInTime: z.string().default('15:00'), checkOutTime: z.string().default('11:00'),
  locationLabel: z.string().optional(), approxLat: z.number().optional(), approxLng: z.number().optional(), exactAddress: z.string().optional(),
  cancellationPolicy: z.array(tier).min(1), houseRules: z.array(z.string()).default([]), safetyNotes: z.array(z.string()).default([]),
  amenityGroups: z.array(z.object({ title: z.string(), items: z.array(z.object({ label: z.string(), addOn: z.boolean().optional() })) })).default([]),
  bedroomsDetail: z.array(z.object({ name: z.string(), beds: z.string(), mediaId: z.string().optional() })).default([]),
  photos: photos.default([]), externalRef: z.string().optional(), icalImportUrls: z.array(z.url()).default([]), status: status.default('draft'), sortOrder: z.number().int().default(0), seo: seo.default({}),
});

const expSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/), destinationSlug: z.string(), kind: z.enum(['experience', 'boat', 'service']).default('experience'),
  name: z.string().min(1), category: z.string().min(1), neighborhood: z.string().optional(), description: z.string().default(''),
  durationLabel: z.string().default('Full day'), maxGroup: z.number().int().min(1).default(10), pickupLabel: z.string().default('From your villa'),
  pricingUnit: z.enum(['per_person', 'per_boat', 'per_group']).default('per_person'), basePriceUsd: z.number().int().min(0), sharedPriceUsd: z.number().int().optional(),
  allowsPrivate: z.boolean().default(true), allowsShared: z.boolean().default(false),
  itinerary: z.array(z.object({ time: z.string(), text: z.string() })).default([]), included: z.array(z.string()).default([]), notIncluded: z.array(z.string()).default([]),
  meetingPoint: z.string().optional(), cancellationText: z.string().optional(), weatherText: z.string().optional(), accessibilityText: z.string().optional(),
  cancellationPolicy: z.array(tier).default([{ daysBeforeArrival: 2, refundPercent: 100 }]),
  photos: photos.default([]), bookingMode: z.enum(['instant', 'request']).default('request'), status: status.default('draft'), sortOrder: z.number().int().default(0), seo: seo.default({}),
});

const pageSchema = z.object({
  slug: z.string().regex(/^[a-z0-9][a-z0-9/-]*$/), title: z.string().min(1), blocks: z.array(z.object({ type: z.string(), data: z.record(z.string(), z.unknown()) })).default([]),
  seo: z.object({ title: z.string().optional(), description: z.string().optional(), canonical: z.string().optional(), noindex: z.boolean().optional() }).default({}),
  destinationSlug: z.string().optional(), status: status.default('draft'),
});

export const adminRoutes = (ctx: Ctx): FastifyPluginAsync => async (app) => {
  const { db, cfg } = ctx;
  app.addHook('onRequest', async (req) => {
    const key = cfg.ADMIN_API_KEY;
    const got = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
    const ok = !!key && got.length === key.length && timingSafeEqual(Buffer.from(got), Buffer.from(key));
    if (!ok) throw new AppError(401, 'unauthorized', 'Credenciales de administración inválidas');
  });

  const destId = async (slug: string) => {
    const [d] = await db.select({ id: s.destinations.id }).from(s.destinations).where(eq(s.destinations.slug, slug)).limit(1);
    if (!d) throw new AppError(400, 'unknown_destination', `Destino desconocido: ${slug}`);
    return d.id;
  };

  app.put('/destinations/:slug', async (req) => {
    const { slug } = req.params as { slug: string };
    const b = z.object({ name: z.string(), country: z.string(), currency: z.string().default('USD'), timezone: z.string().default('America/Bogota'), sortOrder: z.number().int().default(0), status: status.default('published') }).parse(req.body);
    const [d] = await db.insert(s.destinations).values({ slug, ...b }).onConflictDoUpdate({ target: s.destinations.slug, set: b }).returning();
    return d;
  });

  app.put('/villas/:slug', async (req) => {
    const { slug } = req.params as { slug: string };
    const { destinationSlug, approxLat, approxLng, bathrooms, ...b } = villaSchema.parse({ ...(req.body as object), slug });
    const values = { ...b, destinationId: await destId(destinationSlug), bathrooms: String(bathrooms), approxLat: approxLat?.toString(), approxLng: approxLng?.toString(), updatedAt: new Date() };
    const [v] = await db.insert(s.villas).values(values).onConflictDoUpdate({ target: s.villas.slug, set: values }).returning({ id: s.villas.id, slug: s.villas.slug, status: s.villas.status });
    return v;
  });

  app.put('/experiences/:slug', async (req) => {
    const { slug } = req.params as { slug: string };
    const { destinationSlug, ...b } = expSchema.parse({ ...(req.body as object), slug });
    const values = { ...b, destinationId: await destId(destinationSlug), updatedAt: new Date() };
    const [e] = await db.insert(s.experiences).values(values).onConflictDoUpdate({ target: s.experiences.slug, set: values }).returning({ id: s.experiences.id, slug: s.experiences.slug, status: s.experiences.status });
    return e;
  });

  app.put('/pages/*', async (req) => {
    const slug = (req.params as { '*': string })['*'];
    const { destinationSlug, ...b } = pageSchema.parse({ ...(req.body as object), slug });
    const values = { ...b, destinationId: destinationSlug ? await destId(destinationSlug) : null, publishedAt: b.status === 'published' ? new Date() : null, updatedAt: new Date() };
    const [p] = await db.insert(s.pages).values(values).onConflictDoUpdate({ target: s.pages.slug, set: values }).returning({ id: s.pages.id, slug: s.pages.slug, status: s.pages.status });
    return p;
  });

  app.put('/redirects', async (req) => {
    const items = z.array(z.object({ from: z.string().startsWith('/'), to: z.string().min(1), status: z.union([z.literal(301), z.literal(302)]).default(301) })).max(5000).parse(req.body);
    for (const r of items) await db.insert(s.redirects).values({ fromPath: r.from, toPath: r.to, statusCode: r.status }).onConflictDoUpdate({ target: s.redirects.fromPath, set: { toPath: r.to, statusCode: r.status } });
    return { upserted: items.length };
  });

  app.put('/villas/:slug/rates', async (req) => {
    const { slug } = req.params as { slug: string };
    const rates = z.array(z.object({ startDate: date, endDate: date, nightlyUsd: z.number().int().min(1), label: z.string().optional() })).parse(req.body);
    const [v] = await db.select({ id: s.villas.id }).from(s.villas).where(eq(s.villas.slug, slug)).limit(1);
    if (!v) throw notFound('Villa');
    await db.transaction(async (tx) => {
      await tx.delete(s.villaRates).where(eq(s.villaRates.villaId, v.id));
      if (rates.length) await tx.insert(s.villaRates).values(rates.map((r) => ({ ...r, villaId: v.id })));
    });
    return { rates: rates.length };
  });

  app.post('/villas/:slug/blocks', async (req, reply) => {
    const { slug } = req.params as { slug: string };
    const b = z.object({ startDate: date, endDate: date, reason: z.string().default('manual') }).refine((x) => x.endDate > x.startDate, 'endDate debe ser posterior').parse(req.body);
    const [v] = await db.select({ id: s.villas.id }).from(s.villas).where(eq(s.villas.slug, slug)).limit(1);
    if (!v) throw notFound('Villa');
    const [row] = await db.insert(s.villaBlocks).values({ villaId: v.id, ...b }).returning();
    return reply.code(201).send(row);
  });
  // Subida de imágenes: JSON con base64 (sin dependencias extra). Máx. 5 MB; solo png/jpeg/webp/avif (nunca SVG).
  app.post('/media', { bodyLimit: 8_000_000 }, async (req, reply) => {
    const b = z.object({ contentType: z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/avif']), dataBase64: z.string().min(16), alt: z.string().max(300).default('') }).parse(req.body);
    const buf = Buffer.from(b.dataBase64.replace(/^data:[^,]+,/, ''), 'base64');
    if (buf.length > 5_000_000) throw new AppError(413, 'file_too_large', 'Máximo 5 MB');
    if (!matchesType(buf, b.contentType)) throw new AppError(400, 'bad_image', 'El contenido no coincide con el tipo de imagen');
    const [m] = await db.insert(s.media).values({ url: '', alt: b.alt, contentType: b.contentType, data: buf }).returning({ id: s.media.id });
    const url = `/v1/media/${m!.id}`;
    await db.update(s.media).set({ url }).where(eq(s.media.id, m!.id));
    return reply.code(201).send({ id: m!.id, url, alt: b.alt, bytes: buf.length });
  });

  // Importa el catálogo de servicios (ver scripts/catalog-from-csv.py). Idempotente por slug.
  app.post('/catalog/import', { bodyLimit: 8_000_000 }, async (req) => {
    const b = z.object({ items: z.array(catalogItem).min(1), copPerUsd: z.number().min(500).max(20000).optional() }).parse(req.body);
    return importCatalog(db, b.items, { copPerUsd: b.copPerUsd ?? cfg.COP_PER_USD });
  });

  app.post('/villas/:slug/ical-sync', async (req) => {
    const { slug } = req.params as { slug: string };
    const [v] = await db.select({ id: s.villas.id, urls: s.villas.icalImportUrls }).from(s.villas).where(eq(s.villas.slug, slug)).limit(1);
    if (!v) throw notFound('Villa');
    const body = z.object({ urls: z.array(z.url()).optional() }).parse(req.body ?? {});
    const urls = body.urls ?? v.urls;
    if (!urls.length) throw new AppError(400, 'no_ical_urls', 'La villa no tiene URLs iCal configuradas');
    try { return { imported: await syncIcal(db, v.id, urls) }; } catch (e) { throw new AppError(502, 'ical_sync_failed', String(e instanceof Error ? e.message : e)); }
  });
  app.delete('/blocks/:id', async (req, reply) => { await db.delete(s.villaBlocks).where(eq(s.villaBlocks.id, (req.params as { id: string }).id)); return reply.code(204).send(); });

  app.get('/bookings', async (req) => {
    const q = z.object({ status: z.enum(s.bookingStatus.enumValues).optional(), limit: z.coerce.number().int().max(200).default(50) }).parse(req.query);
    const rows = await db.select().from(s.bookings).where(q.status ? and(eq(s.bookings.status, q.status)) : undefined).orderBy(desc(s.bookings.createdAt)).limit(q.limit);
    return { items: rows.map(({ accessToken: _t, ...r }) => r) };
  });
  app.patch('/bookings/:code', async (req) => {
    const b = z.object({ status: z.enum(['confirmed', 'cancelled']) }).parse(req.body);
    const [r] = await db.update(s.bookings).set({ status: b.status, updatedAt: new Date(), ...(b.status === 'confirmed' ? { confirmedAt: new Date() } : { cancelledAt: new Date() }) }).where(eq(s.bookings.code, (req.params as { code: string }).code)).returning({ code: s.bookings.code, status: s.bookings.status });
    if (!r) throw notFound('Reserva');
    return r;
  });
  app.get('/leads', async (req) => {
    const q = z.object({ status: z.string().optional(), limit: z.coerce.number().int().max(200).default(50) }).parse(req.query);
    return { items: await db.select().from(s.leads).where(q.status ? eq(s.leads.status, q.status) : undefined).orderBy(desc(s.leads.createdAt)).limit(q.limit) };
  });
  app.patch('/leads/:id', async (req) => {
    const b = z.object({ status: z.enum(['new', 'contacted', 'won', 'lost']) }).parse(req.body);
    const [r] = await db.update(s.leads).set({ status: b.status }).where(eq(s.leads.id, (req.params as { id: string }).id)).returning({ id: s.leads.id, status: s.leads.status });
    if (!r) throw notFound('Lead');
    return r;
  });
};
