/** Plantillas de mensajes transaccionales. El outbox las renderiza al entregar, así el worker
 *  (n8n/Zapier/etc.) recibe el texto final listo para enviar por email o WhatsApp. */
export type Rendered = { subject?: string; text: string };

const usd = (cents: number) => `$${(cents / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const str = (v: unknown, d = '') => (typeof v === 'string' && v ? v : d);

export function tripUrl(siteUrl: string, p: Record<string, unknown>) {
  const code = str(p.code), token = str(p.token);
  if (!code || !token) return '';
  return `${siteUrl.replace(/\/$/, '')}/trip?code=${encodeURIComponent(code)}&token=${encodeURIComponent(token)}`;
}

export function renderMessage(channel: string, topic: string, p: Record<string, unknown>, siteUrl: string): Rendered | null {
  const name = str(p.leadName, 'there').split(' ')[0];
  const code = str(p.code);
  const dates = p.checkIn && p.checkOut ? `${p.checkIn} to ${p.checkOut}` : str(p.date);
  const link = tripUrl(siteUrl, p);
  const sign = '\n\nTwo Travel Concierge\nreservations@two.travel';
  const linkLine = link ? `\n\nYour trip page: ${link}` : '';
  const wa = channel === 'whatsapp';
  switch (topic) {
    case 'booking.confirmed':
      return {
        subject: `Booking confirmed · ${code}`,
        text: wa
          ? `Hi ${name}! Your Two Travel booking ${code} is confirmed${dates ? ` (${dates})` : ''}. ${link ? `Details: ${link}` : ''}`.trim()
          : `Hi ${name},\n\nYour booking ${code} is confirmed${dates ? ` for ${dates}` : ''}${typeof p.totalCents === 'number' ? ` (total ${usd(p.totalCents)})` : ''}. We will share the exact address and arrival details with you before check-in.${linkLine}${sign}`,
      };
    case 'booking.requested':
      return {
        subject: `We received your request · ${code}`,
        text: `Hi ${name},\n\nWe received your request ${code}${dates ? ` for ${dates}` : ''}. A concierge will confirm availability and send you the next steps. You have not been charged.${sign}`,
      };
    case 'booking.cancelled':
      return {
        subject: `Booking cancelled · ${code}`,
        text: `Hi ${name},\n\nYour booking ${code} has been cancelled.${typeof p.refundCents === 'number' && p.refundCents > 0 ? ` A refund of ${usd(p.refundCents)} is on its way to your original payment method.` : ' No refund applies under the cancellation policy.'}${sign}`,
      };
    case 'booking.addon_requested':
      return { subject: `Extra requested · ${code}`, text: `Hi ${name},\n\nWe received your request to add ${str(p.experience, 'an experience')}${p.date ? ` on ${p.date}` : ''} to booking ${code}${typeof p.estimateCents === 'number' ? ` (estimate ${usd(p.estimateCents)})` : ''}. A concierge will confirm availability and send you the payment details. Nothing has been charged.${sign}` };
    case 'lead.created':
      return { subject: 'We got your message', text: `Hi ${name},\n\nThanks for reaching out. A Two Travel concierge will contact you shortly.${sign}` };
    default:
      return null;
  }
}
