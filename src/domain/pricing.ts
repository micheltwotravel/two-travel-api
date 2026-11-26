import { eachNight, nightsBetween } from '../lib/dates.js';

export type RateRange = { startDate: string; endDate: string; nightlyUsd: number }; // endDate inclusivo
export const usdToCents = (usd: number) => Math.round(usd * 100);

export function nightlyFor(date: string, base: number, rates: RateRange[]): number {
  // la tarifa más específica (último inicio) gana si hay solapamientos
  const hit = rates.filter((r) => r.startDate <= date && date <= r.endDate).sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
  return hit ? hit.nightlyUsd : base;
}

export type VillaQuote = {
  nights: number;
  nightly: { date: string; usd: number }[];
  avgNightlyCents: number;
  subtotalCents: number;
  cleaningFeeCents: number;
  serviceFeeCents: number;
};

export function quoteVilla(input: {
  checkIn: string; checkOut: string; baseNightlyUsd: number; cleaningFeeUsd: number; rates: RateRange[]; serviceFeePercent: number;
}): VillaQuote {
  const nights = nightsBetween(input.checkIn, input.checkOut);
  const nightly = eachNight(input.checkIn, input.checkOut).map((date) => ({ date, usd: nightlyFor(date, input.baseNightlyUsd, input.rates) }));
  const subtotalCents = nightly.reduce((s, n) => s + usdToCents(n.usd), 0);
  const cleaningFeeCents = usdToCents(input.cleaningFeeUsd);
  const serviceFeeCents = Math.round(((subtotalCents + cleaningFeeCents) * input.serviceFeePercent) / 100);
  return { nights, nightly, avgNightlyCents: Math.round(subtotalCents / nights), subtotalCents, cleaningFeeCents, serviceFeeCents };
}

export function quoteExperience(input: { pricingUnit: 'per_person' | 'per_boat' | 'per_group'; unitPriceUsd: number; guests: number; units?: number }) {
  const quantity = input.pricingUnit === 'per_person' ? input.guests : (input.units ?? 1);
  const unitPriceCents = usdToCents(input.unitPriceUsd);
  return { quantity, unitPriceCents, totalCents: unitPriceCents * quantity };
}
