import type { CancellationTier } from '../db/schema.js';
import { addDays, daysUntil } from '../lib/dates.js';

const sorted = (t: CancellationTier[]) => [...t].sort((a, b) => b.daysBeforeArrival - a.daysBeforeArrival);

/** % de reembolso si se cancela `now` para una llegada `arrival` (YYYY-MM-DD). */
export function refundPercent(tiers: CancellationTier[], arrival: string, now = new Date()): number {
  const d = daysUntil(now, arrival);
  for (const t of sorted(tiers)) if (d >= t.daysBeforeArrival) return t.refundPercent;
  return 0;
}

/** Fechas límite concretas para mostrar en el checkout ("Full refund until Feb 10"). */
export function cancellationDeadlines(tiers: CancellationTier[], arrival: string) {
  return sorted(tiers).map((t) => ({ until: addDays(arrival, -t.daysBeforeArrival), refundPercent: t.refundPercent, daysBeforeArrival: t.daysBeforeArrival }));
}
