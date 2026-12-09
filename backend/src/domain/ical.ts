import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '../db/index.js';
import * as s from '../db/schema.js';
import { addDays, today } from '../lib/dates.js';

export type Range = { start: string; end: string };
const ymd = (d: string) => `${d.slice(0, 4)}${d.slice(5, 7)}${d.slice(8, 10)}`;

/** Calendario público de una villa (para Airbnb/VRBO/Google Calendar). No reexporta bloqueos importados para evitar bucles. */
export function buildIcs(villaName: string, slug: string, ranges: Range[], now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Two Travel//Availability//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${villaName}`];
  ranges.forEach((r, i) => lines.push('BEGIN:VEVENT', `UID:${slug}-${r.start}-${i}@two.travel`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${ymd(r.start)}`, `DTEND;VALUE=DATE:${ymd(r.end)}`, 'SUMMARY:Reserved', 'END:VEVENT'));
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

const toIso = (v: string) => (/^\d{8}/.test(v) ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}` : null);

/** Lee VEVENTs con fechas (DATE o DATE-TIME) → rangos [inicio, fin) de noches. */
export function parseIcs(text: string): Range[] {
  const unfolded = text.replace(/\r?\n[ \t]/g, '');
  const out: Range[] = [];
  for (const block of unfolded.split('BEGIN:VEVENT').slice(1)) {
    const body = block.split('END:VEVENT')[0] ?? '';
    if (/^STATUS:CANCELLED/im.test(body)) continue;
    const get = (k: string) => new RegExp(`^${k}[^:\\r\\n]*:(.+)$`, 'im').exec(body)?.[1]?.trim();
    const start = toIso(get('DTSTART') ?? '');
    if (!start) continue;
    let end = toIso(get('DTEND') ?? '') ?? addDays(start, 1);
    if (end <= start) end = addDays(start, 1);
    out.push({ start, end });
  }
  return out;
}

function assertSafeUrl(raw: string) {
  const u = new URL(raw);
  if (u.protocol !== 'https:') throw new Error('Solo se aceptan URLs https');
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|\[)/.test(u.hostname) || /^172\.(1[6-9]|2\d|3[01])\./.test(u.hostname) || !u.hostname.includes('.')) throw new Error('Host no permitido');
}

/** Reemplaza los bloqueos 'ical' de la villa por los de los calendarios externos. */
export async function syncIcal(db: Db, villaId: string, urls: string[], fetchFn: typeof fetch = fetch) {
  const ranges: Range[] = [];
  for (const url of urls) {
    assertSafeUrl(url);
    const res = await fetchFn(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status} en ${new URL(url).host}`);
    ranges.push(...parseIcs(await res.text()));
  }
  const t0 = today();
  const future = ranges.filter((r) => r.end > t0);
  await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    await t.delete(s.villaBlocks).where(and(eq(s.villaBlocks.villaId, villaId), eq(s.villaBlocks.reason, 'ical')));
    if (future.length) await t.insert(s.villaBlocks).values(future.map((r) => ({ villaId, startDate: r.start, endDate: r.end, reason: 'ical' })));
    await t.update(s.villas).set({ icalSyncedAt: new Date(), icalError: null }).where(eq(s.villas.id, villaId));
  });
  return future.length;
}

export async function syncAllIcal(db: Db, fetchFn: typeof fetch = fetch) {
  const rows = await db.select({ id: s.villas.id, urls: s.villas.icalImportUrls }).from(s.villas).where(sql`jsonb_array_length(${s.villas.icalImportUrls}) > 0`);
  let n = 0;
  for (const r of rows) {
    try { n += await syncIcal(db, r.id, r.urls, fetchFn); } catch (e) { await db.update(s.villas).set({ icalError: String(e).slice(0, 300) }).where(eq(s.villas.id, r.id)); }
  }
  return n;
}

