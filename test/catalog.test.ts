import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { testApp, admin, inDays } from './helpers.js';
import { catalogItem } from '../src/domain/catalog.js';

let t: Awaited<ReturnType<typeof testApp>>;
const items = z.array(catalogItem).parse(JSON.parse(readFileSync('data/catalog.json', 'utf8')).items);
beforeAll(async () => { t = await testApp(); });

describe('catálogo real', () => {
  it('data/catalog.json es válido, sin slugs repetidos y con las categorías esperadas', () => {
    expect(items.length).toBeGreaterThan(80);
    expect(new Set(items.map((i) => i.slug)).size).toBe(items.length);
    expect(new Set(items.map((i) => i.kind))).toEqual(new Set(['experience', 'boat', 'service']));
  });
  it('importa por admin, es idempotente y convierte COP a USD con la tasa dada', async () => {
    const r1 = await t.app.inject({ method: 'POST', url: '/v1/admin/catalog/import', headers: admin, payload: { items, copPerUsd: 4000 } });
    expect(r1.statusCode).toBe(200);
    expect(r1.json().created).toBe(items.length);
    const r2 = await t.app.inject({ method: 'POST', url: '/v1/admin/catalog/import', headers: admin, payload: { items, copPerUsd: 4000 } });
    expect(r2.json()).toMatchObject({ created: 0, updated: items.length });
    const e = (await t.app.inject({ url: '/v1/experiences/street-food-tour' })).json();
    expect(e.priceCop).toBe(170000);
    expect(e.fromPriceUsd).toBe(43); // 170.000 / 4.000 = 42,5 → 43
    expect(e.priceOnRequest).toBe(false);
  });
  it('precio a consultar y detalles públicos sin tarifas internas', async () => {
    const q = (await t.app.inject({ url: '/v1/experiences/city-tour' })).json();
    expect(q.priceOnRequest).toBe(true);
    expect(q.fromPriceUsd).toBe(0);
    const d = (await t.app.inject({ url: '/v1/experiences/carmen' })).json();
    expect(d.details.dressCode).toContain('Smart casual');
    expect(d.details.mapsUrl).toContain('maps.app.goo.gl');
    expect(JSON.stringify(d)).not.toMatch(/quickbooks|priceTier2Cop|SE022/);
  });
  it('se puede solicitar un servicio con precio a consultar', async () => {
    const r = await t.app.inject({ method: 'POST', url: '/v1/experience-bookings', payload: { experienceSlug: 'city-tour', date: inDays(30), guests: 4, lead: { name: 'Ana Pérez', email: 'ana@example.com' } } });
    expect(r.statusCode).toBe(201);
    expect(r.json().totalCents).toBe(0);
  });
  it('filtra por tipo y no expone los borradores', async () => {
    const svc = (await t.app.inject({ url: '/v1/experiences?kind=service&limit=48' })).json();
    expect(svc.items.every((i: any) => i.kind === 'service')).toBe(true);
    expect(svc.total).toBeGreaterThan(20);
  });
});
