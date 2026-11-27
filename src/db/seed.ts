import { eq } from 'drizzle-orm';
import { loadConfig } from '../config.js';
import { createDb, type Db } from './index.js';
import * as s from './schema.js';

/**
 * Datos de ejemplo tomados del diseño de Figma (Two Travel Website 2.0).
 * OJO: los precios del diseño son "$[X]"; los de aquí son PLACEHOLDERS para desarrollo. Reemplazar por los reales.
 */
export async function seed(db: Db) {
  const dests = [
    { slug: 'cartagena', name: 'Cartagena', country: 'Colombia', timezone: 'America/Bogota', sortOrder: 1 },
    { slug: 'medellin', name: 'Medellin', country: 'Colombia', timezone: 'America/Bogota', sortOrder: 2 },
    { slug: 'mexico-city', name: 'Mexico City', country: 'Mexico', timezone: 'America/Mexico_City', sortOrder: 3 },
    { slug: 'tulum', name: 'Tulum', country: 'Mexico', timezone: 'America/Cancun', sortOrder: 4 },
    { slug: 'cabo-san-lucas', name: 'Cabo San Lucas', country: 'Mexico', timezone: 'America/Mazatlan', sortOrder: 5 },
  ];
  for (const d of dests) await db.insert(s.destinations).values(d).onConflictDoNothing();
  const [cartagena] = await db.select().from(s.destinations).where(eq(s.destinations.slug, 'cartagena'));
  const destinationId = cartagena!.id;

  await db.insert(s.villas).values({
    slug: 'casa-cuartel', destinationId, name: 'Casa Cuartel', neighborhood: 'Old Town', tagline: 'Villa in the Old Town · Cartagena',
    description: 'A restored colonial mansion in the walled city with a courtyard pool, a rooftop terrace with jacuzzi and daily staff.',
    bedrooms: 5, beds: 6, bathrooms: '5.5', maxGuests: 12, areaM2: 650, bookingMode: 'instant', ownedByTwoTravel: true, hasPool: true, oceanView: false,
    baseNightlyUsd: 1500, minNights: 2, cleaningFeeUsd: 0, locationLabel: 'San Diego, Old Town · Cartagena, Colombia',
    cancellationPolicy: [{ daysBeforeArrival: 30, refundPercent: 100 }, { daysBeforeArrival: 14, refundPercent: 50 }],
    houseRules: ['Check-in after 3:00 pm', 'Check-out before 11:00 am', 'Events allowed with approval'],
    safetyNotes: ['Pool without a fence', 'Security cameras at the entrance', 'Up to 12 guests'],
    amenityGroups: [
      { title: 'Pool & outdoors', items: [{ label: 'Courtyard pool' }, { label: 'Rooftop jacuzzi' }, { label: 'Sun loungers' }, { label: 'Outdoor dining for 12' }] },
      { title: 'Living & dining', items: [{ label: 'Air conditioning throughout' }, { label: 'Fast Wi-Fi (300 Mbps)' }, { label: 'Smart TV with streaming' }, { label: 'Dining table for 12' }] },
      { title: 'Kitchen', items: [{ label: 'Fully equipped kitchen' }, { label: 'Espresso machine' }, { label: 'Wine fridge' }, { label: 'Blender and juicer' }] },
      { title: 'Services', items: [{ label: 'Daily housekeeping (included)' }, { label: 'Welcome concierge (included)' }, { label: 'Private chef', addOn: true }, { label: 'Grocery stocking', addOn: true }] },
    ],
    status: 'published', sortOrder: 1,
  }).onConflictDoNothing();
  const [villa] = await db.select().from(s.villas).where(eq(s.villas.slug, 'casa-cuartel'));
  await db.insert(s.villaRates).values({ villaId: villa!.id, startDate: '2026-12-15', endDate: '2027-01-05', nightlyUsd: 2200, label: 'Holiday season' }).onConflictDoNothing();

  await db.insert(s.experiences).values([
    {
      slug: 'rosario-islands-private-boat', destinationId, kind: 'boat', name: 'Rosario Islands by private boat', category: 'On the water', neighborhood: 'On the water',
      description: 'A full day in the Rosario Islands with your own boat and guide: snorkeling, a beach club lunch and a stop at a private island.',
      durationLabel: 'Full day', maxGroup: 10, pickupLabel: 'From your villa', pricingUnit: 'per_boat', basePriceUsd: 900, allowsPrivate: true, allowsShared: false,
      itinerary: [{ time: '8:30', text: 'Pickup at your villa and transfer to the dock' }, { time: '9:00', text: 'Depart for the Rosario Islands' }, { time: '10:30', text: 'Snorkeling at the coral reef' }, { time: '13:00', text: 'Lunch at an island beach club' }, { time: '16:30', text: 'Return to Cartagena' }],
      included: ['Private boat and guide', 'Villa pickup and drop-off', 'Snorkel gear', 'Water and soft drinks'], notIncluded: ['Lunch (paid at the beach club)', 'Port tax', 'Tips'],
      meetingPoint: 'Not staying with us? Meet your guide at the dock 15 minutes before departure',
      cancellationText: 'Free cancellation up to 48 hours before.', weatherText: 'Free rescheduling if the port closes.', accessibilityText: 'Moderate: boarding requires a step from the dock.',
      status: 'published', sortOrder: 1,
    },
    {
      slug: 'sunset-sail-bay', destinationId, kind: 'boat', name: 'Sunset sail on the bay', category: 'On the water', neighborhood: 'Bay of Cartagena',
      description: 'Two hours on the water with drinks while the sun sets over the walled city.', durationLabel: '2 hours', maxGroup: 12, pricingUnit: 'per_boat', basePriceUsd: 450, status: 'published', sortOrder: 2,
    },
    {
      slug: 'walled-city-food-walk', destinationId, kind: 'experience', name: 'Walled City food walk', category: 'Food & culture', neighborhood: 'Old Town',
      description: 'A guided walk through the Old Town with tastings.', durationLabel: '3 hours', maxGroup: 10, pricingUnit: 'per_person', basePriceUsd: 85,
      allowsPrivate: true, allowsShared: true, sharedPriceUsd: 65, status: 'published', sortOrder: 3,
    },
  ]).onConflictDoNothing();

  await db.insert(s.pages).values({
    slug: 'where-to-stay-in-cartagena', title: 'Where to stay in Cartagena', status: 'published', publishedAt: new Date(),
    blocks: [{ type: 'rich_text', data: { markdown: '[Short, unique guide to the best areas for villas in Cartagena: what each neighborhood is like and who it suits.]' } }],
    seo: { title: 'Where to stay in Cartagena | Two Travel' }, destinationId,
  }).onConflictDoNothing();
  await db.insert(s.pages).values({
    slug: 'best-time-to-visit-cartagena', title: 'Best time to visit Cartagena', status: 'published', publishedAt: new Date(Date.now() - 86_400_000),
    blocks: [{ type: 'rich_text', data: { markdown: '[Sample article. Final copy comes from the editorial team.]' } }],
    seo: { title: 'Best time to visit Cartagena | Two Travel', description: 'When to go, what to expect and how to plan around the seasons.' }, destinationId,
  }).onConflictDoNothing();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const h = await createDb(loadConfig());
  await h.migrate();
  await seed(h.db);
  await h.close();
  console.log('Seed listo');
}
