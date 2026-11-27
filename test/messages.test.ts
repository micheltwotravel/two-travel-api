import { describe, it, expect } from 'vitest';
import { renderMessage, tripUrl } from '../src/domain/messages.js';
import { processOutbox } from '../src/domain/outbox.js';
import { testApp } from './helpers.js';
import * as s from '../src/db/schema.js';

describe('mensajes', () => {
  it('confirmación incluye código, fechas y link a la trip page', () => {
    const m = renderMessage('email', 'booking.confirmed', { code: 'TT-1', token: 'tok', leadName: 'Ana Pérez', checkIn: '2027-01-10', checkOut: '2027-01-15', totalCents: 825000 }, 'https://two.travel/')!;
    expect(m.subject).toContain('TT-1');
    expect(m.text).toContain('Hi Ana');
    expect(m.text).toContain('$8,250');
    expect(m.text).toContain('https://two.travel/trip?code=TT-1&token=tok');
  });
  it('whatsapp es corto y sin firma', () => {
    const m = renderMessage('whatsapp', 'booking.confirmed', { code: 'TT-1', token: 't', leadName: 'Ana' }, 'https://x.com')!;
    expect(m.text.length).toBeLessThan(200);
  });
  it('cancelación distingue con y sin reembolso; tópico desconocido devuelve null', () => {
    expect(renderMessage('email', 'booking.cancelled', { code: 'A', refundCents: 5000 }, 'https://x')!.text).toContain('$50');
    expect(renderMessage('email', 'booking.cancelled', { code: 'A', refundCents: 0 }, 'https://x')!.text).toContain('No refund');
    expect(renderMessage('email', 'otro', {}, 'https://x')).toBeNull();
    expect(tripUrl('https://x', {})).toBe('');
  });
  it('el outbox entrega el mensaje ya renderizado', async () => {
    const { ctx } = await testApp({ OUTBOX_WEBHOOK_URL: 'https://hook.test/x' });
    await ctx.db.insert(s.outbox).values({ channel: 'email', topic: 'booking.requested', payload: { code: 'TT-9', leadName: 'Luis Gómez' } });
    let body: any;
    const fake = (async (_u: any, init: any) => { body = JSON.parse(init.body); return new Response('ok'); }) as typeof fetch;
    await processOutbox(ctx.db, ctx.cfg, fake);
    expect(body.message.subject).toContain('TT-9');
    expect(body.message.text).toContain('Hi Luis');
  });
});

describe('envío directo', () => {
  const calls: { url: string; body: any; auth: string }[] = [];
  const fake = (async (url: any, init: any) => { calls.push({ url: String(url), body: JSON.parse(init.body), auth: init.headers.authorization }); return new Response('{}'); }) as typeof fetch;
  it('email por Resend y WhatsApp por Cloud API cuando hay credenciales; el resto no sale', async () => {
    const { ctx } = await testApp({ RESEND_API_KEY: 're_test', WHATSAPP_TOKEN: 'wa_test', WHATSAPP_PHONE_NUMBER_ID: '123' });
    await ctx.db.insert(s.outbox).values([
      { channel: 'email', topic: 'booking.confirmed', payload: { code: 'TT-1', token: 't', leadName: 'Ana', leadEmail: 'ana@example.com' } },
      { channel: 'whatsapp', topic: 'booking.confirmed', payload: { code: 'TT-1', token: 't', leadName: 'Ana', phone: '+57 300 111 2233' } },
      { channel: 'webhook', topic: 'lead.created', payload: { leadId: 'x' } },
    ]);
    expect(await processOutbox(ctx.db, ctx.cfg, fake)).toBe(2);
    expect(calls[0]!.url).toBe('https://api.resend.com/emails');
    expect(calls[0]!.auth).toBe('Bearer re_test');
    expect(calls[0]!.body.to).toEqual(['ana@example.com']);
    expect(calls[1]!.url).toContain('/123/messages');
    expect(calls[1]!.body.to).toBe('573001112233');
  });
  it('un error del proveedor deja el evento pendiente con el error registrado', async () => {
    const { ctx } = await testApp({ RESEND_API_KEY: 're_test' });
    await ctx.db.insert(s.outbox).values({ channel: 'email', topic: 'booking.cancelled', payload: { code: 'A', leadEmail: 'a@b.co', refundCents: 0 } });
    const bad = (async () => new Response('forbidden', { status: 403 })) as typeof fetch;
    expect(await processOutbox(ctx.db, ctx.cfg, bad)).toBe(0);
    const [row] = await ctx.db.select().from(s.outbox);
    expect(row!.sentAt).toBeNull();
    expect(row!.attempts).toBe(1);
    expect(row!.lastError).toContain('403');
  });
});
