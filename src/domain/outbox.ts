import { and, asc, eq, isNull, lt } from 'drizzle-orm';
import type { Db } from '../db/index.js';
import type { Config } from '../config.js';
import * as s from '../db/schema.js';
import { renderMessage } from './messages.js';
import { sendEmail, sendWhatsApp } from '../providers/notify.js';

/** Entrega eventos pendientes. Email/WhatsApp salen directo si hay credenciales; el resto (y lo que no tenga envío directo) va a OUTBOX_WEBHOOK_URL. */
export async function processOutbox(db: Db, cfg: Config, fetchFn: typeof fetch = fetch, batch = 20) {
  const directEmail = !!cfg.RESEND_API_KEY, directWa = !!(cfg.WHATSAPP_TOKEN && cfg.WHATSAPP_PHONE_NUMBER_ID);
  if (!cfg.OUTBOX_WEBHOOK_URL && !directEmail && !directWa) return 0;
  const rows = await db.select().from(s.outbox).where(and(isNull(s.outbox.sentAt), lt(s.outbox.attempts, 5))).orderBy(asc(s.outbox.createdAt)).limit(batch);
  let sent = 0;
  for (const r of rows) {
    const p = r.payload as Record<string, unknown>;
    const message = renderMessage(r.channel, r.topic, p, cfg.PUBLIC_SITE_URL);
    try {
      if (r.channel === 'email' && directEmail && message && typeof p.leadEmail === 'string') await sendEmail(cfg, p.leadEmail, message.subject ?? 'Two Travel', message.text, fetchFn);
      else if (r.channel === 'whatsapp' && directWa && message && typeof p.phone === 'string') await sendWhatsApp(cfg, p.phone, message.text, fetchFn);
      else if (cfg.OUTBOX_WEBHOOK_URL) {
        const res = await fetchFn(cfg.OUTBOX_WEBHOOK_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: r.id, channel: r.channel, topic: r.topic, payload: r.payload, message }), signal: AbortSignal.timeout(10_000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
      } else continue; // sin ruta de entrega para este evento: queda pendiente
      await db.update(s.outbox).set({ sentAt: new Date(), attempts: r.attempts + 1 }).where(eq(s.outbox.id, r.id));
      sent++;
    } catch (e) {
      await db.update(s.outbox).set({ attempts: r.attempts + 1, lastError: String(e) }).where(eq(s.outbox.id, r.id));
    }
  }
  return sent;
}
