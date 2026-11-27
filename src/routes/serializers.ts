import type { InferSelectModel } from 'drizzle-orm';
import type { villas, experiences } from '../db/schema.js';
import { villaPath, experiencePath } from '../lib/paths.js';

type Villa = InferSelectModel<typeof villas>;
type Exp = InferSelectModel<typeof experiences>;

export const villaCard = (v: Villa, destination: { slug: string; name: string }, quote?: { totalCents: number; avgNightlyCents: number; nights: number }) => ({
  slug: v.slug, path: villaPath(v.slug), name: v.name, eyebrow: `${destination.name} · ${v.neighborhood}`,
  destination: destination.slug, bedrooms: v.bedrooms, bathrooms: Number(v.bathrooms), sleeps: v.maxGuests,
  fromNightlyUsd: v.baseNightlyUsd, instantBook: v.bookingMode === 'instant', photo: v.photos[0] ?? null,
  ...(quote ? { quote } : {}),
});

/** Detalle público: nunca expone la dirección exacta ni referencias internas. */
export const villaDetail = (v: Villa, destination: { slug: string; name: string }) => ({
  ...villaCard(v, destination),
  tagline: v.tagline ?? `Villa in the ${v.neighborhood} · ${destination.name}`,
  description: v.description, beds: v.beds, areaM2: v.areaM2, photos: v.photos,
  bedroomsDetail: v.bedroomsDetail, amenityGroups: v.amenityGroups,
  policies: { cancellation: v.cancellationPolicy, houseRules: v.houseRules, safety: v.safetyNotes, checkIn: v.checkInTime, checkOut: v.checkOutTime, minNights: v.minNights },
  location: { label: v.locationLabel, approxLat: v.approxLat ? Number(v.approxLat) : null, approxLng: v.approxLng ? Number(v.approxLng) : null, note: 'Exact address shared after booking.' },
  trust: ['Verified in person', 'A concierge on WhatsApp', 'Secure payment'],
  seo: v.seo,
});

/** Solo lo que puede verse en el sitio: nada de tarifas internas ni códigos contables. */
const PUBLIC_DETAIL_KEYS = ['nameEs', 'descriptionEs', 'highlightsEs', 'subcategory', 'schedule', 'dressCode', 'deposit', 'capacityMin', 'priceLevel', 'vehicleType', 'routeDetail', 'mapsUrl', 'menuUrl', 'familyFriendly', 'vegetarian'];
const publicDetails = (d: Record<string, unknown>) => Object.fromEntries(PUBLIC_DETAIL_KEYS.filter((k) => d[k] !== undefined && d[k] !== null && d[k] !== '').map((k) => [k, d[k]]));

export const experienceCard = (e: Exp, destination: { slug: string; name: string }) => ({
  slug: e.slug, path: experiencePath(e.slug), kind: e.kind, name: e.name, category: e.category, priceOnRequest: e.basePriceUsd === 0, priceCop: e.priceCop,
  eyebrow: `${destination.name} · ${e.neighborhood ?? e.category}`, durationLabel: e.durationLabel,
  fromPriceUsd: e.basePriceUsd, pricingUnit: e.pricingUnit, photo: e.photos[0] ?? null,
});

export const experienceDetail = (e: Exp, destination: { slug: string; name: string }) => ({
  ...experienceCard(e, destination),
  description: e.description, maxGroup: e.maxGroup, pickup: e.pickupLabel, photos: e.photos,
  formats: { private: e.allowsPrivate, shared: e.allowsShared, sharedPriceUsd: e.sharedPriceUsd },
  itinerary: e.itinerary, included: e.included, notIncluded: e.notIncluded, meetingPoint: e.meetingPoint,
  policies: { cancellation: e.cancellationText, weather: e.weatherText, accessibility: e.accessibilityText },
  seo: e.seo, details: publicDetails(e.details),
});
