import type { FastifyPluginAsync } from 'fastify';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import * as s from '../db/schema.js';
import type { Ctx } from '../domain/bookings.js';
import { notFound } from '../lib/errors.js';
import { experiencePath, pagePath, villaPath } from '../lib/paths.js';
import { isIsoDate } from '../lib/dates.js';

const leadBody = z.object({
  source: z.enum(['plan_your_trip', 'concierge_request', 'luna_chat', 'contact']).default('plan_your_trip'),
  name: z.string().trim().max(120).optional(), email: z.email().max(200).optional(), phone: z.string().trim().max(40).optional(),
  destination: z.string().max(60).optional(),
  checkIn: z.string().refine(isIsoDate).optional(), checkOut: z.string().refine(isIsoDate).optional(),
  guests: z.number().int().min(1).max(200).optional(), message: z.string().max(4000).optional(),
  utm: z.record(z.string(), z.string().max(200)).optional(),
  payload: z.record(z.string(), z.unknown()).optional(),
  website: z.string().optional(), // honeypot anti-spam: debe venir vacío
}).refine((b) => b.email || b.phone, { message: 'Se requiere email o teléfono' });

export const contentRoutes = (ctx: Ctx): FastifyPluginAsync => async (app) => {
  const { db } = ctx;

  // Reemplaza HubSpot/Formspree: "Plan your trip", "Chat with Luna", concierge
  app.post('/leads', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const b = leadBody.parse(req.body);
    if (b.website) return reply.code(202).send({ ok: true }); // bot: respondemos igual, no guardamos
    const [lead] = await db.insert(s.leads).values({
      source: b.source, name: b.name, email: b.email?.toLowerCase(), phone: b.phone, destinationSlug: b.destination, checkIn: b.checkIn, checkOut: b.checkOut,
      guests: b.guests, message: b.message, utm: b.utm ?? {}, payload: b.payload ?? {},
    }).returning({ id: s.leads.id });
    await db.insert(s.outbox).values({ channel: 'webhook', topic: 'lead.created', payload: { leadId: lead!.id, source: b.source, leadName: b.name, email: b.email, phone: b.phone, destination: b.destination } });
    return reply.code(201).send({ ok: true, id: lead!.id });
  });

  // CMS: listado de páginas publicadas (Journal)
  app.get('/pages', async () => {
    const rows = await db.select({ slug: s.pages.slug, title: s.pages.title, seo: s.pages.seo, publishedAt: s.pages.publishedAt }).from(s.pages).where(eq(s.pages.status, 'published')).orderBy(desc(s.pages.publishedAt));
    return { items: rows.map((r) => ({ slug: r.slug, title: r.title, description: r.seo.description ?? null, publishedAt: r.publishedAt })) };
  });

  // CMS: página por slug (admite slugs con "/")
  app.get('/pages/*', async (req) => {
    const slug = (req.params as { '*': string })['*'];
    const [p] = await db.select().from(s.pages).where(and(eq(s.pages.slug, slug), eq(s.pages.status, 'published'))).limit(1);
    if (!p) throw notFound('Página');
    return { slug: p.slug, title: p.title, blocks: p.blocks, seo: p.seo, publishedAt: p.publishedAt, updatedAt: p.updatedAt };
  });

  // Redirecciones de la migración desde WordPress. El front/edge las consulta en 404 o las carga en build.
  app.get('/redirects/resolve', async (req, reply) => {
    const { path } = z.object({ path: z.string().min(1) }).parse(req.query);
    const [r] = await db.select().from(s.redirects).where(eq(s.redirects.fromPath, path)).limit(1);
    if (!r) throw notFound('Redirección');
    return reply.send({ to: r.toPath, status: r.statusCode });
  });
  app.get('/redirects', async () => ({ items: await db.select({ from: s.redirects.fromPath, to: s.redirects.toPath, status: s.redirects.statusCode }).from(s.redirects) }));

  // Insumo para sitemap.xml del front
  app.get('/sitemap', async () => {
    const [villas, exps, pages] = await Promise.all([
      db.select({ slug: s.villas.slug, updatedAt: s.villas.updatedAt }).from(s.villas).where(eq(s.villas.status, 'published')),
      db.select({ slug: s.experiences.slug, updatedAt: s.experiences.updatedAt }).from(s.experiences).where(eq(s.experiences.status, 'published')),
      db.select({ slug: s.pages.slug, updatedAt: s.pages.updatedAt, seo: s.pages.seo }).from(s.pages).where(eq(s.pages.status, 'published')),
    ]);
    const base = ctx.cfg.PUBLIC_SITE_URL.replace(/\/$/, '');
    return {
      urls: [
        ...villas.map((v) => ({ loc: base + villaPath(v.slug), lastmod: v.updatedAt })),
        ...exps.map((e) => ({ loc: base + experiencePath(e.slug), lastmod: e.updatedAt })),
        ...pages.filter((p) => !p.seo.noindex).map((p) => ({ loc: base + pagePath(p.slug), lastmod: p.updatedAt })),
      ],
    };
  });
};
