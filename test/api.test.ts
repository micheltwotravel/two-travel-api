import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testApp, inDays, admin } from './helpers.js';
import { expireStaleBookings } from '../src/domain/bookings.js';
import { refundPercent } from '../src/domain/cancellation.js';
import { eq } from 'drizzle-orm';
import * as s from '../src/db/schema.js';

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => { t = await testApp(); });
afterAll(async () => { await t.app.close(); });

const lead = { name: 'Ana Pérez', email: 'ana@example.com', phone: '+573001112233' };
const inject = (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: unknown, headers: Record<string, string> = {}) =>
  t.app.inject({ method, url, payload: payload as object, headers });
const pay = async (intentId: string, type = 'payment.succeeded', id = 'evt_' + Math.random()) => {
  const { raw, sig } = t.signed({ id, type, intentId });
  return t.app.inject({ method: 'POST', url: '/v1/webhooks/payments', payload: raw, headers: { 'content-type': 'application/json', 'x-mock-signature': sig } });
};

describe('catálogo', () => {
  it('lista villas con total y mínimos del diseño', async () => {
    const r = await inject('GET', '/v1/villas?destination=cartagena');
    expect(r.statusCode).toBe(200);
    const b = r.json();
    expect(b.total).toBe(1);
    expect(b.items[0]).toMatchObject({ slug: 'casa-cuartel', eyebrow: 'Cartagena · Old Town', bedrooms: 5, bathrooms: 5.5, sleeps: 12, fromNightlyUsd: 1500, instantBook: true });
  });
  it('filtra por huéspedes, habitaciones y piscina', async () => {
    expect((await inject('GET', '/v1/villas?guests=20')).json().total).toBe(0);
    expect((await inject('GET', '/v1/villas?minBedrooms=6')).json().total).toBe(0);
    expect((await inject('GET', '/v1/villas?pool=true&instantBook=true')).json().total).toBe(1);
  });
  it('detalle no expone dirección exacta', async () => {
    const b = (await inject('GET', '/v1/villas/casa-cuartel')).json();
    expect(b.location.note).toMatch(/after booking/);
    expect(JSON.stringify(b)).not.toContain('exactAddress');
    expect(b.amenityGroups).toHaveLength(4);
  });
  it('detalle de experiencia con itinerario', async () => {
    const b = (await inject('GET', '/v1/experiences/rosario-islands-private-boat')).json();
    expect(b.itinerary).toHaveLength(5);
    expect(b.included).toContain('Snorkel gear');
  });
  it('404 en slug inexistente', async () => {
    expect((await inject('GET', '/v1/villas/nope')).statusCode).toBe(404);
  });
});

describe('cotización', () => {
  it('calcula noches, tarifa de temporada y fee', async () => {
    const r = await inject('POST', '/v1/quotes', { villaSlug: 'casa-cuartel', checkIn: '2026-12-30', checkOut: '2027-01-03', guests: 8 });
    // sin reservas previas, noches de temporada alta: 4 x 2200
    const b = r.json();
    expect(r.statusCode).toBe(200);
    expect(b.lines.nights).toBe(4);
    expect(b.lines.subtotalCents).toBe(4 * 220000);
    expect(b.lines.serviceFeeCents).toBe(Math.round(4 * 220000 * 0.1));
    expect(b.lines.totalCents).toBe(b.lines.subtotalCents + b.lines.serviceFeeCents);
  });
  it('incluye add-ons y seguro', async () => {
    const r = await inject('POST', '/v1/quotes', { villaSlug: 'casa-cuartel', checkIn: inDays(60), checkOut: inDays(64), guests: 8, insurance: true, addOns: [{ experienceSlug: 'rosario-islands-private-boat' }, { experienceSlug: 'walled-city-food-walk', format: 'shared' }] });
    const b = r.json();
    expect(b.lines.addOnsCents).toBe(90000 + 8 * 6500);
    expect(b.lines.insuranceCents).toBeGreaterThan(0);
    expect(b.insurance.disclosure).toMatch(/Allianz/);
  });
  it('rechaza exceso de huéspedes, mínimo de noches y pasado', async () => {
    expect((await inject('POST', '/v1/quotes', { villaSlug: 'casa-cuartel', checkIn: inDays(10), checkOut: inDays(13), guests: 13 })).json().error.code).toBe('guests_exceeded');
    expect((await inject('POST', '/v1/quotes', { villaSlug: 'casa-cuartel', checkIn: inDays(10), checkOut: inDays(11), guests: 2 })).json().error.code).toBe('min_nights');
    expect((await inject('POST', '/v1/quotes', { villaSlug: 'casa-cuartel', checkIn: '2020-01-01', checkOut: '2020-01-05', guests: 2 })).json().error.code).toBe('dates_in_past');
  });
});

describe('reserva y pago', () => {
  let code = ''; let token = ''; let intent = '';
  const ci = inDays(40), co = inDays(44);

  it('crea reserva con hold y client secret', async () => {
    const r = await inject('POST', '/v1/bookings', { villaSlug: 'casa-cuartel', checkIn: ci, checkOut: co, guests: 8, lead });
    expect(r.statusCode).toBe(201);
    const b = r.json();
    expect(b).toMatchObject({ status: 'pending_payment', requiresPayment: true });
    expect(b.paymentClientSecret).toContain('_secret_');
    code = b.code; token = b.accessToken;
    const [row] = await t.ctx.db.select().from(s.bookings).where(eq(s.bookings.code, code));
    intent = row!.stripePaymentIntentId!;
  });
  it('el hold bloquea esas fechas para otro cliente', async () => {
    const r = await inject('POST', '/v1/bookings', { villaSlug: 'casa-cuartel', checkIn: inDays(42), checkOut: inDays(46), guests: 2, lead });
    expect(r.statusCode).toBe(409);
    expect(r.json().error.code).toBe('unavailable');
    const av = (await inject('GET', `/v1/villas/casa-cuartel/availability?from=${ci}&to=${co}`)).json();
    expect(av.blocked).toHaveLength(1);
    expect((await inject('GET', `/v1/villas?checkIn=${ci}&checkOut=${co}`)).json().total).toBe(0);
  });
  it('webhook con firma inválida se rechaza', async () => {
    const r = await t.app.inject({ method: 'POST', url: '/v1/webhooks/payments', payload: '{"id":"x","type":"payment.succeeded","intentId":"' + intent + '"}', headers: { 'content-type': 'application/json', 'x-mock-signature': 'deadbeef' } });
    expect(r.statusCode).toBe(400);
  });
  it('pago exitoso confirma, convierte el hold y es idempotente', async () => {
    const r = await pay(intent, 'payment.succeeded', 'evt_ok_1');
    expect(r.json()).toMatchObject({ confirmed: true });
    expect((await pay(intent, 'payment.succeeded', 'evt_ok_1')).json().duplicate).toBe(true);
    const v = (await inject('GET', `/v1/bookings/${code}?token=${token}`)).json();
    expect(v.status).toBe('confirmed');
    expect(v.paymentStatus).toBe('paid');
    const [blk] = await t.ctx.db.select().from(s.villaBlocks).where(eq(s.villaBlocks.reason, 'booking'));
    expect(blk!.holdExpiresAt).toBeNull();
    const out = await t.ctx.db.select().from(s.outbox).where(eq(s.outbox.topic, 'booking.confirmed'));
    expect(out.length).toBe(2);
  });
  it('la reserva solo se ve con el token correcto', async () => {
    expect((await inject('GET', `/v1/bookings/${code}?token=wrong-token-123`)).statusCode).toBe(404);
  });
  it('cancela con política de reembolso (>30 días = 100%)', async () => {
    const r = await inject('POST', `/v1/bookings/${code}/cancel?token=${token}`);
    expect(r.json()).toMatchObject({ status: 'refunded', refundPercent: 100 });
    expect((await inject('POST', `/v1/bookings/${code}/cancel?token=${token}`)).statusCode).toBe(409);
    expect((await inject('GET', `/v1/villas?checkIn=${ci}&checkOut=${co}`)).json().total).toBe(1); // fechas liberadas
  });
  it('holds vencidos se liberan', async () => {
    const r = await inject('POST', '/v1/bookings', { villaSlug: 'casa-cuartel', checkIn: inDays(80), checkOut: inDays(83), guests: 4, lead });
    expect(r.statusCode).toBe(201);
    const n = await expireStaleBookings(t.ctx.db, new Date(Date.now() + 3600_000));
    expect(n).toBe(1);
    expect((await inject('GET', `/v1/villas?checkIn=${inDays(80)}&checkOut=${inDays(83)}`)).json().total).toBe(1);
  });
  it('dos reservas simultáneas: solo una gana', async () => {
    const body = { villaSlug: 'casa-cuartel', checkIn: inDays(100), checkOut: inDays(103), guests: 4, lead };
    const [a, b] = await Promise.all([inject('POST', '/v1/bookings', body), inject('POST', '/v1/bookings', body)]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([201, 409]);
  });
  it('seguro exige divulgación y datos de cada viajero', async () => {
    const base = { villaSlug: 'casa-cuartel', checkIn: inDays(120), checkOut: inDays(123), guests: 2, lead, insurance: true };
    expect((await inject('POST', '/v1/bookings', base)).json().error.code).toBe('disclosure_required');
    expect((await inject('POST', '/v1/bookings', { ...base, insuranceDisclosureAccepted: true })).json().error.code).toBe('travelers_required');
    const ok = await inject('POST', '/v1/bookings', { ...base, insuranceDisclosureAccepted: true, travelers: [{ firstName: 'Ana', lastName: 'Pérez', dateOfBirth: '1990-05-01' }, { firstName: 'Luis', lastName: 'Gómez' }] });
    expect(ok.statusCode).toBe(201);
    expect(await t.ctx.db.select().from(s.travelers)).toHaveLength(2);
    expect(await t.ctx.db.select().from(s.insuranceOffers)).toHaveLength(1);
  });
});

describe('villa por solicitud (intermediada) y experiencias', () => {
  it('villa modo request no cobra ni bloquea', async () => {
    await inject('PUT', '/v1/admin/villas/casa-externa', { destinationSlug: 'cartagena', name: 'Casa Externa', neighborhood: 'Getsemaní', bedrooms: 3, beds: 4, bathrooms: 3, maxGuests: 6, baseNightlyUsd: 700, cancellationPolicy: [{ daysBeforeArrival: 14, refundPercent: 100 }], status: 'published' }, admin);
    const r = await inject('POST', '/v1/bookings', { villaSlug: 'casa-externa', checkIn: inDays(30), checkOut: inDays(33), guests: 4, lead });
    expect(r.json()).toMatchObject({ status: 'requested', requiresPayment: false, paymentClientSecret: null });
    const [ext] = await t.ctx.db.select().from(s.villas).where(eq(s.villas.slug, 'casa-externa'));
    expect(await t.ctx.db.select().from(s.villaBlocks).where(eq(s.villaBlocks.villaId, ext!.id))).toHaveLength(0);
  });
  it('solicitud de experiencia calcula por barco', async () => {
    const r = await inject('POST', '/v1/experience-bookings', { experienceSlug: 'rosario-islands-private-boat', date: inDays(20), guests: 6, lead });
    expect(r.statusCode).toBe(201);
    expect(r.json().totalCents).toBe(90000 + 9000);
  });
  it('cotiza experiencia compartida por persona', async () => {
    const r = await inject('POST', '/v1/experiences/walled-city-food-walk/quote', { guests: 4, format: 'shared' });
    expect(r.json().totalCents).toBe(4 * 6500);
  });
});

describe('contenido, leads y migración', () => {
  it('lead guarda y honeypot descarta bots', async () => {
    expect((await inject('POST', '/v1/leads', { email: 'a@b.co', message: 'hola', destination: 'cartagena', guests: 8 })).statusCode).toBe(201);
    const bot = await inject('POST', '/v1/leads', { email: 'bot@spam.co', website: 'http://spam' });
    expect(bot.statusCode).toBe(202);
    expect(await t.ctx.db.select().from(s.leads).where(eq(s.leads.email, 'bot@spam.co'))).toHaveLength(0);
    expect((await inject('POST', '/v1/leads', { message: 'sin contacto' })).statusCode).toBe(400);
  });
  it('páginas CMS por slug y borradores ocultos', async () => {
    expect((await inject('GET', '/v1/pages/where-to-stay-in-cartagena')).json().title).toBe('Where to stay in Cartagena');
    await inject('PUT', '/v1/admin/pages/guides/borrador', { title: 'Borrador', status: 'draft' }, admin);
    expect((await inject('GET', '/v1/pages/guides/borrador')).statusCode).toBe(404);
    await inject('PUT', '/v1/admin/pages/guides/medellin', { title: 'Medellín', status: 'published' }, admin);
    expect((await inject('GET', '/v1/pages/guides/medellin')).statusCode).toBe(200);
  });
  it('redirecciones y sitemap', async () => {
    await inject('PUT', '/v1/admin/redirects', [{ from: '/old-villa/casa-cuartel/', to: '/villas/casa-cuartel' }], admin);
    expect((await inject('GET', '/v1/redirects/resolve?path=/old-villa/casa-cuartel/')).json()).toEqual({ to: '/villas/casa-cuartel', status: 301 });
    const urls = (await inject('GET', '/v1/sitemap')).json().urls.map((u: { loc: string }) => u.loc);
    expect(urls).toContain('https://two.travel/villas/casa-cuartel');
    expect(urls).toContain('https://two.travel/guides/medellin');
    expect(urls).not.toContain('https://two.travel/guides/borrador');
  });
  it('admin exige credenciales', async () => {
    expect((await inject('GET', '/v1/admin/leads')).statusCode).toBe(401);
    expect((await inject('GET', '/v1/admin/leads', undefined, { authorization: 'Bearer wrong' })).statusCode).toBe(401);
    expect((await inject('GET', '/v1/admin/leads', undefined, admin)).statusCode).toBe(200);
  });
});

describe('política de cancelación', () => {
  const tiers = [{ daysBeforeArrival: 30, refundPercent: 100 }, { daysBeforeArrival: 14, refundPercent: 50 }];
  it('aplica tramos', () => {
    expect(refundPercent(tiers, inDays(45))).toBe(100);
    expect(refundPercent(tiers, inDays(20))).toBe(50);
    expect(refundPercent(tiers, inDays(5))).toBe(0);
  });
});
