import { and, asc, eq, isNull, lt } from 'drizzle-orm';
import type { Db } from '../db/index.js';
import type { Config } from '../config.js';
import * as s from '../db/schema.js';
import { renderMessage } from './messages.js';

/** Entrega eventos pendientes a OUTBOX_WEBHOOK_URL (n8n/Zapier/worker propio que envía email/WhatsApp). */
export async function processOutbox(db: Db, cfg: Config, fetchFn: typeof fetch = fetch, batch = 20) {
  if (!cfg.OUTBOX_WEBHOOK_URL) return 0;
  const rows = await db.select().from(s.outbox).where(and(isNull(s.outbox.sentAt), lt(s.outbox.attempts, 5))).orderBy(asc(s.outbox.createdAt)).limit(batch);
  let sent = 0;
  for (const r of rows) {
    try {
      const res = await fetchFn(cfg.OUTBOX_WEBHOOK_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: r.id, channel: r.channel, topic: r.topic, payload: r.payload, message: renderMessage(r.channel, r.topic, r.payload as Record<string, unknown>, cfg.PUBLIC_SITE_URL) }), signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await db.update(s.outbox).set({ sentAt: new Date(), attempts: r.attempts + 1 }).where(eq(s.outbox.id, r.id));
      sent++;
    } catch (e) {
      await db.update(s.outbox).set({ attempts: r.attempts + 1, lastError: String(e) }).where(eq(s.outbox.id, r.id));
    }
  }
  return sent;
}
