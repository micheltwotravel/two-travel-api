import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testApp } from './helpers.js';
import { syncLeadsToHubspot } from '../src/domain/hubspot.js';
import * as s from '../src/db/schema.js';

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => { t = await testApp({ HUBSPOT_ACCESS_TOKEN: 'pat-test', HUBSPOT_DEAL_STAGE_ID: 'stage123' }); });
afterAll(async () => { await t.app.close(); });

describe('HubSpot', () => {
  it('crea contacto + deal asociado y marca el lead como sincronizado', async () => {
    await t.app.inject({ method: 'POST', url: '/v1/leads', payload: { source: 'plan_your_trip', name: 'Ana María Pérez', email: 'Ana@Example.com', destination: 'cartagena', guests: 8 } });
    const calls: { url: string; body: any; auth: string }[] = [];
    const fake = (async (url: string, init: any) => {
      calls.push({ url, body: JSON.parse(init.body), auth: init.headers.authorization });
      return new Response(JSON.stringify(url.includes('contacts') ? { results: [{ id: 'c1' }] } : { id: 'd1' }), { status: 200 });
    }) as unknown as typeof fetch;
    expect(await syncLeadsToHubspot(t.ctx.db, t.ctx.cfg, fake)).toBe(1);
    expect(calls[0]!.url).toContain('/contacts/batch/upsert');
    expect(calls[0]!.body.inputs[0]).toMatchObject({ id: 'ana@example.com', idProperty: 'email', properties: { firstname: 'Ana', lastname: 'María Pérez' } });
    expect(calls[1]!.body.properties.dealstage).toBe('stage123');
    expect(calls[1]!.body.associations[0].to.id).toBe('c1');
    expect(calls[0]!.auth).toBe('Bearer pat-test');
    const [l] = await t.ctx.db.select().from(s.leads);
    expect(l).toMatchObject({ hubspotContactId: 'c1', hubspotDealId: 'd1' });
    expect(l!.syncedAt).not.toBeNull();
    expect(await syncLeadsToHubspot(t.ctx.db, t.ctx.cfg, fake)).toBe(0); // no duplica
  });
  it('si HubSpot falla, reintenta sin duplicar el contacto', async () => {
    await t.app.inject({ method: 'POST', url: '/v1/leads', payload: { email: 'luis@example.com', name: 'Luis' } });
    let n = 0;
    const flaky = (async (url: string) => {
      n++;
      if (url.includes('deals') && n === 2) return new Response('boom', { status: 500 });
      return new Response(JSON.stringify(url.includes('contacts') ? { results: [{ id: 'c2' }] } : { id: 'd2' }), { status: 200 });
    }) as unknown as typeof fetch;
    expect(await syncLeadsToHubspot(t.ctx.db, t.ctx.cfg, flaky)).toBe(0);
    expect(await syncLeadsToHubspot(t.ctx.db, t.ctx.cfg, flaky)).toBe(1);
  });
  it('sin token no hace nada', async () => {
    expect(await syncLeadsToHubspot(t.ctx.db, { ...t.ctx.cfg, HUBSPOT_ACCESS_TOKEN: undefined })).toBe(0);
  });
});
