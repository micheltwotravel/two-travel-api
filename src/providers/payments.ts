import Stripe from 'stripe';
import { createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
import type { Config } from '../config.js';

export type PaymentEvent = { id: string; type: 'payment.succeeded' | 'payment.failed' | 'ignored'; intentId?: string; amountCents?: number; raw?: string };

export interface PaymentProvider {
  readonly name: string;
  createIntent(i: { amountCents: number; currency: string; bookingCode: string; email: string; idempotencyKey: string }): Promise<{ id: string; clientSecret: string }>;
  refund(i: { intentId: string; amountCents: number; idempotencyKey: string }): Promise<{ id: string }>;
  parseWebhook(rawBody: string, signature: string | undefined): PaymentEvent;
}

class StripeProvider implements PaymentProvider {
  readonly name = 'stripe';
  private stripe: Stripe;
  constructor(key: string, private webhookSecret: string) { this.stripe = new Stripe(key); }
  async createIntent(i: Parameters<PaymentProvider['createIntent']>[0]) {
    const pi = await this.stripe.paymentIntents.create({
      amount: i.amountCents, currency: i.currency.toLowerCase(), receipt_email: i.email,
      automatic_payment_methods: { enabled: true }, metadata: { booking_code: i.bookingCode },
    }, { idempotencyKey: i.idempotencyKey });
    return { id: pi.id, clientSecret: pi.client_secret! };
  }
  async refund(i: Parameters<PaymentProvider['refund']>[0]) {
    const r = await this.stripe.refunds.create({ payment_intent: i.intentId, amount: i.amountCents }, { idempotencyKey: i.idempotencyKey });
    return { id: r.id };
  }
  parseWebhook(rawBody: string, signature: string | undefined): PaymentEvent {
    if (!signature) throw new Error('missing signature');
    const ev = this.stripe.webhooks.constructEvent(rawBody, signature, this.webhookSecret);
    if (ev.type === 'payment_intent.succeeded') {
      const pi = ev.data.object as Stripe.PaymentIntent;
      return { id: ev.id, type: 'payment.succeeded', intentId: pi.id, amountCents: pi.amount_received };
    }
    if (ev.type === 'payment_intent.payment_failed') return { id: ev.id, type: 'payment.failed', intentId: (ev.data.object as Stripe.PaymentIntent).id };
    return { id: ev.id, type: 'ignored' };
  }
}

/** Proveedor simulado para desarrollo/pruebas: el webhook va firmado con HMAC-SHA256 del cuerpo. */
export class MockProvider implements PaymentProvider {
  readonly name = 'mock';
  constructor(private secret: string) {}
  async createIntent(i: Parameters<PaymentProvider['createIntent']>[0]) {
    const id = 'pi_mock_' + randomUUID().replace(/-/g, '').slice(0, 16);
    return { id, clientSecret: `${id}_secret_mock` };
  }
  async refund() { return { id: 're_mock_' + randomUUID().replace(/-/g, '').slice(0, 12) }; }
  sign(body: string) { return createHmac('sha256', this.secret).update(body).digest('hex'); }
  parseWebhook(rawBody: string, signature: string | undefined): PaymentEvent {
    const expected = Buffer.from(this.sign(rawBody));
    const got = Buffer.from(signature ?? '');
    if (expected.length !== got.length || !timingSafeEqual(expected, got)) throw new Error('bad signature');
    const b = JSON.parse(rawBody) as { id: string; type: string; intentId: string; amountCents?: number };
    const type = b.type === 'payment.succeeded' || b.type === 'payment.failed' ? b.type : 'ignored';
    return { id: b.id, type, intentId: b.intentId, amountCents: b.amountCents };
  }
}

export const createPaymentProvider = (cfg: Config): PaymentProvider =>
  cfg.STRIPE_SECRET_KEY && cfg.STRIPE_WEBHOOK_SECRET
    ? new StripeProvider(cfg.STRIPE_SECRET_KEY, cfg.STRIPE_WEBHOOK_SECRET)
    : new MockProvider(cfg.MOCK_PAYMENT_WEBHOOK_SECRET);
