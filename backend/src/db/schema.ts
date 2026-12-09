import {
  pgTable, customType, text, integer, boolean, timestamp, date, jsonb, uuid, pgEnum, index, uniqueIndex, numeric,
} from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

export const productKind = pgEnum('product_kind', ['experience', 'boat', 'service']);
export const pricingUnit = pgEnum('pricing_unit', ['per_person', 'per_boat', 'per_group']);
export const bookingMode = pgEnum('booking_mode', ['instant', 'request']);
export const publishStatus = pgEnum('publish_status', ['draft', 'published']);
export const bookingStatus = pgEnum('booking_status', [
  'pending_payment', 'requested', 'confirmed', 'cancelled', 'refunded', 'expired',
]);
export const paymentStatus = pgEnum('payment_status', ['unpaid', 'processing', 'paid', 'failed', 'refunded', 'partially_refunded']);
export const leadSource = pgEnum('lead_source', ['plan_your_trip', 'concierge_request', 'luna_chat', 'contact', 'other']);

const id = () => uuid('id').primaryKey().defaultRandom();
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();

export const destinations = pgTable('destinations', {
  id: id(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  country: text('country').notNull(),
  currency: text('currency').notNull().default('USD'),
  timezone: text('timezone').notNull().default('America/Bogota'),
  sortOrder: integer('sort_order').notNull().default(0),
  status: publishStatus('status').notNull().default('published'),
});

export const media = pgTable('media', {
  id: id(),
  url: text('url').notNull(),
  alt: text('alt').notNull().default(''),
  width: integer('width'),
  height: integer('height'),
  // Imágenes subidas al backend (url = /v1/media/:id). Las externas solo guardan url.
  contentType: text('content_type'),
  data: bytea('data'),
  createdAt: createdAt(),
});

/** Villas: cards del listado, página de villa y selección en checkout. */
export const villas = pgTable('villas', {
  id: id(),
  slug: text('slug').notNull().unique(),
  destinationId: uuid('destination_id').notNull().references(() => destinations.id),
  name: text('name').notNull(),
  neighborhood: text('neighborhood').notNull(), // "Old Town"
  tagline: text('tagline'), // eyebrow: "Villa in the Old Town · Cartagena"
  description: text('description').notNull().default(''), // CMS, "Read more"
  bedrooms: integer('bedrooms').notNull(),
  beds: integer('beds').notNull(),
  bathrooms: numeric('bathrooms', { precision: 3, scale: 1 }).notNull(), // 5.5
  maxGuests: integer('max_guests').notNull(),
  areaM2: integer('area_m2'),
  // Villas propias = reserva directa (instant). Intermediadas = solicitud (request) hasta automatizar.
  bookingMode: bookingMode('booking_mode').notNull().default('request'),
  ownedByTwoTravel: boolean('owned_by_two_travel').notNull().default(false),
  hasPool: boolean('has_pool').notNull().default(false),
  oceanView: boolean('ocean_view').notNull().default(false),
  baseNightlyUsd: integer("base_nightly_usd").notNull(), // USD enteros por noche
  minNights: integer('min_nights').notNull().default(1),
  cleaningFeeUsd: integer('cleaning_fee_usd').notNull().default(0),
  checkInTime: text('check_in_time').notNull().default('15:00'),
  checkOutTime: text('check_out_time').notNull().default('11:00'),
  locationLabel: text('location_label'), // "San Diego, Old Town · Cartagena, Colombia"
  // Coordenadas aproximadas; la dirección exacta solo se comparte tras reservar.
  approxLat: numeric('approx_lat', { precision: 9, scale: 6 }),
  approxLng: numeric('approx_lng', { precision: 9, scale: 6 }),
  exactAddress: text('exact_address'),
  cancellationPolicy: jsonb('cancellation_policy').$type<CancellationTier[]>().notNull(),
  houseRules: jsonb('house_rules').$type<string[]>().notNull().default([]),
  safetyNotes: jsonb('safety_notes').$type<string[]>().notNull().default([]),
  amenityGroups: jsonb('amenity_groups').$type<AmenityGroup[]>().notNull().default([]),
  bedroomsDetail: jsonb('bedrooms_detail').$type<{ name: string; beds: string; mediaId?: string }[]>().notNull().default([]),
  photos: jsonb('photos').$type<{ url: string; alt: string }[]>().notNull().default([]),
  externalRef: text('external_ref'), // id en PMS/Guesty/etc. a futuro
  icalImportUrls: jsonb('ical_import_urls').$type<string[]>().notNull().default([]), // calendarios externos (Airbnb/VRBO/PMS)
  icalSyncedAt: timestamp('ical_synced_at', { withTimezone: true }),
  icalError: text('ical_error'),
  status: publishStatus('status').notNull().default('draft'),
  sortOrder: integer('sort_order').notNull().default(0),
  seo: jsonb('seo').$type<{ title?: string; description?: string }>().notNull().default({}),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index('villas_dest_idx').on(t.destinationId, t.status)]);

export type CancellationTier = { daysBeforeArrival: number; refundPercent: number };
export type AmenityGroup = { title: string; items: { label: string; addOn?: boolean }[] };

export const villaRates = pgTable('villa_rates', {
  id: id(),
  villaId: uuid('villa_id').notNull().references(() => villas.id, { onDelete: 'cascade' }),
  startDate: date('start_date').notNull(),
  endDate: date('end_date').notNull(), // inclusivo
  nightlyUsd: integer('nightly_usd').notNull(),
  label: text('label'),
}, (t) => [index('villa_rates_idx').on(t.villaId, t.startDate)]);

/** Noches no disponibles: reservas confirmadas, bloqueos manuales o sync de calendario. */
export const villaBlocks = pgTable('villa_blocks', {
  id: id(),
  villaId: uuid('villa_id').notNull().references(() => villas.id, { onDelete: 'cascade' }),
  startDate: date('start_date').notNull(),
  endDate: date('end_date').notNull(), // exclusivo (día de salida)
  reason: text('reason').notNull().default('manual'), // manual | booking | hold | ical
  bookingId: uuid('booking_id'),
  holdExpiresAt: timestamp('hold_expires_at', { withTimezone: true }),
}, (t) => [index('villa_blocks_idx').on(t.villaId, t.startDate)]);

/** Experiencias, barcos y servicios (misma estructura). */
export const experiences = pgTable('experiences', {
  id: id(),
  slug: text('slug').notNull().unique(),
  destinationId: uuid('destination_id').notNull().references(() => destinations.id),
  kind: productKind('kind').notNull().default('experience'),
  name: text('name').notNull(),
  category: text('category').notNull(), // "On the water"
  neighborhood: text('neighborhood'),
  description: text('description').notNull().default(''),
  durationLabel: text('duration_label').notNull().default('Full day'),
  maxGroup: integer('max_group').notNull().default(10),
  pickupLabel: text('pickup_label').notNull().default('From your villa'),
  pricingUnit: pricingUnit('pricing_unit').notNull().default('per_person'),
  basePriceUsd: integer('base_price_usd').notNull(), // 0 = precio a consultar
  priceCop: integer('price_cop'), // precio de origen en pesos (catálogo); basePriceUsd se calcula con COP_PER_USD
  sharedPriceUsd: integer('shared_price_usd'), // formato "Shared", si existe
  allowsPrivate: boolean('allows_private').notNull().default(true),
  allowsShared: boolean('allows_shared').notNull().default(false),
  itinerary: jsonb('itinerary').$type<{ time: string; text: string }[]>().notNull().default([]),
  included: jsonb('included').$type<string[]>().notNull().default([]),
  notIncluded: jsonb('not_included').$type<string[]>().notNull().default([]),
  meetingPoint: text('meeting_point'),
  cancellationText: text('cancellation_text'),
  weatherText: text('weather_text'),
  accessibilityText: text('accessibility_text'),
  cancellationPolicy: jsonb('cancellation_policy').$type<CancellationTier[]>().notNull().default([{ daysBeforeArrival: 2, refundPercent: 100 }]),
  photos: jsonb('photos').$type<{ url: string; alt: string }[]>().notNull().default([]),
  bookingMode: bookingMode('booking_mode').notNull().default('request'),
  status: publishStatus('status').notNull().default('draft'),
  sortOrder: integer('sort_order').notNull().default(0),
  // Datos del catálogo (sku, ES, horario, dress code, depósito, mapa, tarifa interna, etc.). Solo una parte se expone en la API pública.
  details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
  seo: jsonb('seo').$type<{ title?: string; description?: string }>().notNull().default({}),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index('exp_dest_idx').on(t.destinationId, t.kind, t.status)]);

/** Páginas del CMS renderizadas por slug (guías, journal, landing de marketing). */
export const pages = pgTable('pages', {
  id: id(),
  slug: text('slug').notNull().unique(), // "where-to-stay-in-cartagena" o "guides/cartagena"
  title: text('title').notNull(),
  blocks: jsonb('blocks').$type<{ type: string; data: Record<string, unknown> }[]>().notNull().default([]),
  seo: jsonb('seo').$type<{ title?: string; description?: string; canonical?: string; noindex?: boolean }>().notNull().default({}),
  destinationId: uuid('destination_id').references(() => destinations.id),
  status: publishStatus('status').notNull().default('draft'),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Redirecciones 301 para proteger el sitemap/SEO al migrar desde WordPress. */
export const redirects = pgTable('redirects', {
  id: id(),
  fromPath: text('from_path').notNull().unique(),
  toPath: text('to_path').notNull(),
  statusCode: integer('status_code').notNull().default(301),
  hits: integer('hits').notNull().default(0),
});

export const bookings = pgTable('bookings', {
  id: id(),
  code: text('code').notNull().unique(), // TT-7K2P9Q, visible para el cliente
  accessToken: text('access_token').notNull(), // para la "trip page" sin cuenta
  status: bookingStatus('status').notNull().default('pending_payment'),
  paymentStatus: paymentStatus('payment_status').notNull().default('unpaid'),
  villaId: uuid('villa_id').references(() => villas.id),
  checkIn: date('check_in'),
  checkOut: date('check_out'),
  nights: integer('nights'),
  guests: integer('guests').notNull(),
  currency: text('currency').notNull().default('USD'),
  subtotalCents: integer('subtotal_cents').notNull(),
  serviceFeeCents: integer('service_fee_cents').notNull(),
  addOnsCents: integer('add_ons_cents').notNull().default(0),
  insuranceCents: integer('insurance_cents').notNull().default(0),
  totalCents: integer('total_cents').notNull(),
  priceBreakdown: jsonb('price_breakdown').$type<Record<string, unknown>>().notNull(),
  cancellationSnapshot: jsonb('cancellation_snapshot').$type<CancellationTier[]>().notNull(),
  leadName: text('lead_name').notNull(),
  leadEmail: text('lead_email').notNull(),
  leadPhone: text('lead_phone'),
  specialRequests: text('special_requests'),
  stripePaymentIntentId: text('stripe_payment_intent_id'),
  hubspotDealId: text('hubspot_deal_id'),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
  cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex('bookings_pi_idx').on(t.stripePaymentIntentId), index('bookings_email_idx').on(t.leadEmail)]);

/** Add-ons del checkout paso 2 (experiencias/barcos agregados a la estancia). */
export const bookingItems = pgTable('booking_items', {
  id: id(),
  bookingId: uuid('booking_id').notNull().references(() => bookings.id, { onDelete: 'cascade' }),
  experienceId: uuid('experience_id').notNull().references(() => experiences.id),
  format: text('format').notNull().default('private'), // private | shared
  date: date('date'), // null = "agregar después desde la trip page"
  quantity: integer('quantity').notNull().default(1), // personas o barcos según pricing_unit
  unitPriceCents: integer('unit_price_cents').notNull(),
  totalCents: integer('total_cents').notNull(),
  // included = parte del total de la reserva; requested = agregado después, un concierge confirma y cobra aparte
  status: text('status').notNull().default('included'),
});

/** Paso 4: datos de cada viajero (requeridos por la aseguradora). */
export const travelers = pgTable('travelers', {
  id: id(),
  bookingId: uuid('booking_id').notNull().references(() => bookings.id, { onDelete: 'cascade' }),
  isLead: boolean('is_lead').notNull().default(false),
  firstName: text('first_name').notNull(),
  lastName: text('last_name').notNull(),
  dateOfBirth: date('date_of_birth'),
  email: text('email'),
  countryOfResidence: text('country_of_residence'),
});

/** Paso 3: protección de viaje (Allianz). Se guarda la oferta y la decisión. */
export const insuranceOffers = pgTable('insurance_offers', {
  id: id(),
  bookingId: uuid('booking_id').notNull().references(() => bookings.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull().default('allianz'),
  planCode: text('plan_code'),
  premiumCents: integer('premium_cents').notNull(),
  accepted: boolean('accepted').notNull().default(false),
  providerQuoteId: text('provider_quote_id'),
  providerPolicyId: text('provider_policy_id'),
  disclosureAcceptedAt: timestamp('disclosure_accepted_at', { withTimezone: true }),
  createdAt: createdAt(),
});

export const payments = pgTable('payments', {
  id: id(),
  bookingId: uuid('booking_id').notNull().references(() => bookings.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull().default('stripe'),
  providerRef: text('provider_ref').notNull(),
  amountCents: integer('amount_cents').notNull(),
  currency: text('currency').notNull().default('USD'),
  status: text('status').notNull(),
  kind: text('kind').notNull().default('charge'), // charge | refund
  createdAt: createdAt(),
}, (t) => [uniqueIndex('payments_ref_idx').on(t.provider, t.providerRef, t.kind)]);

/** Idempotencia de webhooks. */
export const webhookEvents = pgTable('webhook_events', {
  id: text('id').primaryKey(),
  provider: text('provider').notNull(),
  type: text('type').notNull(),
  receivedAt: createdAt(),
});

/** Leads del sitio ("Plan your trip", concierge, Luna). Se guardan aquí y se sincronizan a HubSpot, que sigue siendo el CRM. */
export const leads = pgTable('leads', {
  id: id(),
  source: leadSource('source').notNull().default('plan_your_trip'),
  name: text('name'),
  email: text('email'),
  phone: text('phone'),
  destinationSlug: text('destination_slug'),
  checkIn: date('check_in'),
  checkOut: date('check_out'),
  guests: integer('guests'),
  message: text('message'),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
  utm: jsonb('utm').$type<Record<string, string>>().notNull().default({}),
  status: text('status').notNull().default('new'), // new | contacted | won | lost
  syncedAt: timestamp('synced_at', { withTimezone: true }), // cuándo se envió a HubSpot
  hubspotContactId: text('hubspot_contact_id'),
  hubspotDealId: text('hubspot_deal_id'),
  syncAttempts: integer('sync_attempts').notNull().default(0),
  syncError: text('sync_error'),
  createdAt: createdAt(),
});

/** Cola de salida: emails / WhatsApp / webhooks (se procesa por un worker). */
export const outbox = pgTable('outbox', {
  id: id(),
  channel: text('channel').notNull(), // email | whatsapp | webhook
  topic: text('topic').notNull(), // booking.confirmed, lead.created ...
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  attempts: integer('attempts').notNull().default(0),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  lastError: text('last_error'),
  createdAt: createdAt(),
}, (t) => [index('outbox_pending_idx').on(t.sentAt, t.createdAt)]);

export const settings = pgTable('settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').$type<unknown>().notNull(),
});
