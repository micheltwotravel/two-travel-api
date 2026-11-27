import { describe, it, expect } from 'vitest';
import { parseIcs, buildIcs, syncIcal } from '../src/domain/ical.js';
import { testApp, admin, inDays } from './helpers.js';
import * as s from '../src/db/schema.js';
import { eq } from 'drizzle-orm';

describe('iCal', () => {
  it('parsea fechas DATE, DATE-TIME, líneas dobladas y descarta canceladas', () => {
    const ics = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20270110', 'DTEND;VALUE=DATE:20270115', 'SUMMARY:Reserved', 'END:VEVENT',
      'BEGIN:VEVENT', 'DTSTART:20270201T150000Z', 'DTEND:20270203T110000Z', 'SUMMARY:Lar', ' go', 'END:VEVENT',
      'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20270301', 'STATUS:CANCELLED', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    expect(parseIcs(ics)).toEqual([{ start: '2027-01-10', end: '2027-01-15' }, { start: '2027-02-01', end: '2027-02-03' }]);
  });
  it('genera un .ics válido', () => {
    const out = buildIcs('Casa X', 'casa-x', [{ start: '2027-01-10', end: '2027-01-15' }]);
    expect(out).toContain('BEGIN:VCALENDAR');
    expect(out).toContain('DTSTART;VALUE=DATE:20270110');
    expect(out).toContain('DTEND;VALUE=DATE:20270115');
  });
  it('importa bloqueos externos, bloquea disponibilidad y no los reexporta', async () => {
    const { app, ctx } = await testApp();
    const [v] = await ctx.db.select().from(s.villas).where(eq(s.villas.slug, 'casa-cuartel'));
    const a = inDays(40), b = inDays(45);
    const ics = `BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART;VALUE=DATE:${a.replaceAll('-', '')}\nDTEND;VALUE=DATE:${b.replaceAll('-', '')}\nEND:VEVENT\nEND:VCALENDAR`;
    const fake = (async () => new Response(ics)) as typeof fetch;
    expect(await syncIcal(ctx.db, v!.id, ['https://cal.example.com/a.ics'], fake)).toBe(1);
    const av = await app.inject({ url: `/v1/villas/casa-cuartel/availability?from=${a}&to=${b}` });
    expect(av.json().blocked.length).toBe(1);
    const cal = await app.inject({ url: '/v1/villas/casa-cuartel/calendar.ics' });
    expect(cal.headers['content-type']).toContain('text/calendar');
    expect(cal.body).not.toContain(`DTSTART;VALUE=DATE:${a.replaceAll('-', '')}`);
    // re-sync reemplaza, no duplica
    await syncIcal(ctx.db, v!.id, ['https://cal.example.com/a.ics'], fake);
    const rows = await ctx.db.select().from(s.villaBlocks).where(eq(s.villaBlocks.reason, 'ical'));
    expect(rows.length).toBe(1);
  });
  it('rechaza URLs no https o internas', async () => {
    const { ctx } = await testApp();
    const [v] = await ctx.db.select().from(s.villas).limit(1);
    await expect(syncIcal(ctx.db, v!.id, ['http://x.com/a.ics'])).rejects.toThrow();
    await expect(syncIcal(ctx.db, v!.id, ['https://127.0.0.1/a.ics'])).rejects.toThrow();
  });
  it('admin: sin URLs devuelve 400', async () => {
    const { app } = await testApp();
    const r = await app.inject({ method: 'POST', url: '/v1/admin/villas/casa-cuartel/ical-sync', headers: admin, payload: {} });
    expect(r.statusCode).toBe(400);
  });
});
