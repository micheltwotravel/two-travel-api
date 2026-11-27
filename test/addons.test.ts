import { describe, it, expect, beforeAll } from 'vitest';
import { testApp, inDays } from './helpers.js';
import * as sch from '../src/db/schema.js';
import { eq } from 'drizzle-orm';

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => { t = await testApp(); });
const post = (url: string, payload: object) => t.app.inject({ method: 'POST', url, payload });

describe('extras en reserva existente', () => {
  it('agrega un extra sin tocar lo cobrado, lo muestra y valida fechas/token/estado', async () => {
    const b = (await post('/v1/bookings', { villaSlug: 'casa-cuartel', checkIn: inDays(50), checkOut: inDays(54), guests: 4, lead: { name: 'Ana Pérez', email: 'ana@example.com' } })).json();
    const base = `/v1/bookings/${b.code}/items?token=${b.accessToken}`;
    const body = { experienceSlug: 'sunset-sail-bay', date: inDays(51), guests: 4 };
    // sin pago todavía: no se puede
    expect((await post(base, body)).statusCode).toBe(400);
    const [row] = await t.ctx.db.select().from(sch.bookings).where(eq(sch.bookings.code, b.code));
    const { raw, sig } = t.signed({ id: 'evt_addon', type: 'payment.succeeded', intentId: row!.stripePaymentIntentId! });
    await t.app.inject({ method: 'POST', url: '/v1/webhooks/payments', payload: raw, headers: { 'content-type': 'application/json', 'x-mock-signature': sig } });
    const before = (await t.app.inject({ url: `/v1/bookings/${b.code}?token=${b.accessToken}` })).json();
    expect(before.status).toBe('confirmed');
    const ok = await post(base, body);
    expect(ok.statusCode).toBe(201);
    expect(ok.json().status).toBe('requested');
    const after = (await t.app.inject({ url: `/v1/bookings/${b.code}?token=${b.accessToken}` })).json();
    expect(after.totals.totalCents).toBe(before.totals.totalCents);
    expect(after.items.some((i: any) => i.slug === 'sunset-sail-bay' && i.status === 'requested')).toBe(true);
    expect((await post(base, { ...body, date: inDays(70) })).json().error.code).toBe('date_outside_stay');
    expect((await post(`/v1/bookings/${b.code}/items?token=wrong-token-123`, body)).statusCode).toBe(404);
  });
});
