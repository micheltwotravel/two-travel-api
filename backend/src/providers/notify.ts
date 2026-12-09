import type { Config } from '../config.js';

type F = typeof fetch;

/** Email vía Resend. */
export async function sendEmail(cfg: Config, to: string, subject: string, text: string, fetchFn: F = fetch) {
  const res = await fetchFn('https://api.resend.com/emails', {
    method: 'POST', headers: { authorization: `Bearer ${cfg.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: cfg.EMAIL_FROM, to: [to], subject, text }), signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Resend HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

/** WhatsApp Cloud API. Texto libre solo llega dentro de la ventana de 24 h de una conversación; fuera de ella Meta exige una plantilla aprobada. */
export async function sendWhatsApp(cfg: Config, phone: string, text: string, fetchFn: F = fetch) {
  const to = phone.replace(/\D/g, '');
  if (to.length < 8) throw new Error('Teléfono inválido');
  const res = await fetchFn(`https://graph.facebook.com/v20.0/${cfg.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: 'POST', headers: { authorization: `Bearer ${cfg.WHATSAPP_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body: text } }), signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`WhatsApp HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
}
