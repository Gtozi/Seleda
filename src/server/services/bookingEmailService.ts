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
import { getNotificationTemplate, renderTemplate } from './adminConfigService';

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
  isPromoted?: boolean;
  guestId?: string | null;
  guestPortalUrl?: string | null;
}

export async function sendBookingConfirmationEmail(input: BookingConfirmationEmailInput): Promise<void> {
  const recipient = (input.to || '').trim();
  if (!recipient || recipient.toLowerCase() === 'guest@example.com') return;

  const hotelNameRaw = input.hotelName || 'SELEDA Hotel';
  const hotel = escapeHtml(hotelNameRaw);
  const guest = escapeHtml(input.guestName || 'Guest');
  const refs = input.reservationIds.map(escapeHtml).join(', ');
  const firstRef = input.reservationIds[0] || '';
  const statusLower = String(input.status || '').toLowerCase();
  const isWaitlisted = statusLower === 'waitlisted' || statusLower === 'waitlist';
  const isPaid = input.paymentStatus === 'Paid';

  const defaultSubject = isWaitlisted
    ? `Waitlist Confirmation — ${hotelNameRaw} (${firstRef})`
    : input.isPromoted
      ? `Waitlist Promoted — Booking Confirmed — ${hotelNameRaw} (${firstRef})`
      : isPaid
        ? `Booking & Payment Confirmed — ${hotelNameRaw} (${firstRef})`
        : `Booking Confirmation — ${hotelNameRaw} (${firstRef})`;

  const introText = isWaitlisted
    ? 'Your reservation request has been added to our waitlist. We will notify you promptly if a room becomes available.'
    : input.isPromoted
      ? 'Great news! Your waitlisted reservation has been promoted and is now confirmed.'
      : isPaid
        ? 'Your payment has been received and your reservation is confirmed.'
        : 'Thank you for your reservation. Here are your booking details:';

  const refLabel = isWaitlisted ? 'Waitlist Ref' : 'Confirmation Ref';

  const totalLine =
    typeof input.totalAmount === 'number' && Number.isFinite(input.totalAmount)
      ? `<tr><td style="padding:6px 0;color:#64748b">Total Amount</td><td style="padding:6px 0;font-weight:600;text-align:right">${input.totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td></tr>`
      : '';

  const roomLine = input.roomSummary
    ? `<tr><td style="padding:6px 0;color:#64748b">Room(s)</td><td style="padding:6px 0;font-weight:600;text-align:right">${escapeHtml(input.roomSummary)}</td></tr>`
    : '';

  const guestIdClean = (input.guestId || '').trim();
  const portalUrl = (input.guestPortalUrl || '/guest').trim();
  const hasGuestLogin = !isWaitlisted && Boolean(guestIdClean) && guestIdClean !== 'GUEST-TEMP';
  const guestLoginBlock = hasGuestLogin
    ? `
      <div style="margin:16px 0;padding:14px 16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;font-size:13px">
        <div style="font-weight:600;color:#0f172a;margin-bottom:8px">Guest Portal Login</div>
        <div style="color:#475569;margin-bottom:6px">
          Access your reservation, digital check-in, and stay services at
          ${portalUrl.startsWith('http') ? `<a href="${escapeHtml(portalUrl)}" style="color:#2563eb;text-decoration:none;font-weight:600">${escapeHtml(portalUrl)}</a>` : `<code style="font-family:monospace;color:#0f172a">${escapeHtml(portalUrl)}</code>`}.
        </div>
        <table style="width:100%;border-collapse:collapse;font-size:13px">
          <tr><td style="padding:3px 0;color:#64748b">Full Name</td><td style="padding:3px 0;font-weight:600;text-align:right">${guest}</td></tr>
          <tr><td style="padding:3px 0;color:#64748b">Temporary Password</td><td style="padding:3px 0;font-weight:600;text-align:right;font-family:monospace">${escapeHtml(guestIdClean)}</td></tr>
        </table>
        <div style="margin-top:6px;color:#64748b;font-size:12px">You will be prompted to set a new password on your first sign-in.</div>
      </div>`
    : '';

  let subject = defaultSubject;
  let html = `
    <div style="font-family:system-ui,-apple-system,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#0f172a;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px">
      <h2 style="margin:0 0 8px;font-size:20px">${hotel}</h2>
      <p style="margin:0 0 16px;color:#475569;font-size:14px">
        ${introText}
      </p>
      <p style="margin:0 0 16px;font-size:14px">Dear <strong>${guest}</strong>,</p>
      <table style="width:100%;border-collapse:collapse;font-size:14px;border-top:1px solid #e2e8f0;border-bottom:1px solid #e2e8f0;margin-bottom:16px">
        <tr><td style="padding:6px 0;color:#64748b">${refLabel}</td><td style="padding:6px 0;font-weight:600;text-align:right;font-family:monospace">${refs}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b">Status</td><td style="padding:6px 0;font-weight:600;text-align:right">${escapeHtml(input.status)}</td></tr>
        ${isPaid ? '<tr><td style="padding:6px 0;color:#64748b">Payment</td><td style="padding:6px 0;font-weight:600;color:#059669;text-align:right">Paid</td></tr>' : ''}
        <tr><td style="padding:6px 0;color:#64748b">Check-in</td><td style="padding:6px 0;font-weight:600;text-align:right">${escapeHtml(input.checkIn)}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b">Check-out</td><td style="padding:6px 0;font-weight:600;text-align:right">${escapeHtml(input.checkOut)}</td></tr>
        ${roomLine}
        ${totalLine}
      </table>
      ${guestLoginBlock}
      <p style="margin:0;color:#64748b;font-size:12px">
        If you need to modify your stay or have any questions, please reply to this email or contact ${hotel}.
      </p>
    </div>
  `;

  try {
    const customTemplate = isWaitlisted
      ? await getNotificationTemplate('reservation_waitlisted', 'email')
      : input.isPromoted
        ? (await getNotificationTemplate('reservation_waitlist_promoted', 'email')) ??
          (await getNotificationTemplate('reservation_confirmed', 'email'))
        : await getNotificationTemplate('reservation_confirmed', 'email');

    if (customTemplate?.body) {
      const vars = {
        hotelName: hotelNameRaw,
        guestName: input.guestName || 'Guest',
        reservationId: firstRef,
        reservationIds: input.reservationIds.join(', '),
        status: input.status,
        paymentStatus: input.paymentStatus || 'Unpaid',
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        roomSummary: input.roomSummary || '',
        totalAmount: typeof input.totalAmount === 'number' && Number.isFinite(input.totalAmount)
          ? input.totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
          : '',
        guestId: hasGuestLogin ? guestIdClean : '',
        guestPortalUrl: portalUrl,
      };
      if (customTemplate.subject) {
        subject = renderTemplate(customTemplate.subject, vars);
      }
      const renderedBody = renderTemplate(customTemplate.body, vars);
      const isHtml = /<[a-z][\s\S]*>/i.test(renderedBody);
      const includesGuestId = hasGuestLogin && customTemplate.body.includes('guestId');
      if (isHtml) {
        html = includesGuestId ? renderedBody : `${renderedBody}${guestLoginBlock}`;
      } else {
        const formattedText = escapeHtml(renderedBody).replace(/\r?\n/g, '<br/>');
        html = `
          <div style="font-family:system-ui,-apple-system,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#0f172a;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px">
            <h2 style="margin:0 0 12px;font-size:20px">${hotel}</h2>
            <div style="font-size:14px;line-height:1.6;color:#334155">${formattedText}</div>
            ${includesGuestId ? '' : guestLoginBlock}
          </div>
        `;
      }
    }
  } catch (tplErr) {
    console.warn('[BookingEmail] Failed to load notification template, using default:', tplErr);
  }

  try {
    const res = await dispatchEmail(subject, html, [recipient], input.tenantId);
    if (res.error) {
      console.warn(`[BookingEmail] Failed to send ${isWaitlisted ? 'waitlist' : 'confirmation'} email to ${recipient} (${res.provider}): ${res.error}`);
    }
  } catch (err) {
    console.warn('[BookingEmail] Unexpected error sending booking email:', err);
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

export interface SubscriptionRequestEmailInput {
  referenceId: string;
  companyName: string;
  contactName: string;
  subscriberEmail: string;
  phone?: string;
  subdomain?: string;
  plan: string;
  billingCycle: string;
  propertyCount?: string;
  notes?: string;
  adminRecipients: string[];
  adminPortalUrl: string;
  baseDomain: string;
}

export async function sendSubscriptionRequestEmails(
  input: SubscriptionRequestEmailInput,
): Promise<{ customerEmailSent: boolean; adminEmailSent: boolean; provider: string }> {
  const company = escapeHtml(input.companyName);
  const contact = escapeHtml(input.contactName);
  const subscriberEmail = input.subscriberEmail.trim();
  const safeSubdomain = input.subdomain ? `${escapeHtml(input.subdomain)}.${escapeHtml(input.baseDomain)}` : 'Not specified';
  const planLine = `${escapeHtml(input.plan)} (${escapeHtml(input.billingCycle)})`;

  let customerEmailSent = false;
  let adminEmailSent = false;
  let provider = 'log';

  if (subscriberEmail) {
    const customerHtml = `
      <div style="font-family:system-ui,-apple-system,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#0f172a;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px">
        <h2 style="margin:0 0 8px;font-size:20px">SELEDA ERP — Subscription Request Received</h2>
        <p style="margin:12px 0;font-size:14px">Dear <strong>${contact}</strong>,</p>
        <p style="margin:12px 0;font-size:14px;line-height:1.5;color:#334155">
          Thank you for requesting a SELEDA Hospitality Cloud workspace for <strong>${company}</strong>. Our onboarding team has received your request and will contact you shortly to provision your environment.
        </p>
        <table style="width:100%;border-collapse:collapse;font-size:14px;border-top:1px solid #e2e8f0;border-bottom:1px solid #e2e8f0;margin:16px 0">
          <tr><td style="padding:6px 0;color:#64748b">Reference ID</td><td style="padding:6px 0;font-weight:600;text-align:right;font-family:monospace">${escapeHtml(input.referenceId)}</td></tr>
          <tr><td style="padding:6px 0;color:#64748b">Selected Plan</td><td style="padding:6px 0;font-weight:600;text-align:right">${planLine}</td></tr>
          <tr><td style="padding:6px 0;color:#64748b">Preferred Workspace</td><td style="padding:6px 0;font-weight:600;text-align:right;font-family:monospace">${safeSubdomain}</td></tr>
          ${input.propertyCount ? `<tr><td style="padding:6px 0;color:#64748b">Properties</td><td style="padding:6px 0;font-weight:600;text-align:right">${escapeHtml(input.propertyCount)}</td></tr>` : ''}
        </table>
        <p style="margin:0;color:#64748b;font-size:12px">
          If you have any additional details to share, reply to this email and reference ${escapeHtml(input.referenceId)}.
        </p>
      </div>
    `;
    try {
      const res = await dispatchEmail(
        `SELEDA ERP Subscription Request Received — ${input.companyName}`,
        customerHtml,
        [subscriberEmail],
        null,
      );
      provider = res.provider || provider;
      customerEmailSent = res.delivered > 0 && !res.error;
      if (res.error) {
        console.warn(`[SubscriptionEmail] Customer confirmation failed (${res.provider}): ${res.error}`);
      }
    } catch (err) {
      console.warn('[SubscriptionEmail] Unexpected error sending customer confirmation:', err);
    }
  }

  const adminRecipients = Array.from(
    new Set(input.adminRecipients.map((e) => e.trim()).filter(Boolean)),
  );

  if (adminRecipients.length > 0) {
    const adminHtml = `
      <div style="font-family:system-ui,-apple-system,sans-serif;max-width:620px;margin:0 auto;padding:24px;color:#0f172a;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px">
        <h2 style="margin:0 0 8px;font-size:20px">New ERP Subscription Request</h2>
        <p style="margin:0 0 16px;color:#475569;font-size:14px">
          A new workspace subscription request was submitted on <strong>${escapeHtml(input.baseDomain)}</strong>.
        </p>
        <table style="width:100%;border-collapse:collapse;font-size:14px;border-top:1px solid #e2e8f0;border-bottom:1px solid #e2e8f0;margin-bottom:16px">
          <tr><td style="padding:6px 0;color:#64748b">Reference ID</td><td style="padding:6px 0;font-weight:600;text-align:right;font-family:monospace">${escapeHtml(input.referenceId)}</td></tr>
          <tr><td style="padding:6px 0;color:#64748b">Hotel / Company</td><td style="padding:6px 0;font-weight:600;text-align:right">${company}</td></tr>
          <tr><td style="padding:6px 0;color:#64748b">Contact Name</td><td style="padding:6px 0;font-weight:600;text-align:right">${contact}</td></tr>
          <tr><td style="padding:6px 0;color:#64748b">Email</td><td style="padding:6px 0;font-weight:600;text-align:right">${escapeHtml(subscriberEmail)}</td></tr>
          ${input.phone ? `<tr><td style="padding:6px 0;color:#64748b">Phone</td><td style="padding:6px 0;font-weight:600;text-align:right">${escapeHtml(input.phone)}</td></tr>` : ''}
          <tr><td style="padding:6px 0;color:#64748b">Plan &amp; Billing</td><td style="padding:6px 0;font-weight:600;text-align:right">${planLine}</td></tr>
          <tr><td style="padding:6px 0;color:#64748b">Preferred Subdomain</td><td style="padding:6px 0;font-weight:600;text-align:right;font-family:monospace">${safeSubdomain}</td></tr>
          ${input.propertyCount ? `<tr><td style="padding:6px 0;color:#64748b">Properties</td><td style="padding:6px 0;font-weight:600;text-align:right">${escapeHtml(input.propertyCount)}</td></tr>` : ''}
        </table>
        ${input.notes ? `<div style="padding:12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;font-size:13px;color:#334155;margin-bottom:16px"><strong>Notes:</strong><br/>${escapeHtml(input.notes)}</div>` : ''}
        <a href="${escapeHtml(input.adminPortalUrl)}" style="display:inline-block;padding:10px 16px;background:#4f46e5;color:#ffffff;text-decoration:none;border-radius:8px;font-size:13px;font-weight:600">
          Review &amp; Provision in Super Admin
        </a>
      </div>
    `;
    try {
      const res = await dispatchEmail(
        `[SELEDA Subscription Lead] ${input.companyName} (${input.plan})`,
        adminHtml,
        adminRecipients,
        null,
      );
      provider = res.provider || provider;
      adminEmailSent = res.delivered > 0 && !res.error;
      if (res.error) {
        console.warn(`[SubscriptionEmail] Admin notification failed (${res.provider}): ${res.error}`);
      }
    } catch (err) {
      console.warn('[SubscriptionEmail] Unexpected error sending admin notification:', err);
    }
  }

  return { customerEmailSent, adminEmailSent, provider };
}
