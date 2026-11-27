import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../db/index.js';
import * as s from '../db/schema.js';
import { AppError } from '../lib/errors.js';

const strs = z.array(z.string()).default([]);
export const catalogItem = z.object({
  sku: z.string(), slug: z.string().regex(/^[a-z0-9-]+$/), name: z.string().min(1), nameEs: z.string().optional(),
  kind: z.enum(['experience', 'boat', 'service']), category: z.string(), subcategory: z.string().optional(), subcategorySlug: z.string().optional(),
  destination: z.string().default('cartagena'), neighborhood: z.string().nullable().optional(),
  descriptionEn: z.string().default(''), descriptionEs: z.string().default(''), highlightsEn: strs, highlightsEs: strs,
  schedule: z.string().nullable().optional(), dressCode: z.string().nullable().optional(), cancellation: z.string().nullable().optional(), deposit: z.string().nullable().optional(),
  capacityMin: z.number().int().nullable().optional(), capacityMax: z.number().int().nullable().optional(), duration: z.string().nullable().optional(),
  priceLevel: z.string().nullable().optional(), priceTier1Cop: z.number().int().nullable().optional(), priceTier2Cop: z.number().int().nullable().optional(), priceNote: z.string().nullable().optional(),
  pricingUnit: z.enum(['per_person', 'per_boat', 'per_group']).default('per_person'),
  vehicleType: z.string().nullable().optional(), routeDetail: z.string().nullable().optional(), mapsUrl: z.string().nullable().optional(), menuUrl: z.string().nullable().optional(),
  imageSource: z.string().nullable().optional(), quickbooksCode: z.string().nullable().optional(), familyFriendly: z.boolean().default(false), vegetarian: z.boolean().default(false),
});
export type CatalogItem = z.infer<typeof catalogItem>;

const CATEGORY_LABEL: Record<string, string> = { restaurants: 'Restaurants', tours: 'Tours', transportation: 'Transportation', services: 'Services', 'beach-clubs': 'Beach clubs', bars: 'Bars', nightlife: 'Nightlife', club: 'Nightlife' };

/** Importa/actualiza el catálogo por slug. El precio en COP es la fuente; el USD se calcula con la tasa dada. No toca las fotos. */
export async function importCatalog(db: Db, items: CatalogItem[], opts: { copPerUsd: number }) {
  const dests = new Map((await db.select({ id: s.destinations.id, slug: s.destinations.slug }).from(s.destinations)).map((d) => [d.slug, d.id]));
  let created = 0, updated = 0;
  for (const [i, it] of items.entries()) {
    const destinationId = dests.get(it.destination);
    if (!destinationId) throw new AppError(400, 'unknown_destination', `Destino desconocido: ${it.destination} (${it.sku})`);
    const cop = it.priceTier1Cop ?? null;
    const values = {
      slug: it.slug, destinationId, kind: it.kind, name: it.name, category: CATEGORY_LABEL[it.category] ?? it.category,
      neighborhood: it.neighborhood ?? null, description: it.descriptionEn, durationLabel: it.duration ?? 'Flexible',
      maxGroup: it.capacityMax ?? 30, pickupLabel: 'Arranged by your concierge', pricingUnit: it.pricingUnit,
      basePriceUsd: cop ? Math.max(1, Math.round(cop / opts.copPerUsd)) : 0, priceCop: cop,
      allowsPrivate: true, allowsShared: false, included: it.highlightsEn, meetingPoint: it.neighborhood ?? null,
      cancellationText: [it.cancellation, it.deposit].filter(Boolean).join(' ') || null,
      bookingMode: 'request' as const, status: 'published' as const, sortOrder: i,
      details: {
        sku: it.sku, nameEs: it.nameEs, descriptionEs: it.descriptionEs, highlightsEs: it.highlightsEs, subcategory: it.subcategory, schedule: it.schedule, dressCode: it.dressCode,
        deposit: it.deposit, capacityMin: it.capacityMin, priceLevel: it.priceLevel, priceNote: it.priceNote, priceTier2Cop: it.priceTier2Cop, vehicleType: it.vehicleType, routeDetail: it.routeDetail,
        mapsUrl: it.mapsUrl, menuUrl: it.menuUrl, imageSource: it.imageSource, quickbooksCode: it.quickbooksCode, familyFriendly: it.familyFriendly, vegetarian: it.vegetarian,
      },
      updatedAt: new Date(),
    };
    const existing = await db.select({ id: s.experiences.id }).from(s.experiences).where(eq(s.experiences.slug, it.slug)).limit(1);
    if (existing.length) { await db.update(s.experiences).set(values).where(eq(s.experiences.id, existing[0]!.id)); updated++; }
    else { await db.insert(s.experiences).values(values); created++; }
  }
  return { created, updated, total: items.length };
}
