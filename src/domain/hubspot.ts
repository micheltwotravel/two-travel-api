import { and, asc, eq, isNull, lt } from 'drizzle-orm';
import type { Db } from '../db/index.js';
import type { Config } from '../config.js';
import * as s from '../db/schema.js';

const API = 'https://api.hubapi.com';
const DEAL_TO_CONTACT = 3; // associationTypeId HUBSPOT_DEFINED deal -> contact

const SOURCE_LABEL: Record<string, string> = {
  plan_your_trip: 'Plan your trip', concierge_request: 'Concierge request', luna_chat: 'Luna chat', contact: 'Contact form', other: 'Website booking',
};

/** Envía a HubSpot los leads pendientes: contacto (upsert por email) + deal asociado. Reintenta hasta 5 veces. */
export async function syncLeadsToHubspot(db: Db, cfg: Config, fetchFn: typeof fetch = fetch, batch = 20) {
  const token = cfg.HUBSPOT_ACCESS_TOKEN;
  if (!token) return 0;
  const rows = await db.select().from(s.leads).where(and(isNull(s.leads.syncedAt), lt(s.leads.syncAttempts, 5))).orderBy(asc(s.leads.createdAt)).limit(batch);
  const call = async (path: string, body: unknown) => {
    const res = await fetchFn(API + path, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`HubSpot ${path} -> HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return res.json() as Promise<any>;
  };
  let done = 0;
  for (const l of rows) {
    try {
      let contactId = l.hubspotContactId;
      if (!contactId && l.email) {
        const [first, ...rest] = (l.name ?? '').trim().split(/\s+/);
        const props: Record<string, string> = { email: l.email };
        if (first) props.firstname = first;
        if (rest.length) props.lastname = rest.join(' ');
        if (l.phone) props.phone = l.phone;
        const r = await call('/crm/v3/objects/contacts/batch/upsert', { inputs: [{ id: l.email, idProperty: 'email', properties: props }] });
        contactId = r.results?.[0]?.id ?? null;
      }
      let dealId = l.hubspotDealId;
      if (!dealId) {
        const p = l.payload as Record<string, unknown>;
        const label = SOURCE_LABEL[l.source] ?? l.source;
        const description = [l.message, l.destinationSlug && `Destino: ${l.destinationSlug}`, l.checkIn && `Llegada: ${l.checkIn}`, l.checkOut && `Salida: ${l.checkOut}`, l.guests && `Huéspedes: ${l.guests}`, p.bookingCode && `Reserva: ${p.bookingCode}`, p.villa && `Villa: ${p.villa}`].filter(Boolean).join('\n');
        const r = await call('/crm/v3/objects/deals', {
          properties: { dealname: `${label} · ${l.name ?? l.email ?? l.phone ?? 'sin nombre'}`, pipeline: cfg.HUBSPOT_PIPELINE_ID, dealstage: cfg.HUBSPOT_DEAL_STAGE_ID, description },
          associations: contactId ? [{ to: { id: contactId }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: DEAL_TO_CONTACT }] }] : [],
        });
        dealId = r.id ?? null;
      }
      await db.update(s.leads).set({ syncedAt: new Date(), hubspotContactId: contactId, hubspotDealId: dealId, syncError: null, syncAttempts: l.syncAttempts + 1 }).where(eq(s.leads.id, l.id));
      done++;
    } catch (e) {
      // el contacto se crea con upsert por email, así que reintentar no lo duplica
      await db.update(s.leads).set({ syncAttempts: l.syncAttempts + 1, syncError: String(e).slice(0, 500) }).where(eq(s.leads.id, l.id));
    }
  }
  return done;
}
