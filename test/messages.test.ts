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
