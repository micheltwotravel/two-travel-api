import { describe, it, expect, beforeAll } from 'vitest';
import { testApp, admin } from './helpers.js';

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => { t = await testApp(); });
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]);
const up = (payload: object, headers: Record<string, string> = admin) => t.app.inject({ method: 'POST', url: '/v1/admin/media', headers, payload });

describe('imágenes', () => {
  it('sube, sirve con cache y se puede usar en photos de una villa', async () => {
    const r = await up({ contentType: 'image/png', dataBase64: png.toString('base64'), alt: 'Fachada' });
    expect(r.statusCode).toBe(201);
    const { url } = r.json();
    const g = await t.app.inject({ url });
    expect(g.statusCode).toBe(200);
    expect(g.headers['content-type']).toBe('image/png');
    expect(g.headers['cache-control']).toContain('immutable');
    expect(g.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(Buffer.from(g.rawPayload).equals(png)).toBe(true);
    const v = await t.app.inject({ method: 'GET', url: '/v1/villas/casa-cuartel' });
    const cur = v.json();
    expect(cur.slug).toBe('casa-cuartel');
    const put = await t.app.inject({ method: 'PUT', url: '/v1/admin/experiences/sunset-sail-bay', headers: admin, payload: { destinationSlug: 'cartagena', kind: 'boat', name: 'Sunset sail on the bay', category: 'On the water', basePriceUsd: 450, status: 'published', photos: [{ url, alt: 'Fachada' }] } });
    expect(put.statusCode).toBe(200);
    expect((await t.app.inject({ url: '/v1/experiences/sunset-sail-bay' })).json().photos[0].url).toBe(url);
  });
  it('rechaza sin clave, tipo falso, SVG y archivos que no son la imagen', async () => {
    expect((await up({ contentType: 'image/png', dataBase64: png.toString('base64') }, {})).statusCode).toBe(401);
    expect((await up({ contentType: 'image/svg+xml', dataBase64: Buffer.from('<svg onload=alert(1)/>').toString('base64') })).statusCode).toBe(400);
    expect((await up({ contentType: 'image/jpeg', dataBase64: png.toString('base64') })).json().error.code).toBe('bad_image');
  });
  it('id inválido o inexistente devuelve 404', async () => {
    expect((await t.app.inject({ url: '/v1/media/abc' })).statusCode).toBe(404);
    expect((await t.app.inject({ url: '/v1/media/00000000-0000-0000-0000-000000000000' })).statusCode).toBe(404);
  });
});
