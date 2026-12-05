/**
 * Transactional Booking & Response Email Service
 *
 * Uses `dispatchEmail(..., tenantId)` so emails are sent via the subdomain
 * tenant's Email Management config (if configured) or fall back to the
 * Super Admin platform Email Management config.
 *
 * All functions are non-blocking safe — failures are logged and never abort
 * the primary booking/request transaction.
 */

import { dispatchEmail } from './salesMessageDispatch';

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface BookingConfirmationEmailInput {
  to: string;
  guestName: string;
  hotelName?: string;
  reservationIds: string[];
  checkIn: string;
  checkOut: string;
  totalAmount?: number;
  status: string;
  paymentStatus?: string;
  roomSummary?: string;
  tenantId?: string | null;
}

export async function sendBookingConfirmationEmail(input: BookingConfirmationEmailInput): Promise<void> {
  const recipient = (input.to || '').trim();
  if (!recipient) return;

  const hotel = escapeHtml(input.hotelName || 'SELEDA Hotel');
  const guest = escapeHtml(input.guestName || 'Guest');
  const refs = input.reservationIds.map(escapeHtml).join(', ');
  const isPaid = input.paymentStatus === 'Paid';
  const subject = isPaid
    ? `Booking & Payment Confirmed — ${input.hotelName || 'SELEDA Hotel'} (${input.reservationIds[0] || ''})`
    : `Booking Confirmation — ${input.hotelName || 'SELEDA Hotel'} (${input.reservationIds[0] || ''})`;

  const totalLine =
    typeof input.totalAmount === 'number' && Number.isFinite(input.totalAmount)
      ? `<tr><td style="padding:6px 0;color:#64748b">Total Amount</td><td style="padding:6px 0;font-weight:600;text-align:right">${input.totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td></tr>`
      : '';

  const roomLine = input.roomSummary
    ? `<tr><td style="padding:6px 0;color:#64748b">Room(s)</td><td style="padding:6px 0;font-weight:600;text-align:right">${escapeHtml(input.roomSummary)}</td></tr>`
    : '';

  const html = `
    <div style="font-family:system-ui,-apple-system,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#0f172a;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px">
      <h2 style="margin:0 0 8px;font-size:20px">${hotel}</h2>
      <p style="margin:0 0 16px;color:#475569;font-size:14px">
        ${isPaid ? 'Your payment has been received and your reservation is confirmed.' : 'Thank you for your reservation. Here are your booking details:'}
      </p>
      <p style="margin:0 0 16px;font-size:14px">Dear <strong>${guest}</strong>,</p>
      <table style="width:100%;border-collapse:collapse;font-size:14px;border-top:1px solid #e2e8f0;border-bottom:1px solid #e2e8f0;margin-bottom:16px">
        <tr><td style="padding:6px 0;color:#64748b">Confirmation Ref</td><td style="padding:6px 0;font-weight:600;text-align:right;font-family:monospace">${refs}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b">Status</td><td style="padding:6px 0;font-weight:600;text-align:right">${escapeHtml(input.status)}</td></tr>
        ${isPaid ? '<tr><td style="padding:6px 0;color:#64748b">Payment</td><td style="padding:6px 0;font-weight:600;color:#059669;text-align:right">Paid</td></tr>' : ''}
        <tr><td style="padding:6px 0;color:#64748b">Check-in</td><td style="padding:6px 0;font-weight:600;text-align:right">${escapeHtml(input.checkIn)}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b">Check-out</td><td style="padding:6px 0;font-weight:600;text-align:right">${escapeHtml(input.checkOut)}</td></tr>
        ${roomLine}
        ${totalLine}
      </table>
      <p style="margin:0;color:#64748b;font-size:12px">
        If you need to modify your stay or have any questions, please reply to this email or contact ${hotel}.
      </p>
    </div>
  `;

  try {
    const res = await dispatchEmail(subject, html, [recipient], input.tenantId);
    if (res.error) {
      console.warn(`[BookingEmail] Failed to send confirmation to ${recipient} (${res.provider}): ${res.error}`);
    }
  } catch (err) {
    console.warn('[BookingEmail] Unexpected error sending confirmation:', err);
  }
}

export interface ResponseEmailInput {
  to: string;
  recipientName?: string;
  hotelName?: string;
  subject: string;
  heading: string;
  message: string;
  referenceId?: string;
  tenantId?: string | null;
}

export async function sendEmailResponse(input: ResponseEmailInput): Promise<void> {
  const recipient = (input.to || '').trim();
  if (!recipient) return;

  const hotel = escapeHtml(input.hotelName || 'SELEDA');
  const name = escapeHtml(input.recipientName || 'Guest');
  const refBlock = input.referenceId
    ? `<p style="margin:12px 0;font-size:13px;color:#475569">Reference: <strong style="font-family:monospace">${escapeHtml(input.referenceId)}</strong></p>`
    : '';

  const html = `
    <div style="font-family:system-ui,-apple-system,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#0f172a;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px">
      <h2 style="margin:0 0 8px;font-size:18px">${hotel} — ${escapeHtml(input.heading)}</h2>
      <p style="margin:12px 0;font-size:14px">Dear <strong>${name}</strong>,</p>
      <p style="margin:12px 0;font-size:14px;line-height:1.5;color:#334155">${escapeHtml(input.message)}</p>
      ${refBlock}
      <p style="margin:16px 0 0;color:#64748b;font-size:12px">Thank you for contacting ${hotel}.</p>
    </div>
  `;

  try {
    const res = await dispatchEmail(input.subject, html, [recipient], input.tenantId);
    if (res.error) {
      console.warn(`[ResponseEmail] Failed to send to ${recipient} (${res.provider}): ${res.error}`);
    }
  } catch (err) {
    console.warn('[ResponseEmail] Unexpected error:', err);
  }
}
