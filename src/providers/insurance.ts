/**
 * Protección de viaje (checkout paso 3, "Offered with Allianz Travel").
 * No hay credenciales ni documentación de la API de Allianz en el proyecto, así que esto es una
 * interfaz + un proveedor SIMULADO (prima = % del costo del viaje). Cuando se tenga el contrato,
 * se implementa `AllianzProvider` con la misma interfaz y se cambia en createInsuranceProvider.
 * La oferta y la decisión del cliente ya quedan guardadas en `insurance_offers`.
 */
export type InsuranceQuote = { provider: string; planCode: string; premiumCents: number; quoteId: string; disclosure: string };

export interface InsuranceProvider {
  readonly name: string;
  quote(i: { tripCostCents: number; travelers: number; checkIn: string; checkOut: string; destination: string }): Promise<InsuranceQuote>;
  purchase(i: { quoteId: string; bookingCode: string }): Promise<{ policyId: string }>;
}

export class StubInsuranceProvider implements InsuranceProvider {
  readonly name = 'allianz-stub';
  constructor(private rate = 0.07) {}
  async quote(i: Parameters<InsuranceProvider['quote']>[0]): Promise<InsuranceQuote> {
    return {
      provider: this.name, planCode: 'STUB-STANDARD', quoteId: `stubq_${i.checkIn}_${i.travelers}`,
      premiumCents: Math.round(i.tripCostCents * this.rate),
      disclosure: 'Coverage, limits and exclusions are set by Allianz. [Allianz disclosure text]',
    };
  }
  async purchase(i: { quoteId: string; bookingCode: string }) { return { policyId: `stubpol_${i.bookingCode}` }; }
}

export const createInsuranceProvider = (): InsuranceProvider => new StubInsuranceProvider();
