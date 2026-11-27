import { afterAll, beforeAll, expect, it } from 'vitest';
import { testApp, inDays } from './helpers.js';

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => { t = await testApp(); });
afterAll(async () => { await t.app.close(); });

it('playground y simulador de pago funcionan en staging', async () => {
  expect((await t.app.inject({ method: 'GET', url: '/playground' })).statusCode).toBe(200);
  const b = (await t.app.inject({ method: 'POST', url: '/v1/bookings', payload: { villaSlug: 'casa-cuartel', checkIn: inDays(50), checkOut: inDays(53), guests: 4, lead: { name: 'Ana', email: 'a@b.co' } } })).json();
  const p = await t.app.inject({ method: 'POST', url: '/v1/dev/simulate-payment', payload: { code: b.code } });
  expect(p.json().confirmed).toBe(true);
});
it('no existe en producción', async () => {
  const { buildApp } = await import('../src/app.js'); const { loadConfig } = await import('../src/config.js');
  const cfg = loadConfig({ NODE_ENV: 'production', DATABASE_URL: 'postgres://x', ADMIN_API_KEY: 'x'.repeat(20), STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_x' } as NodeJS.ProcessEnv);
  const fakeHandle = { db: t.ctx.db, close: async () => {}, migrate: async () => {} };
  const { app } = await buildApp({ cfg, handle: fakeHandle });
  expect((await app.inject({ method: 'GET', url: '/playground' })).statusCode).toBe(404);
  expect((await app.inject({ method: 'POST', url: '/v1/dev/simulate-payment', payload: { code: 'x' } })).statusCode).toBe(404);
});
it('POST con content-type json y cuerpo vacío no falla', async () => {
  const r = await t.app.inject({ method: 'POST', url: '/v1/bookings/TT-XXXXXX/cancel?token=tokentokentoken', headers: { 'content-type': 'application/json' } });
  expect(r.statusCode).toBe(404);
});
it('el sitio de staging sirve las pantallas de experiencias, barcos y servicios', async () => {
  for (const url of ['/', '/boats', '/experiences', '/services', '/boats/sunset-sail-bay', '/experiences/walled-city-food-walk']) {
    expect((await t.app.inject({ method: 'GET', url })).statusCode, url).toBe(200);
  }
});
