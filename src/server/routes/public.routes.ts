import { Router, type Response } from 'express';
import { createHash, createHmac, randomUUID } from 'crypto';
import { z } from 'zod';
import { hasSupabaseAdminConfig, supabaseAdmin } from '../supabaseAdmin';
import { getTypeAvailability, getRoomImageUrl, autoAssignRoomsForPublicBookings, writeAuditEvent, resolveTenantPortalFlags } from '../services/sharedServices';
import { computeFees, getSeasonMultiplier, getRatePlanModifier, getEffectiveNightlyRate, type FeeComponent, type SeasonRow, type RatePlanRow } from '../../utils/pricing';
import { getGlobalSettings } from '../services/settingsService';
import { normalizePublicImageUrl } from '../../utils/imageUrl';
import { mergeTenantErpSettings } from './settings.routes';
import { getRequestTenantId, getTenantPropertyIds, getTenantRoomTypeIds, scopeTenant, scopeProperty, tenantOwnsProperty } from '../services/tenantScope';
import { nextSpaId, timeToMin } from '../services/spaService';
import { rateLimit } from '../middleware/rateLimit';
import { getTaxRates, evaluateBusinessRules } from '../services/adminConfigService';
import { startWorkflows } from '../services/workflowEngine';
import { sendBookingConfirmationEmail, sendEmailResponse, sendSubscriptionRequestEmails } from '../services/bookingEmailService';
import { getEffectiveEmailConfig } from '../services/emailConfigService';
import { BASE_DOMAIN } from '../middleware/subdomain';
import { RESERVED_SUBDOMAINS, isValidTenantCode } from '../middleware/tenant';
import { sanitizeTabHeroes } from '../../config/publicTabHeroes';
import { mergeGuestPortalConfig } from '../../config/guestPortalConfig';
import { resolvePaymentSecret } from '../utils/paymentEncryption';

const router = Router();

// Unauthenticated write endpoints are spam vectors — cap per-IP submission
// rates. Inquiry-style writes get a looser bucket than actual bookings.
const publicInquiryLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 20 });
const publicBookingLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 10 });
// Payment initiation is lightweight (creates a hosted session upstream) — allow
// more retries than booking creation. Verification is polled ~every 4s by the
// checkout popup while a payment is in flight, so it needs a much larger budget.
const publicPaymentInitiateLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 60 });
const publicPaymentVerifyLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 240 });

// Read-only catalogue endpoints change rarely — let browsers/CDNs reuse them briefly.
// Availability (/rooms) and anything guest-specific are deliberately excluded.
const CACHEABLE_GET = new Set(['/settings', '/properties', '/restaurants', '/spa-treatments', '/experiences', '/transportation', '/special-offers', '/reviews', '/venues', '/gallery', '/packages', '/guest-services', '/rate-plans']);
router.use((req, res, next) => {
  if (req.method === 'GET' && CACHEABLE_GET.has(req.path)) res.set('Cache-Control', 'public, max-age=30, stale-while-revalidate=120');
  next();
});

// ── Live updates (SSE) ───────────────────────────────────────────────────
// While at least one visitor is connected, a single timer fingerprints the tables behind
// the public pages (row count + newest updated_at). When a fingerprint changes, every
// client gets a tiny `change` event naming the topic and refetches just that data.
const LIVE_TABLES: Record<string, string> = {
  offers: 'rms_promotions', reviews: 'public_testimonials', properties: 'properties', packages: 'packages',
  dining: 'outlets', venues: 'banquet_venues', spa: 'spa_treatments', services: 'guest_services', gallery: 'room_types',
};
const LIVE_INTERVAL_MS = 10_000;
const liveClients = new Set<Response>();
const liveFingerprints = new Map<string, string>();
let liveTimer: ReturnType<typeof setInterval> | null = null;

const topicFingerprint = async (topic: string): Promise<string> => {
  if (topic === 'settings') {
    const data = await getGlobalSettings();
    return createHash('md5').update(JSON.stringify(data ?? {})).digest('hex');
  }
  const table = LIVE_TABLES[topic];
  const withStamp = await supabaseAdmin!.from(table).select('updated_at', { count: 'exact' }).order('updated_at', { ascending: false, nullsFirst: false }).limit(1);
  if (!withStamp.error) return `${withStamp.count}:${withStamp.data?.[0]?.updated_at ?? ''}`;
  const countOnly = await supabaseAdmin!.from(table).select('*', { count: 'exact', head: true });
  return `${countOnly.count ?? 'x'}`;
};

const liveTick = async () => {
  if (!supabaseAdmin) return;
  const changed: string[] = [];
  await Promise.all([...Object.keys(LIVE_TABLES), 'settings'].map(async topic => {
    try {
      const fp = await topicFingerprint(topic);
      const prev = liveFingerprints.get(topic);
      liveFingerprints.set(topic, fp);
      if (prev !== undefined && prev !== fp) changed.push(topic);
    } catch { /* table may not exist on older schemas — skip */ }
  }));
  for (const res of liveClients) {
    for (const topic of changed) res.write(`event: change\ndata: ${JSON.stringify({ topic })}\n\n`);
    res.write(': ping\n\n');
  }
};

router.get('/live', (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).end();
  if (liveClients.size >= 500) return res.status(503).end();
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders?.();
  res.write('retry: 5000\n\n');
  liveClients.add(res);
  if (!liveTimer) {
    liveFingerprints.clear();
    void liveTick();
    liveTimer = setInterval(() => void liveTick(), LIVE_INTERVAL_MS);
  }
  req.on('close', () => {
    liveClients.delete(res);
    if (!liveClients.size && liveTimer) { clearInterval(liveTimer); liveTimer = null; }
  });
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v);

// ── RMS daily rate overrides ─────────────────────────────────────────────
// rms_daily_rate_overrides (migration 571) carries date-scoped selling rates
// written by RMS "apply". A property-specific row wins over the global
// (property_id NULL) row for the same room type + date.
type RateOverrideRow = { room_type_id: string; rate_date: string; rate: number; property_id: string | null };
type OverrideMap = Map<string, Map<string, { rate: number; specific: boolean }>>;
const buildRateOverrideMap = (rows: RateOverrideRow[] | null | undefined): OverrideMap => {
  const m: OverrideMap = new Map();
  for (const r of rows || []) {
    const byDate = m.get(r.room_type_id) || new Map<string, { rate: number; specific: boolean }>();
    const specific = !!r.property_id;
    const existing = byDate.get(r.rate_date);
    if (!existing || (specific && !existing.specific)) {
      byDate.set(r.rate_date, { rate: Number(r.rate), specific });
    }
    m.set(r.room_type_id, byDate);
  }
  return m;
};
// Average nightly base across the stay — override wins, else base_price.
const avgNightlyBase = (roomTypeId: string, basePrice: number, checkIn: string, checkOut: string, overrides: OverrideMap): number => {
  const byDate = overrides.get(roomTypeId);
  if (!byDate || !byDate.size) return basePrice;
  let sum = 0, n = 0;
  for (let d = new Date(checkIn); d < new Date(checkOut); d.setDate(d.getDate() + 1)) {
    sum += byDate.get(d.toISOString().slice(0, 10))?.rate ?? basePrice;
    n++;
  }
  return n ? sum / n : basePrice;
};

// Website inquiries land in the Sales CRM pipeline (sales_leads, source 'Website')
// so the sales team sees them — the legacy inquiry tables never existed.
const createWebsiteLead = async (l: { leadName: string; company?: string; contactPerson?: string; contactEmail?: string; contactPhone?: string; expectedCloseDate?: string; notes?: string; priority?: string; tenantId?: string | null; skipDefaultEmail?: boolean }): Promise<{ ok: true; id: string } | { ok: false }> => {
  const id = randomUUID();
  const { error } = await supabaseAdmin!.from('sales_leads').insert({
    id,
    tenant_id: l.tenantId || null,
    lead_number: `LEAD-${Date.now().toString().slice(-6)}`,
    lead_name: l.leadName,
    company: l.company || null,
    contact_person: l.contactPerson || null,
    contact_email: l.contactEmail || null,
    contact_phone: l.contactPhone || null,
    source: 'Website',
    stage: 'Prospect',
    priority: l.priority || 'Medium',
    expected_close_date: l.expectedCloseDate && /^\d{4}-\d{2}-\d{2}$/.test(l.expectedCloseDate) ? l.expectedCloseDate : null,
    notes: l.notes || null,
  });
  if (error) { console.error('Website lead insert failed:', error.message); return { ok: false }; }
  if (l.contactEmail && !l.skipDefaultEmail) {
    void sendEmailResponse({
      to: l.contactEmail,
      recipientName: l.contactPerson || l.leadName,
      subject: `We received your inquiry — ${l.leadName}`,
      heading: 'Inquiry Received',
      message: 'Thank you for reaching out. Our team has received your inquiry and will respond shortly.',
      referenceId: id,
      tenantId: l.tenantId || null,
    });
  }
  return { ok: true, id };
};

// Tenant context for the browser. On a custom (masked) domain the SPA can't
// derive the tenant from the hostname, so it asks the server, which resolved
// it from the Host header in resolveTenant.
router.get('/tenant-context', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({
    tenantCode: req.tenant?.code ? String(req.tenant.code).toLowerCase() : null,
    tenantName: req.tenant?.name || null,
    customDomain: (req as any).customDomain || null,
  });
});

// Public settings (no auth)
router.get('/settings', async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const rawData = await getGlobalSettings();
  if (!rawData) return res.json({ settings: {} });

  // Tenant subdomains (<tenant>.seledabet.com): req.tenant is resolved by the
  // resolveTenant middleware — overlay that tenant's erpSettings (hero image,
  // branding, tagline, etc.) and portal/module flags onto global_settings.
  const data = mergeTenantErpSettings(rawData, req.tenant?.settings);
  const flags = resolveTenantPortalFlags(rawData, req.tenant?.settings);
  const moduleToggles = flags.effectiveModuleToggles;

  const feeComponents = data.fee_components || [];
  const vatFee = feeComponents.find((f: any) => f.name.toLowerCase().includes('vat') && f.isEnabled);
  const scFee = feeComponents.find((f: any) => f.name.toLowerCase().includes('service charge') && f.isEnabled);

  return res.json({
    settings: {
      customHotelName: data.custom_hotel_name || '',
      customHotelAddress: data.custom_hotel_address || '',
      publicTagline: data.public_tagline || '',
      heroImageUrl: data.hero_image_url && !data.hero_image_url.startsWith('/src')
        ? data.hero_image_url
        : 'https://images.unsplash.com/photo-1540555700478-4be289fbecef?auto=format&fit=crop&q=80&w=1920',
      hotelLogo: req.tenant?.settings?.erpSettings?.hotel_logo || req.tenant?.settings?.logoUrl || data.hotel_logo || '',
      publicFavicon: req.tenant?.settings?.erpSettings?.public_favicon || '',
      erpLogo: data.erp_logo || data.hotel_logo || '',
      erpName: data.erp_name || 'SELEDA',
      erpFavicon: data.erp_favicon || '',
      contactPhone: data.contact_phone || '',
      contactEmail: data.contact_email || '',
      taxPercent: vatFee ? vatFee.value : (data.tax_percent || 0),
      serviceChargePercent: scFee ? scFee.value : (data.service_charge_percent || 0),
      exchangeRate: data.exchange_rate || 1,
      publicBookingEnabled: flags.publicBookingEnabled,
      guestPortalEnabled: flags.guestPortalEnabled,
      moduleToggles,
      tenant: req.tenant ? { id: req.tenant.id, name: req.tenant.name, code: req.tenant.code, logoUrl: req.tenant.settings?.logoUrl || null } : null,
      maintenanceMode: data.maintenance_mode ?? false,
      maintenanceMessage: data.maintenance_message || '',
      bookingTerms: data.booking_terms || '',
      hotelTin: data.hotel_tin || '',
      hotelVatNo: data.hotel_vat_no || '',
      invoiceBankDetails: data.invoice_bank_details || '',
      checkInTime: data.check_in_time || '01:00 PM',
      checkOutTime: data.check_out_time || '10:00 AM',
      starRating: '5',
      feeComponents: feeComponents.map((f: any) => ({
        id: f.id,
        name: f.name,
        feeType: f.feeType,
        value: f.value,
        isEnabled: f.isEnabled
      })),
      policySections: data.policy_sections || [],
      cancellationGraceHours: data.cancellation_grace_hours || 24,
      cancellationPenaltyPercent: data.cancellation_penalty_percent || 50,
      bookingHeroTitle: data.booking_hero_title || 'Find your perfect stay',
      bookingHeroDescription: data.booking_hero_description || 'Book directly with us for the best available rates, personalized service, and instant confirmation.',
      bookingStep1Label: data.booking_step1_label || 'Select Room',
      bookingStep2Label: data.booking_step2_label || 'Add-ons',
      bookingStep3Label: data.booking_step3_label || 'Details',
      bookingRoomsSectionTitle: data.booking_rooms_section_title || 'Select your room',
      bookingPackagesSectionTitle: data.booking_packages_section_title || 'Packages',
      bookingGuestServicesSectionTitle: data.booking_guest_services_section_title || 'Guest Services',
      bookingYourRoomsTitle: data.booking_your_rooms_title || 'Your Rooms',
      bookingGuestDetailsTitle: data.booking_guest_details_title || 'Guest Details',
      bookingSummaryTitle: data.booking_summary_title || 'Booking Summary',
      bookingHeaderSubtitle: data.booking_header_subtitle || 'Direct Reservations',
      bookingNoRoomsMessage: data.booking_no_rooms_message || 'No rooms available for the selected dates.',
      bookingNoRoomsSubtext: data.booking_no_rooms_subtext || 'Try adjusting your dates or contact the hotel.',
      bookingTermsAgreement: data.booking_terms_agreement || 'I agree to the hotel terms and conditions and cancellation policy.',
      bookingReadTermsText: data.booking_read_terms_text || 'Read terms',
      bookingConfirmButtonText: data.booking_confirm_button_text || 'Confirm booking',
      bookingSecureBookingText: data.booking_secure_booking_text || 'Secure booking · No card required',
      landingConfig: data.landing_config || {},
      tabHeroes: sanitizeTabHeroes(data.tab_heroes),
      guestPortalConfig: mergeGuestPortalConfig(data.guest_portal_config),
    }
  });
});

// Public room availability (no auth)
const roomsQuerySchema = z.object({
  checkIn: z.string().min(1, 'checkIn is required'),
  checkOut: z.string().min(1, 'checkOut is required'),
}).refine((data) => {
  const start = new Date(data.checkIn);
  const end = new Date(data.checkOut);
  return !isNaN(start.getTime()) && !isNaN(end.getTime()) && end > start;
}, {
  message: "checkOut must be a valid date after checkIn",
  path: ["checkOut"],
});

router.get('/rooms', async (req, res) => {
  const validation = roomsQuerySchema.safeParse(req.query);
  if (!validation.success) {
    return res.status(400).json({ error: 'Validation failed', details: validation.error.flatten() });
  }

  const { checkIn, checkOut } = validation.data;

  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }

  // Tenant scoping: on <tenant>.seledabet.com every catalogue query is
  // constrained to that tenant's properties / tenant_id.
  const tid = getRequestTenantId(req);
  const propIds = await getTenantPropertyIds(req);
  const roomTypeIds = await getTenantRoomTypeIds(req);

  // Allotments key by room_type_id (no property/tenant column) — scope via the
  // tenant's room types; empty list must match nothing, not everything.
  const allotmentsQ = supabaseAdmin.from('allotments')
    .select('room_type_id, stay_date, blocked_qty, picked_up_qty, is_released')
    .gte('stay_date', checkIn).lt('stay_date', checkOut).eq('is_released', false);
  if (roomTypeIds !== null) {
    allotmentsQ.in('room_type_id', roomTypeIds.length ? roomTypeIds : ['00000000-0000-0000-0000-000000000000']);
  }

  const roomsQ = roomTypeIds !== null
    ? supabaseAdmin.from('rooms').select('*').in('room_type_id', roomTypeIds.length ? roomTypeIds : ['00000000-0000-0000-0000-000000000000'])
    : supabaseAdmin.from('rooms').select('*');
  const reservationsQ = roomTypeIds !== null
    ? supabaseAdmin.from('reservations').select('*').in('room_type_id', roomTypeIds.length ? roomTypeIds : ['00000000-0000-0000-0000-000000000000']).lt('check_in_date', checkOut).gt('check_out_date', checkIn)
    : supabaseAdmin.from('reservations').select('*').lt('check_in_date', checkOut).gt('check_out_date', checkIn);

  const [{ data: roomTypes, error: rtError }, { data: rooms, error: roomsError }, { data: reservations, error: resError }, { data: seasons }, allotmentsResult, overridesResult] = await Promise.all([
    scopeProperty(supabaseAdmin.from('room_types').select('*').eq('is_active', true), propIds),
    roomsQ,
    reservationsQ,
    scopeTenant(supabaseAdmin.from('seasons').select('*') as any, tid), // 'as any' — PostgrestFilterBuilder generic trips TS instantiation-depth limit inside Promise.all
    allotmentsQ,
    // RMS daily rate overrides — tolerate error on older schemas. NULL
    // property_id rows are global defaults and stay visible to all tenants.
    scopeProperty(supabaseAdmin.from('rms_daily_rate_overrides').select('room_type_id, rate_date, rate, property_id').gte('rate_date', checkIn).lt('rate_date', checkOut), propIds, { allowNull: true })
  ]);
  if (rtError) return res.status(500).json({ error: rtError.message });
  if (roomsError) return res.status(500).json({ error: roomsError.message });
  if (resError) return res.status(500).json({ error: resError.message });

  const roomTypesList = roomTypes || [];
  const roomsList = rooms || [];
  const reservationsList = reservations || [];
  const season = getSeasonMultiplier(checkIn, (seasons || []) as SeasonRow[]);
  const rateOverrides = buildRateOverrideMap(overridesResult?.data as RateOverrideRow[] | undefined);

  // Compute peak daily allotment block per room type across the stay range
  // (sum across operators on the same stay_date, then max across dates).
  const allotmentByTypeDate = new Map<string, Map<string, number>>();
  for (const a of (allotmentsResult?.data || [])) {
    const blocked = Math.max(0, (a.blocked_qty || 0) - (a.picked_up_qty || 0));
    if (blocked <= 0) continue;
    let byDate = allotmentByTypeDate.get(a.room_type_id);
    if (!byDate) {
      byDate = new Map<string, number>();
      allotmentByTypeDate.set(a.room_type_id, byDate);
    }
    byDate.set(a.stay_date, (byDate.get(a.stay_date) || 0) + blocked);
  }
  const allotmentBlockByType = new Map<string, number>();
  for (const [rtId, byDate] of allotmentByTypeDate.entries()) {
    let peak = 0;
    for (const dayBlocked of byDate.values()) {
      if (dayBlocked > peak) peak = dayBlocked;
    }
    allotmentBlockByType.set(rtId, peak);
  }

  const result = roomTypesList.map((rt: any) => {
    const availability = getTypeAvailability(rt.id, checkIn, checkOut, roomsList, reservationsList);
    const allotmentBlock = allotmentBlockByType.get(rt.id) || 0;
    const displayAvailable = Math.max(0, availability.available - allotmentBlock);
    return {
      type: rt.id,
      propertyId: rt.property_id || null,
      title: rt.name,
      description: rt.description || `${rt.name} room`,
      rate: avgNightlyBase(rt.id, Number(rt.base_price) || 0, checkIn, checkOut, rateOverrides),
      baseRate: rt.base_price,
      capacity: rt.max_occupancy,
      available: displayAvailable,
      features: rt.amenities || [],
      imageUrl: normalizePublicImageUrl(rt.image_url_1) || getRoomImageUrl(rt.name),
      imageUrl2: normalizePublicImageUrl(rt.image_url_2) || null,
      imageUrl3: normalizePublicImageUrl(rt.image_url_3) || null,
      roomSizeSqm: rt.room_size_sqm,
      bedConfiguration: rt.bed_configuration,
      displayOrder: rt.display_order || 0,
      totalRooms: availability.capacity,
      isActive: rt.is_active !== false,
    };
  }).filter((rt: any) => rt.available > 0).sort((a: any, b: any) => a.displayOrder - b.displayOrder);

  return res.json({ rooms: result, season });
});

// Live room availability check (called when selecting rooms in Step 1)
router.post('/rooms/check-availability', async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const { checkIn, checkOut, items } = req.body || {};
  if (!checkIn || !checkOut || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'checkIn, checkOut, and items are required' });
  }

  const propIds = await getTenantPropertyIds(req);
  const roomTypeIds = await getTenantRoomTypeIds(req);
  const requestedIds = items.map((i: any) => i.roomType).filter((id: unknown): id is string => typeof id === 'string');
  const scopedIds = roomTypeIds !== null
    ? requestedIds.filter((id: string) => roomTypeIds.includes(id))
    : requestedIds;

  if (scopedIds.length === 0) {
    return res.status(404).json({ available: false, error: 'Selected room type is not available.' });
  }

  const [{ data: roomTypes }, { data: rooms }, { data: reservations }, { data: allotments }] = await Promise.all([
    scopeProperty(supabaseAdmin.from('room_types').select('id, name, is_active').in('id', scopedIds), propIds),
    supabaseAdmin.from('rooms').select('*').in('room_type_id', scopedIds),
    supabaseAdmin.from('reservations').select('*').in('room_type_id', scopedIds).lt('check_in_date', checkOut).gt('check_out_date', checkIn),
    supabaseAdmin.from('allotments').select('room_type_id, stay_date, blocked_qty, picked_up_qty, is_released').in('room_type_id', scopedIds).gte('stay_date', checkIn).lt('stay_date', checkOut).eq('is_released', false),
  ]);

  const rtList = roomTypes || [];
  const roomsList = rooms || [];
  const reservationsList = reservations || [];

  const allotmentByTypeDate = new Map<string, Map<string, number>>();
  for (const a of (allotments || [])) {
    const blocked = Math.max(0, (a.blocked_qty || 0) - (a.picked_up_qty || 0));
    if (blocked <= 0) continue;
    let byDate = allotmentByTypeDate.get(a.room_type_id);
    if (!byDate) {
      byDate = new Map<string, number>();
      allotmentByTypeDate.set(a.room_type_id, byDate);
    }
    byDate.set(a.stay_date, (byDate.get(a.stay_date) || 0) + blocked);
  }

  const availabilityByType: Record<string, number> = {};
  for (const item of items) {
    const rt = rtList.find((r: any) => r.id === item.roomType);
    const qty = Math.max(1, Number(item.quantity) || 1);
    if (!rt || rt.is_active === false) {
      return res.status(409).json({ available: false, error: `0 room(s) available, requested ${qty}`, availabilityByType });
    }
    const avail = getTypeAvailability(rt.id, checkIn, checkOut, roomsList, reservationsList, undefined, qty);
    let peakAllotment = 0;
    const byDate = allotmentByTypeDate.get(rt.id);
    if (byDate) {
      for (const v of byDate.values()) if (v > peakAllotment) peakAllotment = v;
    }
    const effectiveAvailable = Math.max(0, avail.available - peakAllotment);
    availabilityByType[rt.id] = effectiveAvailable;
    if (effectiveAvailable < qty) {
      return res.status(409).json({
        available: false,
        roomType: rt.id,
        roomTitle: rt.name,
        availableCount: effectiveAvailable,
        error: `${effectiveAvailable} room(s) available for ${rt.name}, requested ${qty}`,
        availabilityByType,
      });
    }
  }

  return res.json({ available: true, availabilityByType });
});

// Public rate plans (no auth)
router.get('/rate-plans', async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const { data, error } = await scopeTenant(supabaseAdmin.from('rate_plans').select('*').eq('active', true), getRequestTenantId(req));
  if (error) return res.status(500).json({ error: error.message });
  const seen = new Set<string>();
  const ratePlans = (data || [])
    .filter((rp: any) => {
      const key = (rp.name || '').toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((rp: any) => ({
      id: rp.id,
      name: rp.name,
      description: rp.description || '',
      baseModifier: Number(rp.base_modifier) || 1,
      minStay: rp.min_stay || 1,
      maxStay: rp.max_stay || null,
      cancellationPolicy: rp.cancellation_policy || '',
    }))
    .sort((a: any, b: any) => a.baseModifier - b.baseModifier);
  return res.json({ ratePlans });
});

// Public packages (no auth)
router.get('/packages', async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const { data, error } = await scopeTenant(supabaseAdmin.from('packages').select('*'), getRequestTenantId(req));
  if (error) return res.status(500).json({ error: error.message });
  return res.json({
    packages: (data || []).map((p: any) => ({
      id: p.id,
      name: p.name,
      description: p.description || '',
      price: Number(p.price),
      chargeFrequency: p.charge_frequency || 'once',
    }))
  });
});

// Public guest services (no auth)
router.get('/guest-services', async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const { data, error } = await scopeTenant(supabaseAdmin.from('guest_services').select('*').eq('available', true), getRequestTenantId(req));
  if (error) return res.status(500).json({ error: error.message });
  return res.json({
    guestServices: (data || []).map((gs: any) => ({
      id: gs.id,
      name: gs.name,
      description: gs.description || '',
      category: gs.category || 'dining',
      price: Number(gs.price),
      available: gs.available,
    }))
  });
});

// =====================
// Guest In-Stay Requests
// =====================

// These endpoints are unauthenticated, so the booking link is the credential:
// callers must supply the reservationId AND the guestId of the reservation's
// owner (same bearer model as canActForGuest). Anything less is rejected.
const GUEST_LINK_STATUSES = new Set([
  'Reserved', 'Confirmed', 'Pending', 'Guaranteed',
  'CheckedIn', 'Checked In', 'InHouse', 'In House',
]);

async function verifyGuestLink(res: any, req: any, reservationId: unknown, guestId: unknown) {
  if (typeof reservationId !== 'string' || typeof guestId !== 'string' || !reservationId || !guestId) {
    res.status(401).json({ error: 'reservationId and guestId are required' });
    return null;
  }
  const { data, error } = await supabaseAdmin!
    .from('reservations')
    .select('id, guest_id, guest_name, room_number, property_id, status, tenant_id')
    .eq('id', reservationId)
    .maybeSingle();
  if (error) { res.status(500).json({ error: error.message }); return null; }
  if (!data || data.guest_id !== guestId || !GUEST_LINK_STATUSES.has(String(data.status))) {
    res.status(403).json({ error: 'Invalid guest credentials' });
    return null;
  }
  // Tenant subdomain: the reservation must belong to this tenant.
  const tid = getRequestTenantId(req);
  if (tid) {
    const propIds = await getTenantPropertyIds(req);
    const owned = data.tenant_id === tid || (propIds !== null && data.property_id && propIds.includes(data.property_id));
    if (!owned) { res.status(403).json({ error: 'Invalid guest credentials' }); return null; }
  }
  return data;
}

// Submit a guest request (booking-link credential)
router.post('/guest-requests', publicInquiryLimiter, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const { reservationId, guestId, requestType, description, priority } = req.body;
  if (!reservationId || !requestType) {
    return res.status(400).json({ error: 'reservationId and requestType are required' });
  }
  const resv = await verifyGuestLink(res, req, reservationId, guestId);
  if (!resv) return;

  const deptMap: Record<string, string> = {
    Housekeeping: 'Housekeeping',
    Maintenance: 'Engineering',
    'Room Service': 'F&B',
    Concierge: 'Front Office',
  };
  const assignedDept = deptMap[requestType] || 'Front Office';
  const reqNum = `GR-${Date.now().toString().slice(-6)}`;

  // Room/guest identity resolved server-side — never trusted from the client.
  const { data, error } = await supabaseAdmin.from('guest_requests').insert({
    request_number: reqNum,
    tenant_id: resv.tenant_id || getRequestTenantId(req) || null,
    property_id: resv.property_id || null,
    reservation_id: reservationId,
    room_number: resv.room_number || null,
    guest_name: resv.guest_name || null,
    request_type: requestType,
    description: description || null,
    priority: priority || 'Normal',
    status: 'Open',
    assigned_department: assignedDept,
  }).select().single();

  if (error) return res.status(500).json({ error: error.message });
  return res.json({ success: true, request: data });
});

// List guest requests by reservation (booking-link credential)
router.get('/guest-requests/:reservationId', async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const resv = await verifyGuestLink(res, req, req.params.reservationId, req.query.guestId);
  if (!resv) return;
  const { data, error } = await supabaseAdmin.from('guest_requests')
    .select('*').eq('reservation_id', req.params.reservationId).order('created_at', { ascending: false });
  if (error) return res.status(500).json({ error: error.message });
  return res.json({ requests: data || [] });
});

// Guest folio view (read-only, booking-link credential)
router.get('/guest-folio/:reservationId', async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const resv = await verifyGuestLink(res, req, req.params.reservationId, req.query.guestId);
  if (!resv) return;
  const { data: folios, error: folioError } = await supabaseAdmin.from('folios')
    .select('*').eq('reservation_id', req.params.reservationId).order('opened_at', { ascending: false });
  if (folioError) return res.status(500).json({ error: folioError.message });

  if (!folios || folios.length === 0) {
    return res.json({ folios: [] });
  }

  const folioIds = folios.map(f => f.id);
  const { data: lines, error: lineError } = await supabaseAdmin.from('folio_lines')
    .select('*').in('folio_id', folioIds).eq('is_voided', false).order('line_number', { ascending: true });
  if (lineError) return res.status(500).json({ error: lineError.message });

  const foliosWithLines = folios.map(f => ({
    ...f,
    lines: (lines || []).filter(l => l.folio_id === f.id),
  }));

  return res.json({ folios: foliosWithLines });
});

// =====================
// Public Portal Endpoints
// =====================

// Public properties (no auth)
router.get('/properties', async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const tid = getRequestTenantId(req);
  const propIds = await getTenantPropertyIds(req);
  const [{ data, error }, { data: roomTypes }, { data: rooms }, { data: testimonials }] = await Promise.all([
    scopeTenant(supabaseAdmin.from('properties').select('*').eq('is_active', true).order('created_at'), tid),
    scopeProperty(supabaseAdmin.from('room_types').select('property_id, base_price').eq('is_active', true), propIds),
    scopeTenant(supabaseAdmin.from('rooms').select('property_id'), tid),
    scopeProperty(supabaseAdmin.from('public_testimonials').select('property_id, rating').eq('status', 'approved'), propIds),
  ]);
  if (error) return res.status(500).json({ error: error.message });
  const addr = (a: any) => (a && typeof a === 'object' ? [a.street || a.line1, a.city, a.country].filter(Boolean).join(', ') : typeof a === 'string' ? a : '');
  return res.json({
    properties: (data || []).map((prop: any) => {
      const meta = prop.metadata || {};
      const prices = (roomTypes || []).filter((r: any) => !r.property_id || r.property_id === prop.id).map((r: any) => Number(r.base_price)).filter((n: number) => n > 0);
      const ratings = (testimonials || []).filter((t: any) => !t.property_id || t.property_id === 'single-property' || t.property_id === prop.id).map((t: any) => Number(t.rating)).filter((n: number) => n > 0);
      return {
        id: prop.id,
        name: prop.property_name,
        type: prop.property_type || 'hotel',
        location: addr(prop.address),
        country: prop.address?.country || 'Ethiopia',
        description: meta.description || '',
        imageUrl: meta.imageUrl || meta.image_url || '',
        amenities: Array.isArray(meta.amenities) ? meta.amenities : [],
        facilities: Array.isArray(meta.facilities) ? meta.facilities : [],
        contact: { phone: prop.contact_phone || '', email: prop.contact_email || '', website: meta.website || '' },
        roomCount: (rooms || []).filter((r: any) => r.property_id === prop.id).length,
        startingPrice: prices.length ? Math.min(...prices) : 0,
        starRating: prop.star_rating || null,
        rating: ratings.length ? Math.round((ratings.reduce((a: number, b: number) => a + b, 0) / ratings.length) * 10) / 10 : null,
        reviewCount: ratings.length
      };
    })
  });
});

// Public restaurants (no auth)
router.get('/restaurants', async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  // Dining outlets managed by F&B (restaurants and bars only — not minibar/room service/banquet).
  const { data, error } = await scopeTenant(
    supabaseAdmin.from('outlets').select('id, name, type, operating_hours, property_id')
      .eq('is_active', true).in('type', ['Restaurant', 'Bar']).order('name'),
    getRequestTenantId(req));
  if (error) return res.status(500).json({ error: error.message });
  const today = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][new Date().getDay()];
  const hoursText = (h: any): string => {
    if (!h) return '';
    if (typeof h === 'string') return h;
    const d = h[today] || h;
    return d?.open && d?.close ? `${d.open} - ${d.close}` : '';
  };
  return res.json({
    restaurants: (data || []).map((o: any) => ({
      id: o.id,
      name: o.name,
      cuisine: o.type === 'Bar' ? 'Bar & Lounge' : 'Restaurant',
      description: '',
      openingHours: hoursText(o.operating_hours),
      propertyId: o.property_id || null,
    }))
  });
});

// Public spa treatments (no auth). ?propertyId=<uuid> scopes to that
// property's catalog plus shared rows; otherwise only shared rows.
router.get('/spa-treatments', async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const propId = isUuid(req.query.propertyId) ? String(req.query.propertyId) : null;
  const propIds = await getTenantPropertyIds(req);

  // Tenant subdomain: a requested propertyId outside the tenant shows nothing.
  if (propIds !== null && propId && !propIds.includes(propId)) {
    return res.json({ treatments: [] });
  }

  let q = supabaseAdmin
    .from('spa_treatments')
    .select('id, name, category, description, duration_minutes, price, is_popular')
    .eq('is_active', true);
  if (propIds !== null) {
    // Shared rows (property_id NULL) plus this tenant's own properties.
    q = q.or(`property_id.is.null,property_id.in.(${propIds.length ? propIds.join(',') : '00000000-0000-0000-0000-000000000000'})`);
  } else {
    q = propId ? q.or(`property_id.is.null,property_id.eq.${propId}`) : q.is('property_id', null);
  }

  const { data, error } = await q.order('is_popular', { ascending: false }).order('name');
  if (error) return res.status(500).json({ error: error.message });

  // Shared seeds can repeat the same treatment under several properties —
  // the public page should show each treatment once.
  const seen = new Set<string>();
  const treatments = (data || []).filter((t: any) => {
    if (seen.has(t.name)) return false;
    seen.add(t.name);
    return true;
  }).map((treatment: any) => ({
    id: treatment.id,
    name: treatment.name,
    category: treatment.category || 'Wellness',
    duration: `${treatment.duration_minutes || 60} min`,
    price: Number(treatment.price) || 0,
    popular: !!treatment.is_popular,
    description: treatment.description || ''
  }));

  return res.json({ treatments });
});

// Public spa booking request (no auth). Creates a 'Requested' appointment;
// staff confirm/assign a therapist from the spa portal. Contact details are
// carried in notes since spa_appointments has no phone/email columns.
router.post('/spa-booking-requests', publicInquiryLimiter, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }

  const {
    guest_name, phone, email, treatment_id,
    preferred_date, preferred_time, notes, propertyId,
  } = req.body || {};

  if (!guest_name || !treatment_id || !preferred_date || !preferred_time) {
    return res.status(400).json({ error: 'guest_name, treatment_id, preferred_date and preferred_time are required' });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(preferred_date)) {
    return res.status(400).json({ error: 'preferred_date must be YYYY-MM-DD' });
  }
  if (preferred_date < new Date().toISOString().slice(0, 10)) {
    return res.status(400).json({ error: 'Cannot request a past date' });
  }
  if (timeToMin(preferred_time) === null) {
    return res.status(400).json({ error: 'preferred_time must be HH:MM' });
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Invalid email address' });
  }

  const propId = isUuid(propertyId) ? propertyId : null;

  // Tenant scoping: property must belong to this tenant; treatment must be
  // shared (null property) or owned by the tenant.
  if (!(await tenantOwnsProperty(req, propId))) {
    return res.status(403).json({ error: 'Unknown property' });
  }
  const propIds = await getTenantPropertyIds(req);

  const { data: treatment } = await supabaseAdmin
    .from('spa_treatments')
    .select('id, name, duration_minutes, price, is_active, property_id')
    .eq('id', treatment_id)
    .maybeSingle();
  if (!treatment || !treatment.is_active) {
    return res.status(400).json({ error: 'Unknown or unavailable treatment' });
  }
  if (propIds !== null && treatment.property_id && !propIds.includes(treatment.property_id)) {
    return res.status(400).json({ error: 'Unknown or unavailable treatment' });
  }

  const id = await nextSpaId('APT-');
  const contactNote = [
    phone ? `Phone: ${phone}` : null,
    email ? `Email: ${email}` : null,
    notes || null,
  ].filter(Boolean).join(' | ') || null;

  const { data, error } = await supabaseAdmin
    .from('spa_appointments')
    .insert({
      id,
      guest_id: null,
      guest_name: String(guest_name).slice(0, 200),
      treatment_id: treatment.id,
      treatment: treatment.name,
      appointment_date: preferred_date,
      start_time: preferred_time,
      duration_minutes: Number(treatment.duration_minutes) || 60,
      status: 'Requested',
      source: 'Public Booking Request',
      amount: treatment.price,
      notes: contactNote,
      property_id: propId,
      tenant_id: getRequestTenantId(req),
    })
    .select('id, treatment, appointment_date, start_time, status, amount')
    .single();

  if (error) return res.status(500).json({ error: error.message });
  if (email) {
    void sendEmailResponse({
      to: email,
      recipientName: String(guest_name),
      hotelName: req.tenant?.name || undefined,
      subject: `Spa Appointment Request Received — ${treatment.name}`,
      heading: 'Spa Request Received',
      message: `We have received your spa appointment request for ${treatment.name} on ${preferred_date} at ${preferred_time}. Our spa desk will confirm availability shortly.`,
      referenceId: data.id,
      tenantId: getRequestTenantId(req),
    });
  }
  return res.status(201).json({ booking: data });
});

// Public experiences (no auth)
router.get('/experiences', async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  // No dedicated experiences catalog exists yet — surface bookable guest services
  // in the experience-style categories so the page reflects real, priced offerings.
  const { data, error } = await scopeTenant(supabaseAdmin.from('guest_services').select('*'), getRequestTenantId(req));
  if (error) return res.status(500).json({ error: error.message });
  const EXP = /tour|safari|excursion|activity|trip|hike|cultural|coffee|guide|spa|yoga|cooking/i;
  return res.json({
    experiences: (data || [])
      .filter((g: any) => g.available !== false && EXP.test(`${g.name} ${g.category || ''}`))
      .map((g: any) => ({
        id: g.id,
        name: g.name,
        duration: '',
        price: Number(g.price) || 0,
        type: g.category || 'experience',
        description: g.description || ''
      }))
  });
});

// Public transportation services (no auth). Backed by the property's
// transport_config_items transport_type catalog — ?propertyId=<uuid> scopes
// it, otherwise the first property's catalog is shown.
router.get('/transportation', async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }

  let propId = isUuid(req.query.propertyId) ? String(req.query.propertyId) : null;
  const propIds = await getTenantPropertyIds(req);
  // Tenant subdomain: requested property must belong to the tenant; the
  // fallback "first property" must be one of the tenant's own.
  if (propIds !== null && propId && !propIds.includes(propId)) {
    return res.json({ services: [] });
  }
  if (!propId) {
    let q = supabaseAdmin.from('properties').select('id').order('created_at').limit(1);
    if (propIds !== null) q = propIds.length ? q.in('id', propIds) : q.in('id', ['00000000-0000-0000-0000-000000000000']);
    const { data: firstProp } = await q.maybeSingle();
    propId = firstProp?.id || null;
  }
  if (!propId) return res.json({ services: [] });

  const { data, error } = await supabaseAdmin
    .from('transport_config_items')
    .select('id, name, base_rate, sort_order')
    .eq('property_id', propId)
    .eq('item_group', 'transport_type')
    .eq('active', true)
    .order('sort_order', { ascending: true });
  if (error) return res.status(500).json({ error: error.message });

  const CAPACITY_BY_TYPE: Record<string, string> = {
    'Airport Pickup': '4 passengers', 'Airport Drop-off': '4 passengers',
    'City Transfer': '4 passengers', 'Hotel Shuttle': '12 passengers',
    'Sightseeing Tour': '10 passengers', 'VIP Transport': '3 passengers',
    'Staff Shuttle': '12 passengers', 'Courier Service': '—',
  };
  return res.json({
    propertyId: propId,
    services: (data || []).map((s: any) => ({
      id: s.id,
      name: s.name,
      price: Number(s.base_rate) || 0,
      capacity: CAPACITY_BY_TYPE[s.name] || '4 passengers',
      vehicle: s.name,
      description: ''
    }))
  });
});

// Public transport booking (no auth). Creates a transport_request with
// source='Website' so it lands in dispatch like any other request.
router.post('/transportation/book', publicInquiryLimiter, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const { serviceId, serviceName, guestName, phone, email, date, time,
    pickupLocation, dropoffLocation, passengers, notes, propertyId } = req.body || {};

  if (!guestName || !date || !time || !pickupLocation) {
    return res.status(400).json({ error: 'guestName, date, time and pickupLocation are required' });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || timeToMin(time) === null) {
    return res.status(400).json({ error: 'date must be YYYY-MM-DD and time HH:MM' });
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Invalid email address' });
  }

  // Resolve the service → transport request type + rate + property.
  // Tenant scoping: only services belonging to this tenant's properties.
  const propIds = await getTenantPropertyIds(req);
  let service: any = null;
  if (isUuid(serviceId)) {
    const { data } = await scopeProperty(supabaseAdmin
      .from('transport_config_items')
      .select('id, property_id, name, base_rate, active')
      .eq('id', serviceId).eq('item_group', 'transport_type'), propIds)
      .maybeSingle();
    if (data?.active) service = data;
  }
  if (!service && serviceName) {
    const { data } = await scopeProperty(supabaseAdmin
      .from('transport_config_items')
      .select('id, property_id, name, base_rate, active')
      .eq('name', serviceName).eq('item_group', 'transport_type').eq('active', true), propIds)
      .limit(1).maybeSingle();
    if (data) service = data;
  }
  if (!service) return res.status(400).json({ error: 'Unknown or unavailable transport service' });

  const propId = isUuid(propertyId) && propertyId === service.property_id
    ? propertyId
    : service.property_id;

  const scheduledTime = new Date(`${date}T${time}:00`).toISOString();
  const requestNumber = `TR-${date.replace(/-/g, '')}-${Math.floor(Math.random() * 10000).toString().padStart(4, '0')}`;
  const contactNote = [
    phone ? `Phone: ${phone}` : null,
    email ? `Email: ${email}` : null,
    notes || null,
  ].filter(Boolean).join(' | ') || null;

  const { data, error } = await supabaseAdmin.from('transport_requests').insert({
    tenant_id: getRequestTenantId(req),
    property_id: propId,
    request_number: requestNumber,
    guest_name: String(guestName).slice(0, 200),
    type: service.name,
    source: 'Website',
    pickup_location: String(pickupLocation).slice(0, 300),
    destination: String(dropoffLocation || pickupLocation).slice(0, 300),
    scheduled_time: scheduledTime,
    passenger_count: Math.max(1, Number(passengers) || 1),
    status: 'Requested',
    special_instructions: contactNote,
    amount: Number(service.base_rate) || 0,
  }).select('id, request_number, type, scheduled_time, status, amount').single();

  if (error) return res.status(500).json({ error: error.message });
  if (email) {
    void sendEmailResponse({
      to: email,
      recipientName: String(guestName),
      hotelName: req.tenant?.name || undefined,
      subject: `Transportation Request Received — ${service.name}`,
      heading: 'Transportation Request Received',
      message: `We have received your ${service.name} request for ${date} at ${time} from ${pickupLocation}.`,
      referenceId: data.request_number || data.id,
      tenantId: getRequestTenantId(req),
    });
  }
  return res.status(201).json({ booking: data });
});

// Public special offers (no auth)
router.get('/special-offers', async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  // Active RMS promotions inside their date window (managed in Revenue Management).
  const today = new Date().toISOString().slice(0, 10);
  const { data, error } = await scopeProperty(
    supabaseAdmin.from('rms_promotions').select('*').eq('status', 'active'),
    await getTenantPropertyIds(req), { allowNull: true });
  if (error) return res.status(500).json({ error: error.message });
  return res.json({
    offers: (data || [])
      .filter((p: any) => (!p.start_date || p.start_date <= today) && (!p.end_date || p.end_date >= today))
      .map((p: any) => ({
        id: p.id,
        title: p.name,
        discount: Number(p.discount) > 0 ? `${Number(p.discount)}% off` : 'Special Offer',
        description: p.target_segment ? `For ${p.target_segment}` : '',
        validUntil: p.end_date || '',
        type: p.promo_type || 'special',
        code: p.code || '',
        imageUrl: ''
      }))
  });
});

// Public photo gallery (no auth) — custom gallery photos managed in Sales -> Public Gallery,
// plus room photos from room type setup and property cover photos.
router.get('/gallery', async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const tid = getRequestTenantId(req);
  const propIds = await getTenantPropertyIds(req);
  const [{ data: roomTypes, error }, { data: props }] = await Promise.all([
    scopeProperty(supabaseAdmin.from('room_types').select('name, image_url_1, image_url_2, image_url_3, display_order').eq('is_active', true).order('display_order'), propIds),
    scopeTenant(supabaseAdmin.from('properties').select('property_name, metadata').eq('is_active', true), tid),
  ]);
  if (error) return res.status(500).json({ error: error.message });
  const ok = (u: unknown): u is string => typeof u === 'string' && /^(https?:)?\/\//.test(u);
  const seen = new Set<string>();
  const images: { url: string; caption: string; category: string }[] = [];
  const pushImg = (url: string, caption: string, category: string) => {
    const normalized = normalizePublicImageUrl(url);
    if (seen.has(normalized)) return;
    seen.add(normalized);
    images.push({ url: normalized, caption, category });
  };

  // 1. Custom curated gallery images (from Sales -> Public Gallery, stored in properties.metadata.galleryImages)
  const curated: Array<{ url: string; caption: string; category: string; displayOrder: number }> = [];
  for (const p of props || []) {
    const list = Array.isArray(p.metadata?.galleryImages) ? p.metadata.galleryImages : [];
    for (const item of list) {
      if (item && item.isActive !== false && ok(item.url)) {
        curated.push({
          url: item.url,
          caption: String(item.caption || p.property_name || 'Gallery Photo'),
          category: String(item.category || 'Property'),
          displayOrder: Number(item.displayOrder) || 0,
        });
      }
    }
  }
  curated.sort((a, b) => a.displayOrder - b.displayOrder);
  for (const c of curated) pushImg(c.url, c.caption, c.category);

  // 2. Property cover photos
  for (const p of props || []) {
    const u = p.metadata?.imageUrl || p.metadata?.image_url;
    if (ok(u)) pushImg(u, p.property_name, 'Property');
  }
  // 3. Room type photos
  for (const rt of roomTypes || []) {
    for (const u of [rt.image_url_1, rt.image_url_2, rt.image_url_3]) {
      if (ok(u)) pushImg(u, rt.name, 'Rooms');
    }
  }
  return res.json({ images });
});

// Public meeting/banquet venues (no auth) — managed in the Banquet & Events portal.
router.get('/venues', async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const { data, error } = await scopeProperty(
    supabaseAdmin.from('banquet_venues').select('id, venue_name, venue_type, capacity, features').eq('is_active', true).order('capacity', { ascending: false }),
    await getTenantPropertyIds(req));
  if (error) return res.status(500).json({ error: error.message });
  return res.json({
    venues: (data || []).map((v: any) => ({
      id: v.id,
      name: v.venue_name,
      type: v.venue_type || '',
      capacity: Number(v.capacity) || 0,
      features: Array.isArray(v.features) ? v.features.map(String) : []
    }))
  });
});

// Public reviews (no auth)
router.get('/reviews', async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const { data, error } = await scopeProperty(
    supabaseAdmin.from('public_testimonials').select('*').eq('status', 'approved').order('created_at', { ascending: false }).limit(20),
    await getTenantPropertyIds(req));
  if (error) return res.status(500).json({ error: error.message });
  return res.json({
    reviews: (data || []).map((review: any) => ({
      id: review.id,
      name: review.guest_name || 'Guest',
      location: review.location || '',
      rating: review.rating || 5,
      date: review.stay_date || review.created_at || '',
      roomType: review.room_type || '',
      comment: review.comment || ''
    }))
  });
});

// Submit meeting inquiry (no auth)
router.post('/meeting-inquiry', publicInquiryLimiter, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  
  const inquirySchema = z.object({
    eventType: z.string(),
    attendees: z.string(),
    startDate: z.string(),
    endDate: z.string().optional(),
    requirements: z.string().optional(),
    contactName: z.string(),
    contactEmail: z.string().email(),
    contactPhone: z.string(),
    company: z.string().optional()
  });

  const validation = inquirySchema.safeParse(req.body);
  if (!validation.success) {
    return res.status(400).json({ error: 'Validation failed', details: validation.error.flatten() });
  }

  const d = validation.data;
  const result = await createWebsiteLead({
    leadName: `${d.eventType} inquiry — ${d.company || d.contactName}`,
    company: d.company, contactPerson: d.contactName, contactEmail: d.contactEmail, contactPhone: d.contactPhone,
    expectedCloseDate: d.startDate,
    notes: [`Meeting/Event inquiry (website)`, `Type: ${d.eventType}`, `Attendees: ${d.attendees}`, `Dates: ${d.startDate}${d.endDate ? ` → ${d.endDate}` : ''}`, d.requirements && `Requirements: ${d.requirements}`].filter(Boolean).join('\n'),
    tenantId: getRequestTenantId(req),
  });
  if (!result.ok) return res.status(500).json({ error: 'Could not submit your inquiry. Please try again or call us.' });
  return res.json({ success: true, inquiryId: result.id });
});

// Submit wedding inquiry (no auth)
router.post('/wedding-inquiry', publicInquiryLimiter, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  
  const inquirySchema = z.object({
    weddingDate: z.string(),
    guestCount: z.string(),
    package: z.string().optional(),
    contactName: z.string(),
    contactEmail: z.string().email(),
    contactPhone: z.string(),
    message: z.string().optional()
  });

  const validation = inquirySchema.safeParse(req.body);
  if (!validation.success) {
    return res.status(400).json({ error: 'Validation failed', details: validation.error.flatten() });
  }

  const d = validation.data;
  const result = await createWebsiteLead({
    leadName: `Wedding inquiry — ${d.contactName}`,
    contactPerson: d.contactName, contactEmail: d.contactEmail, contactPhone: d.contactPhone,
    expectedCloseDate: d.weddingDate,
    notes: [`Wedding inquiry (website)`, `Date: ${d.weddingDate}`, `Guests: ${d.guestCount}`, d.package && `Package: ${d.package}`, d.message && `Message: ${d.message}`].filter(Boolean).join('\n'),
    tenantId: getRequestTenantId(req),
  });
  if (!result.ok) return res.status(500).json({ error: 'Could not submit your inquiry. Please try again or call us.' });
  return res.json({ success: true, inquiryId: result.id });
});

// Submit contact form (no auth)
router.post('/contact', publicInquiryLimiter, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  
  const contactSchema = z.object({
    name: z.string(),
    email: z.string().email(),
    subject: z.string(),
    message: z.string()
  });

  const validation = contactSchema.safeParse(req.body);
  if (!validation.success) {
    return res.status(400).json({ error: 'Validation failed', details: validation.error.flatten() });
  }

  const d = validation.data;
  const result = await createWebsiteLead({
    leadName: `Website contact — ${d.subject}`.slice(0, 200),
    contactPerson: d.name, contactEmail: d.email,
    notes: `Contact form (website)\nSubject: ${d.subject}\n\n${d.message}`,
    priority: 'Low',
    tenantId: getRequestTenantId(req),
  });
  if (!result.ok) return res.status(500).json({ error: 'Could not send your message. Please try again or call us.' });
  return res.json({ success: true, submissionId: result.id });
});

// Looks up a voucher and returns its discount, or an error descriptor. The
// server is the only source of truth for voucher value — never the client.
type VoucherCheck = { ok: true; voucher: any; discount: number } | { ok: false; status: number; error: string };
const checkVoucher = async (code: unknown): Promise<VoucherCheck> => {
  const voucherNo = typeof code === 'string' ? code.trim() : '';
  if (!voucherNo) return { ok: false, status: 400, error: 'Voucher code is required' };
  const { data: voucher } = await supabaseAdmin!.from('vouchers').select('*').eq('voucher_no', voucherNo).maybeSingle();
  if (!voucher) return { ok: false, status: 404, error: 'Voucher not found' };
  if (voucher.status !== 'issued') return { ok: false, status: 409, error: `Voucher is ${voucher.status}` };
  const today = new Date().toISOString().slice(0, 10);
  if (voucher.valid_to && String(voucher.valid_to) < today) return { ok: false, status: 409, error: 'Voucher expired' };
  return { ok: true, voucher, discount: Math.max(0, Number(voucher.net_value) || 0) };
};

// Public voucher preview (no auth) — never consumes the voucher.
router.post('/vouchers/validate', publicInquiryLimiter, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const result = await checkVoucher(req.body?.voucher_no);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ voucher_no: result.voucher.voucher_no, discount_amount: result.discount, valid_to: result.voucher.valid_to });
});

// Public booking creation (no auth)
router.post('/bookings', publicBookingLimiter, async (req, res) => {
    if (!hasSupabaseAdminConfig || !supabaseAdmin) {
      return res.status(503).json({ error: 'Database not configured' });
    }

    const { checkIn, checkOut, guestName, guestEmail, guestPhone, guestNationality, packageIds, guestServiceIds, specialRequests, items, airportShuttleRequests, groupName, primaryContact, operator_id, voucher_code, ratePlanId } = req.body || {};

    const effectiveGuestName = guestName || primaryContact;

    if (!checkIn || !checkOut || !effectiveGuestName || !guestEmail) {
      return res.status(400).json({ error: 'checkIn, checkOut, guestName, guestEmail are required' });
    }
    if (!z.string().email().safeParse(guestEmail).success) {
      return res.status(400).json({ error: 'A valid guest email is required' });
    }
    const isoDate = /^\d{4}-\d{2}-\d{2}$/;
    if (!isoDate.test(String(checkIn)) || !isoDate.test(String(checkOut)) || isNaN(new Date(checkIn).getTime()) || isNaN(new Date(checkOut).getTime())) {
      return res.status(400).json({ error: 'checkIn and checkOut must be valid YYYY-MM-DD dates' });
    }
    const todayStr = new Date().toISOString().slice(0, 10);
    if (checkIn < todayStr) return res.status(400).json({ error: 'Check-in date cannot be in the past' });
    if (checkOut <= checkIn) return res.status(400).json({ error: 'Check-out must be after check-in' });
    if ((new Date(checkOut).getTime() - new Date(checkIn).getTime()) / 86400000 > 90) {
      return res.status(400).json({ error: 'Online bookings are limited to 90 nights. Please contact the hotel for longer stays.' });
    }

    const cartItems = Array.isArray(items) && items.length > 0 ? items : [];
    if (cartItems.length === 0) {
      return res.status(400).json({ error: 'At least one room is required' });
    }

    // Check if public booking is enabled (tenant override or global) and not in maintenance mode
    const settings = await getGlobalSettings();
    const portalFlags = resolveTenantPortalFlags(settings, req.tenant?.settings);
    if (!portalFlags.publicBookingEnabled) {
      return res.status(503).json({ error: 'Public booking is currently disabled' });
    }
    if (settings?.maintenance_mode) {
      return res.status(503).json({ error: settings.maintenance_message || 'System is under maintenance. Please try again later.' });
    }

    // Tenant scoping for the whole booking catalogue.
    const tid = getRequestTenantId(req);
    const propIds = await getTenantPropertyIds(req);
    const roomTypeIds = await getTenantRoomTypeIds(req);

    const allotmentsQ = operator_id
      ? supabaseAdmin.from('allotments').select('*').eq('operator_id', operator_id).gte('stay_date', checkIn).lt('stay_date', checkOut).eq('is_released', false)
      : null;
    if (allotmentsQ && roomTypeIds !== null) {
      allotmentsQ.in('room_type_id', roomTypeIds.length ? roomTypeIds : ['00000000-0000-0000-0000-000000000000']);
    }

    const roomsQ = roomTypeIds !== null
      ? supabaseAdmin.from('rooms').select('*').in('room_type_id', roomTypeIds.length ? roomTypeIds : ['00000000-0000-0000-0000-000000000000'])
      : supabaseAdmin.from('rooms').select('*');
    const reservationsQ = roomTypeIds !== null
      ? supabaseAdmin.from('reservations').select('*').in('room_type_id', roomTypeIds.length ? roomTypeIds : ['00000000-0000-0000-0000-000000000000']).lt('check_in_date', checkOut).gt('check_out_date', checkIn)
      : supabaseAdmin.from('reservations').select('*').lt('check_in_date', checkOut).gt('check_out_date', checkIn);

    const [{ data: roomTypes }, { data: rooms }, { data: reservations }, { data: packages }, { data: guestServices }, { data: allotments }, { data: seasons }, { data: ratePlans }, { data: rateOverrideRows }] = await Promise.all([
      scopeProperty(supabaseAdmin.from('room_types').select('*'), propIds),
      roomsQ,
      reservationsQ,
      scopeTenant(supabaseAdmin.from('packages').select('*'), tid),
      scopeTenant(supabaseAdmin.from('guest_services').select('*'), tid),
      allotmentsQ ? allotmentsQ : Promise.resolve({ data: [] }),
      scopeTenant(supabaseAdmin.from('seasons').select('*'), tid),
      scopeTenant(supabaseAdmin.from('rate_plans').select('*'), tid),
      // RMS daily rate overrides — tolerate error on older schemas.
      scopeProperty(supabaseAdmin.from('rms_daily_rate_overrides').select('room_type_id, rate_date, rate, property_id').gte('rate_date', checkIn).lt('rate_date', checkOut), propIds, { allowNull: true }).then(r => r, () => ({ data: [] }))
    ]);

    const rateOverrides = buildRateOverrideMap(rateOverrideRows as RateOverrideRow[] | undefined);

    const roomTypesList = roomTypes || [];
    const roomsList = rooms || [];
    const reservationsList = reservations || [];
    const allotmentsList = allotments || [];
    const centralTax = await getTaxRates({ appliesTo: 'rooms' });
    const taxPercent = centralTax.vat ?? ((settings as any)?.tax_percent || 0);
    const serviceChargePercent = centralTax.serviceCharge ?? ((settings as any)?.service_charge_percent || 0);
    const feeComponents = ((settings as any)?.fee_components || []) as FeeComponent[];
    const nights = Math.max(1, Math.ceil((new Date(checkOut).getTime() - new Date(checkIn).getTime()) / (1000 * 60 * 60 * 24)));

    // ── Pricing parity with the front desk: seasonal multiplier + rate plan ──
    const season = getSeasonMultiplier(checkIn, (seasons || []) as SeasonRow[]);
    const ratePlan = getRatePlanModifier(ratePlanId, (ratePlans || []) as RatePlanRow[]);
    const packageIdsList: string[] = Array.isArray(packageIds) ? packageIds : (packageIds ? [packageIds] : []);
    const guestServiceIdsList: string[] = Array.isArray(guestServiceIds) ? guestServiceIds : (guestServiceIds ? [guestServiceIds] : []);

    // Build a map of allotment availability by room type and date
    const allotmentAvailability = new Map<string, Map<string, number>>(); // roomTypeId -> date -> available
    if (operator_id && allotmentsList.length > 0) {
      for (const allotment of allotmentsList) {
        const key = `${allotment.room_type_id}`;
        if (!allotmentAvailability.has(key)) {
          allotmentAvailability.set(key, new Map());
        }
        const available = (allotment.blocked_qty || 0) - (allotment.picked_up_qty || 0);
        allotmentAvailability.get(key)!.set(allotment.stay_date, available);
      }
    }

    // Validate availability and compute pricing per item
    const enrichedItems = [];
    let roomSubtotal = 0;
    for (const item of cartItems) {
      const roomTypeId = item.roomType;
      const roomType = roomTypesList.find((rt: any) => rt.id === roomTypeId);
      if (!roomType) {
        return res.status(400).json({ error: `Room type ${roomTypeId} not found` });
      }
      const qty = Math.max(1, Number(item.quantity) || 1);
      // Apply seasonal + rate-plan adjustment so public rates match front desk.
      // RMS daily overrides replace the base price for the nights they cover.
      const stayBase = avgNightlyBase(roomTypeId, Number(roomType.base_price) || 0, checkIn, checkOut, rateOverrides);
      const rate = getEffectiveNightlyRate(stayBase, season.multiplier, ratePlan.modifier);

      // Check allotment availability if operator is selected
      if (operator_id && allotmentAvailability.has(roomTypeId)) {
        const dateMap = allotmentAvailability.get(roomTypeId)!;
        let minAllotmentAvailable = Infinity;
        let currentDate = new Date(checkIn);
        while (currentDate < new Date(checkOut)) {
          const dateStr = currentDate.toISOString().split('T')[0];
          const available = dateMap.get(dateStr) || 0;
          minAllotmentAvailable = Math.min(minAllotmentAvailable, available);
          currentDate.setDate(currentDate.getDate() + 1);
        }
        if (minAllotmentAvailable < qty) {
          return res.status(409).json({ error: `Only ${minAllotmentAvailable} ${roomType.name} room${minAllotmentAvailable === 1 ? '' : 's'} available in operator allotment for selected dates` });
        }
      } else {
        // Use regular availability check (match by room_type_id, not name)
        const availability = getTypeAvailability(roomTypeId, checkIn, checkOut, roomsList, reservationsList, undefined, qty);
        if (!availability.can_book) {
          return res.status(409).json({ error: `Only ${availability.available} ${roomType.name} room${availability.available === 1 ? '' : 's'} available for selected dates` });
        }
      }

      const itemRoomTotal = rate * nights * qty;
      roomSubtotal += itemRoomTotal;
      const occupancies = Array.isArray(item.occupancies) && item.occupancies.length > 0
        ? item.occupancies.map((o: any) => ({ adults: Number(o.adults) || 1, children: Number(o.children) || 0 }))
        : Array.from({ length: qty }, () => ({ adults: Number(item.adults) || 1, children: Number(item.children) || 0 }));
      enrichedItems.push({ roomTypeId, roomTypeName: roomType.name, propertyId: roomType.property_id || null, qty, rate, itemRoomTotal, adults: Number(item.adults) || 1, children: Number(item.children) || 0, occupancies });
    }

    const distinctProperties = new Set(enrichedItems.map(i => i.propertyId).filter(Boolean));
    if (distinctProperties.size > 1) {
      return res.status(400).json({ error: 'All rooms in a single booking must belong to the same property.' });
    }

    let packageTotal = 0;
    for (const pid of packageIdsList) {
      const pkg = (packages || []).find((p: any) => p.id === pid);
      if (pkg) {
        packageTotal += Number(pkg.price) * (pkg.charge_frequency === 'daily' ? nights : 1);
      }
    }

    const shuttleRequestsList = Array.isArray(airportShuttleRequests) ? airportShuttleRequests : [];
    const shuttleQuantity = shuttleRequestsList.reduce((sum, req) => sum + (Number(req.quantity) || 0), 0);

    let guestServicesTotal = 0;
    let shuttleServiceCounted = false;
    for (const gsid of guestServiceIdsList) {
      const gs = (guestServices || []).find((g: any) => g.id === gsid);
      if (gs) {
        const isShuttle = (gs.name || '').toLowerCase().includes('airport') || (gs.name || '').toLowerCase().includes('shuttle');
        if (isShuttle) {
          if (!shuttleServiceCounted) {
            guestServicesTotal += Number(gs.price) * Math.max(1, shuttleQuantity);
            shuttleServiceCounted = true;
          }
        } else {
          guestServicesTotal += Number(gs.price);
        }
      }
    }

    const subtotal = roomSubtotal + packageTotal + guestServicesTotal;
    // Unified fee engine (compounded VAT, honors all fee components) — shared
    // with the client and the front desk so displayed == stored == invoiced.
    const fees = computeFees(subtotal, feeComponents, taxPercent, serviceChargePercent);
    const tax = fees.tax;
    const serviceCharge = fees.serviceCharge;
    const additionalFees = fees.additionalFees;
    // Voucher value comes from the database, never from the client payload.
    let voucherDiscountAmount = 0;
    let voucherNo: string | null = null;
    if (voucher_code) {
      const vc = await checkVoucher(voucher_code);
      if (!vc.ok) return res.status(vc.status).json({ error: vc.error });
      voucherNo = vc.voucher.voucher_no;
      voucherDiscountAmount = Math.min(vc.discount, subtotal + tax + serviceCharge + additionalFees);
    }
    const totalAmount = subtotal + tax + serviceCharge + additionalFees - voucherDiscountAmount;

    const totalRoomCount = enrichedItems.reduce((sum, item) => sum + item.qty, 0);
    const isGroupBooking = totalRoomCount > 1;

    // Central business rules (category "booking"): admins can block public bookings that match a rule.
    const bookingRules = await evaluateBusinessRules('booking', {
      booking: { nights, total: totalAmount, rooms: totalRoomCount, channel: 'public', groupBooking: isGroupBooking, checkIn, checkOut },
    });
    if (bookingRules.blocked.length) return res.status(422).json({ error: bookingRules.blocked.join('; ') });

    // ── Idempotency key: derived from email + dates + item fingerprint ──
    const idempotencyKey = (typeof req.headers['idempotency-key'] === 'string' && req.headers['idempotency-key'].trim().slice(0, 128))
      || `${guestEmail}::${checkIn}::${checkOut}::${enrichedItems.map(i => `${i.roomTypeName}x${i.qty}`).join(',')}::${Date.now()}`;

    // ── Single atomic RPC call — all inserts happen inside one Postgres txn ──
    const rpcPayload = {
      p_idempotency_key:   idempotencyKey,
      p_guest_name:        effectiveGuestName,
      p_guest_email:       guestEmail,
      p_guest_phone:       guestPhone || '',
      p_guest_nationality: guestNationality || '',
      p_special_requests:  specialRequests || '',
      p_check_in:          checkIn,
      p_check_out:         checkOut,
      p_items:             enrichedItems.map(i => ({
        roomTypeName: i.roomTypeName,
        roomTypeId:   i.roomTypeId,
        propertyId:   i.propertyId,
        qty:          i.qty,
        rate:         i.rate,
        adults:       i.adults,
        children:     i.children,
        occupancies:  i.occupancies,
      })),
      p_package_ids:       packageIdsList,
      p_guest_service_ids: guestServiceIdsList,
      p_package_total:     packageTotal,
      p_guest_svc_total:   guestServicesTotal,
      p_tax_percent:       taxPercent,
      p_svc_charge_pct:    serviceChargePercent,
      p_group_name:        groupName || null,
      p_operator_id:       operator_id && typeof operator_id === 'string' ? operator_id : null,
      // Absolute fee amounts from the unified engine so the RPC stores exactly
      // what the guest was shown (compounded VAT + additional fees).
      p_tax_amount:        tax,
      p_svc_amount:        serviceCharge,
      p_addon_amount:      additionalFees,
      p_channel:           'Direct Website',
      p_status:            'Waitlisted',
      p_tenant_id:         tid || null,
      p_property_id:       enrichedItems[0]?.propertyId || null,
    };

    let { data: rpcResult, error: rpcError } = await supabaseAdmin.rpc('create_booking_atomic', rpcPayload);

    // Some deployments enforce group_bookings.status IN ('Pending','Confirmed','Cancelled','Completed'),
    // which rejects p_status = 'Waitlisted' on group bookings. Retry with 'Pending' if so.
    let effectiveBookingStatus: 'Waitlisted' | 'Pending' = 'Waitlisted';
    if (rpcError && !String(rpcError.message || '').includes('AVAILABILITY_ERROR:')) {
      console.warn('create_booking_atomic failed with Waitlisted, retrying with Pending:', rpcError.message);
      const retry = await supabaseAdmin.rpc('create_booking_atomic', { ...rpcPayload, p_status: 'Pending' });
      if (!retry.error) {
        rpcResult = retry.data;
        rpcError = null;
        effectiveBookingStatus = 'Pending';
      } else {
        rpcError = retry.error;
      }
    }

    if (rpcError) {
      const msg: string = rpcError.message || '';
      const details: string = rpcError.details || '';
      const hint: string = rpcError.hint || '';
      console.error('Atomic booking RPC error:', { message: msg, details, hint, code: rpcError.code, payload: rpcPayload });
      if (msg.includes('AVAILABILITY_ERROR:')) {
        return res.status(409).json({ error: msg.replace('AVAILABILITY_ERROR:', '').trim() });
      }
      return res.status(500).json({ error: 'Booking failed. Please try again.', details: msg });
    }

    const result = rpcResult as any;
    const reservationIds: string[] = result.reservationIds || [];
    const guestIds: string[] = result.guestIds || [];
    const guestId: string = guestIds[0] || result.guestId;
    const groupBookingId: string | null = result.groupId || null;

    // Central workflows: reservation.created (non-blocking, errors are swallowed).
    try {
      for (const rid of reservationIds) {
        await startWorkflows('reservation.created', { entityType: 'reservation', entityId: rid, context: { nights, total: totalAmount, channel: 'public', guestEmail } });
      }
    } catch (wfErr) {
      console.error('Non-blocking workflow error on public booking:', wfErr);
    }

    // ── Scope the reservations to their property (create_booking_atomic doesn't set it).
    // Without this, property-scoped ERP views (Front Office, Housekeeping, reports) hide web bookings.
    // Also stamp tenant_id — the RPC predates multi-tenancy.
    try {
      const { data: created } = await supabaseAdmin.from('reservations').select('id, room_type_id, property_id, tenant_id').in('id', reservationIds);
      for (const r of created || []) {
        const propertyId = r.property_id || roomTypesList.find((rt: any) => rt.id === r.room_type_id)?.property_id || null;
        const patch: Record<string, any> = {};
        if (!r.property_id && propertyId) patch.property_id = propertyId;
        if (tid && !r.tenant_id) patch.tenant_id = tid;
        if (Object.keys(patch).length) {
          await supabaseAdmin.from('reservations').update(patch).eq('id', r.id);
        }
      }
      if (tid && guestIds.length) {
        await supabaseAdmin.from('guests').update({ tenant_id: tid }).in('id', guestIds).is('tenant_id', null);
      }
      if (tid && groupBookingId) {
        await supabaseAdmin.from('group_bookings').update({ tenant_id: tid }).eq('id', groupBookingId).is('tenant_id', null);
      }
    } catch (e) {
      console.error('Failed to scope public reservations to property/tenant:', e);
    }

    // ── Auto-assign rooms to the new public reservations (individual or group) ──
    let roomAssignments: Record<string, string> = {};
    try {
      roomAssignments = await autoAssignRoomsForPublicBookings(reservationIds, supabaseAdmin, checkIn, checkOut);
    } catch (assignErr) {
      console.error('Non-blocking auto-assign error on public booking:', assignErr);
    }

    // ── Airport shuttle requests (non-critical, outside atomic txn) ──
    const airportShuttleService = (guestServices || []).find((gs: any) => {
      const name = (gs.name || '').toLowerCase();
      return name.includes('airport') || name.includes('shuttle');
    });
    if (airportShuttleService && guestServiceIdsList.includes(airportShuttleService.id) && shuttleRequestsList.length > 0 && reservationIds.length > 0) {
      let shuttleIndex = 0;
      for (const shuttleReq of shuttleRequestsList) {
        const shuttleId = `shuttle_${Date.now()}_${shuttleIndex++}`;
        const { error: shuttleError } = await supabaseAdmin.from('airport_shuttle_requests').insert({
          id: shuttleId,
          guest_id: guestId,
          reservation_id: reservationIds[0],
          room_number: null,
          scheduled_date: shuttleReq.scheduledDate,
          scheduled_time: shuttleReq.scheduledTime,
          shuttle_type: shuttleReq.shuttleType,
          flight_number: shuttleReq.flightNumber || null,
          flight_time: shuttleReq.flightTime || null,
          status: 'Pending',
          notes: shuttleReq.notes || null,
          quantity: Math.max(1, Number(shuttleReq.quantity) || 1)
        });
        if (shuttleError) {
          console.error('Error creating airport shuttle request:', shuttleError);
        }
      }
    }

    await writeAuditEvent({
      req,
      action: isGroupBooking ? 'public_group_booking.created' : 'public_booking.created',
      entityType: isGroupBooking ? 'GroupBooking' : 'Reservation',
      entityId: groupBookingId || reservationIds[0] || guestId,
      module: 'public_booking',
      outcome: 'success',
      details: { guestEmail, reservationIds, groupBookingId, checkIn, checkOut, totalAmount, itemCount: cartItems.length, roomCount: totalRoomCount, isGroupBooking, idempotent: result.idempotent, roomAssignments }
    });

    // Handle voucher redemption if a voucher code was provided
    if (voucherNo && reservationIds[0]) {
      try {
        const { data: redeemData, error: redeemError } = await supabaseAdmin.rpc('redeem_voucher', {
          p_voucher_no: voucherNo,
          p_reservation_id: reservationIds[0],
          p_redeemed_by: 'public-booking'
        });
        if (redeemError) throw redeemError;
        const applied = Math.min(Number((redeemData as any)?.net_value) || 0, voucherDiscountAmount);
        const { data: firstRes } = await supabaseAdmin.from('reservations').select('total_amount, charges').eq('id', reservationIds[0]).single();
        if (firstRes && applied > 0) {
          const newCharges = Array.isArray(firstRes.charges) ? [...firstRes.charges] : [];
          newCharges.push({ description: `Voucher discount (${voucherNo})`, amount: -applied, date: new Date().toISOString() });
          await supabaseAdmin.from('reservations')
            .update({ total_amount: Math.max(0, Number(firstRes.total_amount) - applied), charges: newCharges })
            .eq('id', reservationIds[0]);
        }
      } catch (e) {
        // Booking already exists; surface the failure to staff instead of silently dropping it.
        console.error('Failed to redeem voucher:', e);
        await writeAuditEvent({ req, action: 'public_booking.voucher_redeem_failed', entityType: 'Reservation', entityId: reservationIds[0], module: 'public_booking', outcome: 'failure', details: { voucherNo, voucherDiscountAmount } });
      }
    }

    // Update allotment pickup log if operator is selected
    if (operator_id && allotmentAvailability.size > 0) {
      try {
        const currentDate = new Date(checkIn);
        while (currentDate < new Date(checkOut)) {
          const dateStr = currentDate.toISOString().split('T')[0];
          for (const item of enrichedItems) {
            const allotment = allotmentsList.find((a: any) =>
              a.room_type_id === item.roomTypeId &&
              a.stay_date === dateStr &&
              a.operator_id === operator_id
            );
            if (allotment) {
              await supabaseAdmin.from('allotment_pickup_log').insert({
                allotment_id: allotment.id,
                reservation_id: reservationIds[0] || groupBookingId,
                pickup_date: dateStr,
                quantity: item.qty,
                picked_up_by: 'system',
                notes: 'Auto-pickup from public booking'
              });
              // Update allotment picked_up_qty
              await supabaseAdmin.from('allotments')
                .update({ picked_up_qty: (allotment.picked_up_qty || 0) + item.qty })
                .eq('id', allotment.id);
            }
          }
          currentDate.setDate(currentDate.getDate() + 1);
        }
      } catch (e) {
        console.error('Failed to update allotment pickup log:', e);
        // Continue anyway - booking is successful even if allotment update fails
      }
    }

    if (!result.idempotent && guestEmail) {
      const hotelDisplayName = req.tenant?.name || (settings as any)?.custom_hotel_name || (settings as any)?.erp_name || 'SELEDA Hotel';
      const roomSummary = enrichedItems.map((it: any) => `${it.qty}x ${it.roomTypeName}`).join(', ');
      void sendBookingConfirmationEmail({
        to: guestEmail,
        guestName: effectiveGuestName,
        hotelName: hotelDisplayName,
        reservationIds,
        checkIn,
        checkOut,
        totalAmount,
        status: effectiveBookingStatus,
        roomSummary,
        tenantId: getRequestTenantId(req),
      });
    }

    return res.json({
      success: true,
      reservationIds,
      guestId,
      totalAmount,
      subtotal,
      tax,
      serviceCharge,
      additionalFees,
      voucherDiscount: voucherDiscountAmount,
      season: { name: season.name, multiplier: season.multiplier },
      ratePlan: { name: ratePlan.name, modifier: ratePlan.modifier },
      isGroupBooking,
      groupBookingId,
      status: effectiveBookingStatus,
      idempotent: result.idempotent || false,
      roomAssignments,
    });
  });

// Public booking payment confirmation (no auth)
router.post('/bookings/confirm-payment', publicBookingLimiter, async (req, res) => {
    if (!hasSupabaseAdminConfig || !supabaseAdmin) {
      return res.status(503).json({ error: 'Database not configured' });
    }
    const { reservationIds, guestEmail, paymentMethod: rawMethod, paymentDetails: rawDetails } = req.body || {};
    if (!Array.isArray(reservationIds) || reservationIds.length === 0 || reservationIds.length > 50 || !reservationIds.every((id: unknown) => typeof id === 'string')) {
      return res.status(400).json({ error: 'reservationIds is required' });
    }
    if (typeof guestEmail !== 'string' || !guestEmail.trim()) {
      return res.status(400).json({ error: 'guestEmail is required to confirm payment' });
    }
    const ALLOWED_METHODS = ['Credit Card', 'Mobile Money (Telebirr)', 'Direct Bank Transfer', 'Chapa', 'Arifpay'];
    const paymentMethod = ALLOWED_METHODS.includes(rawMethod) ? rawMethod : 'Credit Card';
    // Whitelist non-sensitive, short fields only — never persist raw card data.
    const paymentDetails: Record<string, string> = {};
    for (const k of ['cardholderName', 'maskedCardNumber', 'phoneNumber', 'method', 'transactionRef', 'gateway']) {
      const v = rawDetails?.[k];
      if (typeof v === 'string' && v.length <= 64) paymentDetails[k] = v;
    }
    try {
      // 1. Only the booking's own guest may confirm, and only for pending web bookings.
      const { data: reservations, error: fetchError } = await scopeTenant(
        supabaseAdmin
          .from('reservations')
          .select('id, total_amount, payments, notes, guest_email, status, channel, payment_status')
          .in('id', reservationIds),
        getRequestTenantId(req));

      if (fetchError) throw fetchError;
      if (!reservations || reservations.length !== reservationIds.length) {
        return res.status(404).json({ error: 'Reservations not found' });
      }
      const email = guestEmail.trim().toLowerCase();
      if (reservations.some((r: any) => String(r.guest_email || '').toLowerCase() !== email)) {
        return res.status(403).json({ error: 'Email does not match reservation' });
      }
      if (reservations.some((r: any) => r.channel !== 'Direct Website')) {
        return res.status(403).json({ error: 'Reservation is not payable online' });
      }
      if (reservations.every((r: any) => r.payment_status === 'Paid')) {
        return res.json({ success: true, status: 'Confirmed', paymentStatus: 'Paid', alreadyPaid: true, roomAssignments: {} });
      }
      if (reservations.some((r: any) => !['Waitlisted', 'Pending', 'Reserved'].includes(r.status))) {
        return res.status(409).json({ error: 'Reservation can no longer be paid online' });
      }

      // 2-4. Assign rooms, record payment, update status, write audit log
      const roomAssignments = await confirmPublicReservationsPayment(
        req,
        reservations,
        paymentMethod,
        paymentDetails
      );

      return res.json({ success: true, status: 'Confirmed', paymentStatus: 'Paid', roomAssignments });
    } catch (e: any) {
      console.error('Payment confirmation error:', e);
      return res.status(500).json({ error: e.message || 'Payment confirmation failed' });
    }
  });

// Shared helper to promote & mark public reservations as Confirmed + Paid idempotently
async function confirmPublicReservationsPayment(
  req: any,
  reservations: any[],
  paymentMethod: string,
  paymentDetails: Record<string, string>
): Promise<Record<string, string>> {
  const reservationIds = reservations.map((r: any) => r.id);
  const roomAssignments = await autoAssignRoomsForPublicBookings(reservationIds, supabaseAdmin!);

  for (const r of reservations) {
    if (r.payment_status === 'Paid') continue;
    const paymentObj = {
      description: `Direct Website Deposit Payment (${paymentMethod})`,
      amount: r.total_amount,
      date: new Date().toISOString(),
      method: paymentMethod,
      details: paymentDetails
    };
    const currentPayments = Array.isArray(r.payments) ? r.payments : [];
    const updatedPayments = [...currentPayments, paymentObj];

    const paymentNote = `Website direct payment confirmed via ${paymentMethod}. Details: ${JSON.stringify(paymentDetails)}`;
    const updatedNotes = r.notes ? `${r.notes}\n${paymentNote}` : paymentNote;

    const { error: updateError } = await supabaseAdmin!
      .from('reservations')
      .update({
        status: 'Confirmed',
        payment_status: 'Paid',
        payments: updatedPayments,
        notes: updatedNotes
      })
      .eq('id', r.id);

    if (updateError) throw updateError;
  }

  await writeAuditEvent({
    req,
    action: 'public_payment.confirmed',
    entityType: 'Reservation',
    entityId: reservationIds[0],
    module: 'public_booking',
    outcome: 'success',
    details: { reservationIds, paymentMethod, roomAssignments }
  });

  const firstRes = reservations[0];
  if (firstRes?.guest_email) {
    void sendBookingConfirmationEmail({
      to: firstRes.guest_email,
      guestName: firstRes.guest_name || 'Guest',
      hotelName: req.tenant?.name || undefined,
      reservationIds,
      checkIn: firstRes.check_in_date || '',
      checkOut: firstRes.check_out_date || '',
      totalAmount: reservations.reduce((sum: number, r: any) => sum + (Number(r.total_amount) || 0), 0),
      status: 'Confirmed',
      paymentStatus: 'Paid',
      tenantId: getRequestTenantId(req),
    });
  }

  return roomAssignments;
}

// Shared multi-tenant / per-property gateway lookup from admin_payment_gateways
async function resolveGatewayRow(req: any, providerPattern: string, propertyId?: string | null): Promise<any | null> {
  const tid = getRequestTenantId(req);
  const propIds = await getTenantPropertyIds(req);
  try {
    const { data } = await supabaseAdmin!
      .from('admin_payment_gateways')
      .select('*')
      .ilike('provider', providerPattern)
      .eq('enabled', true);

    if (!Array.isArray(data) || data.length === 0) return null;

    const scoped = tid
      ? data.filter((g: any) =>
          (propertyId && g.property_id === propertyId) ||
          (propIds && g.property_id && propIds.includes(g.property_id)) ||
          (g.tenant_id && g.tenant_id === tid) ||
          (!g.property_id && !g.tenant_id)
        )
      : data;

    return (
      (propertyId && scoped.find((g: any) => g.property_id === propertyId)) ||
      (propIds?.length && scoped.find((g: any) => g.property_id && propIds.includes(g.property_id))) ||
      (tid && scoped.find((g: any) => !g.property_id && g.tenant_id === tid)) ||
      scoped.find((g: any) => !g.property_id && !g.tenant_id) ||
      scoped[0] ||
      null
    );
  } catch {
    return null;
  }
}

// Resolve ArifPay API key + base URL per tenant/property from admin_payment_gateways or env
async function resolveArifpayConfig(req: any, propertyId?: string | null): Promise<{ apiKey: string; baseUrl: string; mode: string } | null> {
  const gateway = await resolveGatewayRow(req, '%arifpay%', propertyId);
  const secretRef = typeof gateway?.secret_ref === 'string' ? gateway.secret_ref.trim() : '';
  // Resolve secret: env var name > encrypted value > plain text
  const apiKey = resolvePaymentSecret(secretRef) || process.env.ARIFPAY_API_KEY || '';
  if (!apiKey) return null;

  const mode = gateway?.mode === 'live' || (!gateway && process.env.ARIFPAY_MODE === 'live') ? 'live' : 'sandbox';
  const baseUrl = (process.env.ARIFPAY_BASE_URL || (mode === 'live' ? 'https://gateway.arifpay.net' : 'https://gateway.arifpay.org')).replace(/\/$/, '');
  return { apiKey, baseUrl, mode };
}

// Resolve Chapa API key + base URL per tenant/property from admin_payment_gateways or env
// Supports both Chapa v2 (CHAPA_TEST_... -> api.chapa.global/v2) and Chapa v1 (CHASECK_... / CHAPASK_... -> api.chapa.co/v1)
async function resolveChapaConfig(req: any, propertyId?: string | null): Promise<{ apiKey: string; baseUrl: string; version: 'v1' | 'v2'; currency: string; currencies: string[]; webhookSecret: string; invalidKeyReason?: string } | null> {
  const gateway = await resolveGatewayRow(req, '%chapa%', propertyId);
  const secretRef = typeof gateway?.secret_ref === 'string' ? gateway.secret_ref.trim() : '';
  // Resolve secret: env var name > encrypted value > plain text
  const apiKey = resolvePaymentSecret(secretRef) || process.env.CHAPA_SECRET_KEY || '';
  if (!apiKey) return null;

  const invalidKeyReason = /^CHAPA_(TEST|LIVE)_ENC_/i.test(apiKey)
    ? 'Chapa Encryption Key (CHAPA_*_ENC_*) is configured instead of the Private/Secret Key. Update Secret Reference in Admin → Payment Gateways with your Chapa Private/Secret Key.'
    : undefined;

  const isV1 = apiKey.startsWith('CHASECK') || apiKey.startsWith('CHAPASK') || process.env.CHAPA_API_VERSION === 'v1';
  const version: 'v1' | 'v2' = isV1 ? 'v1' : 'v2';
  const defaultBase = isV1 ? 'https://api.chapa.co/v1' : 'https://api.chapa.global/v2';
  const baseUrl = (process.env.CHAPA_BASE_URL || defaultBase).replace(/\/$/, '');
  const configuredCurrencies = Array.isArray(gateway?.currencies)
    ? gateway.currencies.map((c: unknown) => String(c).trim().toUpperCase()).filter(Boolean)
    : [];
  const currency = configuredCurrencies[0] || process.env.CHAPA_CURRENCY || 'ETB';
  const currencies = configuredCurrencies.length ? configuredCurrencies : [currency];
  const webhookSecret = process.env.CHAPA_WEBHOOK_SECRET || '';
  return { apiKey, baseUrl, version, currency, currencies, webhookSecret, invalidKeyReason };
}

function formatChapaError(chapaData: any, fallback: string): string {
  const details = chapaData?.error?.details;
  const detailStr = details
    ? (typeof details === 'string' ? details : JSON.stringify(details))
    : '';
  const msg = chapaData?.message ?? chapaData?.error ?? chapaData?.detail;
  const base = typeof msg === 'string' && msg.trim()
    ? msg
    : (msg && typeof msg === 'object' ? JSON.stringify(msg) : fallback);
  return detailStr ? `${base}: ${detailStr}` : base;
}

async function fetchChapaVerification(cfg: { baseUrl: string; apiKey: string; version: 'v1' | 'v2' }, paymentRef: string): Promise<{ paid: boolean; amountMajor: number; currency: string; chapaRef: string; statusText: string }> {
  const verifyPath = cfg.version === 'v1'
    ? `/transaction/verify/${encodeURIComponent(paymentRef)}`
    : `/payments/${encodeURIComponent(paymentRef)}/verify`;
  const res = await fetch(`${cfg.baseUrl}${verifyPath}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${cfg.apiKey}`,
      'Content-Type': 'application/json',
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(formatChapaError(data, `Chapa verification failed (${res.status})`));
  }
  const payload = data?.data || data;
  const statusText = String(payload?.status || data?.status || '').toUpperCase();
  const paid = statusText === 'SUCCESS';
  const rawAmt = Number(payload?.amount || 0);
  const amountMajor = cfg.version === 'v2' ? rawAmt / 100 : rawAmt;
  const currency = String(payload?.currency || '').toUpperCase();
  const chapaRef = String(payload?.chapa_reference || payload?.reference || payload?.tx_ref || paymentRef);
  return { paid, amountMajor, currency, chapaRef, statusText: statusText || 'PENDING' };
}

/**
 * Convert an internal booking total (stored in global_settings.base_currency,
 * default USD) into the currency the gateway actually charges.
 * global_settings.exchange_rate is ETB per 1 unit of base currency — the only
 * conversion pair the system knows, so any other target falls back unchanged.
 */
async function toGatewayAmount(baseTotal: number, currency: string | undefined): Promise<number> {
  const settings = await getGlobalSettings();
  const base = String(settings?.base_currency || 'USD').toUpperCase();
  const target = String(currency || base).toUpperCase();
  if (target === base) return baseTotal;
  const rate = Number(settings?.exchange_rate) || 0;
  const converted = target === 'ETB' && rate > 0 ? baseTotal * rate : baseTotal;
  return Math.round(converted * 100) / 100;
}

function getPublicApiOrigin(req: any): string {
  const host = String(req.get('host') || 'seledabet.com').trim();
  const fwdProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const isLocal = host.startsWith('localhost') || host.startsWith('127.0.0.1');
  const proto = fwdProto === 'https' || (!isLocal && fwdProto !== 'http') ? 'https' : (req.protocol || 'http');
  return `${proto}://${host}`;
}

async function fetchArifpaySession(baseUrl: string, apiKey: string, sessionId: string): Promise<{ paid: boolean; raw: any; statusText: string }> {
  const res = await fetch(`${baseUrl}/api/checkout/session/${encodeURIComponent(sessionId)}`, {
    method: 'GET',
    headers: { 'x-arifpay-key': apiKey, 'Content-Type': 'application/json' },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.msg || data?.message || `ArifPay session lookup failed (${res.status})`);
  }
  const txStatus = String(
    data?.data?.transaction?.transactionStatus ||
    data?.data?.transactionStatus ||
    data?.data?.status ||
    data?.transactionStatus ||
    data?.status ||
    ''
  ).toUpperCase();
  const paid = ['SUCCESS', 'PAID', 'COMPLETED'].includes(txStatus);
  return { paid, raw: data, statusText: txStatus || 'PENDING' };
}

// Initiate an ArifPay hosted checkout session (server-computed amount)
router.post('/bookings/arifpay/initiate', publicBookingLimiter, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const { reservationIds, guestEmail, guestPhone, returnUrl } = req.body || {};
  if (!Array.isArray(reservationIds) || reservationIds.length === 0 || reservationIds.length > 50 || !reservationIds.every((id: unknown) => typeof id === 'string')) {
    return res.status(400).json({ error: 'reservationIds is required' });
  }
  if (typeof guestEmail !== 'string' || !guestEmail.trim()) {
    return res.status(400).json({ error: 'guestEmail is required' });
  }

  try {
    const { data: reservations, error: fetchError } = await scopeTenant(
      supabaseAdmin
        .from('reservations')
        .select('id, property_id, room_type, total_amount, payments, notes, guest_email, status, channel, payment_status')
        .in('id', reservationIds),
      getRequestTenantId(req));

    if (fetchError) throw fetchError;
    if (!reservations || reservations.length !== reservationIds.length) {
      return res.status(404).json({ error: 'Reservations not found' });
    }
    const email = guestEmail.trim().toLowerCase();
    if (reservations.some((r: any) => String(r.guest_email || '').toLowerCase() !== email)) {
      return res.status(403).json({ error: 'Email does not match reservation' });
    }
    if (reservations.some((r: any) => r.channel !== 'Direct Website')) {
      return res.status(403).json({ error: 'Reservation is not payable online' });
    }
    if (reservations.every((r: any) => r.payment_status === 'Paid')) {
      return res.json({ success: true, alreadyPaid: true });
    }
    if (reservations.some((r: any) => !['Waitlisted', 'Pending', 'Reserved'].includes(r.status))) {
      return res.status(409).json({ error: 'Reservation can no longer be paid online' });
    }

    const cfg = await resolveArifpayConfig(req, reservations[0]?.property_id);
    if (!cfg) {
      return res.status(503).json({
        error: 'ArifPay is not configured yet. Set ARIFPAY_API_KEY on the server or configure it in Admin → Payment Gateways.',
        code: 'ARIFPAY_NOT_CONFIGURED'
      });
    }

    const totalAmount = Math.round(reservations.reduce((s: number, r: any) => s + (Number(r.total_amount) || 0), 0) * 100) / 100;
    if (totalAmount <= 0) {
      return res.status(400).json({ error: 'Invalid reservation total amount' });
    }

    const apiOrigin = getPublicApiOrigin(req);
    const safeReturnBase = (typeof returnUrl === 'string' && returnUrl.startsWith('http'))
      ? returnUrl.split('?')[0]
      : `${apiOrigin}/public-portal`;
    const sep = safeReturnBase.includes('?') ? '&' : '?';
    const resQuery = encodeURIComponent(reservationIds.join(','));

    const payload: Record<string, any> = {
      cancelUrl: `${safeReturnBase}${sep}arifpay=cancel&res=${resQuery}`,
      errorUrl: `${safeReturnBase}${sep}arifpay=error&res=${resQuery}`,
      successUrl: `${safeReturnBase}${sep}arifpay=success&res=${resQuery}`,
      notifyUrl: `${apiOrigin}/api/public/bookings/arifpay/webhook?res=${resQuery}`,
      expireDate: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      nonce: randomUUID(),
      paymentMethods: ['TELEBIRR', 'CBE', 'AWASH', 'CARD'],
      items: [
        {
          name: `Hotel Reservation (${reservationIds[0]}${reservationIds.length > 1 ? ` +${reservationIds.length - 1}` : ''})`,
          price: totalAmount,
          quantity: 1,
        }
      ],
      email: guestEmail.trim(),
    };
    if (typeof guestPhone === 'string' && guestPhone.trim()) {
      payload.phone = guestPhone.trim();
    }

    const apRes = await fetch(`${cfg.baseUrl}/api/checkout/session`, {
      method: 'POST',
      headers: {
        'x-arifpay-key': cfg.apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const apData = await apRes.json().catch(() => ({}));
    if (!apRes.ok || apData?.error) {
      const errMsg = (typeof apData?.error === 'string' ? apData.error : null) || apData?.msg || apData?.message || 'Failed to create ArifPay checkout session';
      return res.status(502).json({ error: errMsg });
    }

    const sessionId = apData?.data?.sessionId || apData?.sessionId;
    const paymentUrl = apData?.data?.paymentUrl || apData?.paymentUrl;
    if (!sessionId || !paymentUrl) {
      return res.status(502).json({ error: 'Invalid response from ArifPay checkout API' });
    }

    return res.json({ success: true, sessionId, paymentUrl, mode: cfg.mode });
  } catch (e: any) {
    console.error('ArifPay initiate error:', e);
    return res.status(500).json({ error: e.message || 'Failed to initiate ArifPay checkout' });
  }
});

// Verify an ArifPay checkout session when the guest returns to successUrl
router.post('/bookings/arifpay/verify', publicBookingLimiter, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const { reservationIds, guestEmail, sessionId } = req.body || {};
  if (!Array.isArray(reservationIds) || reservationIds.length === 0 || !sessionId || typeof guestEmail !== 'string') {
    return res.status(400).json({ error: 'reservationIds, guestEmail, and sessionId are required' });
  }

  try {
    const { data: reservations, error: fetchError } = await scopeTenant(
      supabaseAdmin
        .from('reservations')
        .select('id, property_id, total_amount, payments, notes, guest_email, status, channel, payment_status')
        .in('id', reservationIds),
      getRequestTenantId(req));

    if (fetchError) throw fetchError;
    if (!reservations || reservations.length !== reservationIds.length) {
      return res.status(404).json({ error: 'Reservations not found' });
    }
    const email = guestEmail.trim().toLowerCase();
    if (reservations.some((r: any) => String(r.guest_email || '').toLowerCase() !== email)) {
      return res.status(403).json({ error: 'Email does not match reservation' });
    }
    if (reservations.every((r: any) => r.payment_status === 'Paid')) {
      return res.json({ success: true, status: 'Confirmed', paymentStatus: 'Paid', alreadyPaid: true, roomAssignments: {} });
    }

    const cfg = await resolveArifpayConfig(req, reservations[0]?.property_id);
    if (!cfg) {
      return res.status(503).json({ error: 'ArifPay is not configured' });
    }

    const verification = await fetchArifpaySession(cfg.baseUrl, cfg.apiKey, String(sessionId));
    if (!verification.paid) {
      return res.status(402).json({ error: `ArifPay payment status is ${verification.statusText}. Please complete payment and try again.` });
    }

    const txId = String(verification.raw?.data?.transaction?.transactionId || verification.raw?.transactionId || sessionId);
    const roomAssignments = await confirmPublicReservationsPayment(
      req,
      reservations,
      'Arifpay',
      { gateway: 'Arifpay', sessionId: String(sessionId), transactionRef: txId }
    );

    return res.json({ success: true, status: 'Confirmed', paymentStatus: 'Paid', roomAssignments });
  } catch (e: any) {
    console.error('ArifPay verify error:', e);
    return res.status(500).json({ error: e.message || 'ArifPay verification failed' });
  }
});

// ArifPay server-to-server webhook (notifyUrl) — always re-verifies via ArifPay session API
router.post('/bookings/arifpay/webhook', async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const sessionId = String(req.body?.sessionId || req.body?.uuid || req.body?.data?.sessionId || '').trim();
  const resParam = typeof req.query.res === 'string' ? req.query.res : '';
  const reservationIds = resParam.split(',').map(s => s.trim()).filter(Boolean);

  if (!sessionId) {
    return res.status(400).json({ error: 'Missing sessionId' });
  }
  if (reservationIds.length === 0) {
    return res.json({ received: true, deferredToCheckoutVerify: true });
  }

  try {
    const { data: reservations } = await supabaseAdmin
      .from('reservations')
      .select('id, property_id, total_amount, payments, notes, guest_email, status, channel, payment_status')
      .in('id', reservationIds);

    if (!reservations || reservations.length === 0) {
      return res.status(404).json({ error: 'Reservations not found' });
    }
    if (reservations.every((r: any) => r.payment_status === 'Paid')) {
      return res.json({ received: true, alreadyPaid: true });
    }

    const cfg = await resolveArifpayConfig(req, reservations[0]?.property_id);
    if (!cfg) return res.status(503).json({ error: 'ArifPay not configured' });

    const verification = await fetchArifpaySession(cfg.baseUrl, cfg.apiKey, sessionId);
    if (!verification.paid) {
      return res.json({ received: true, paid: false, status: verification.statusText });
    }

    const txId = String(verification.raw?.data?.transaction?.transactionId || verification.raw?.transactionId || sessionId);
    await confirmPublicReservationsPayment(
      req,
      reservations,
      'Arifpay',
      { gateway: 'Arifpay', sessionId, transactionRef: txId }
    );

    return res.json({ received: true, paid: true });
  } catch (e: any) {
    console.error('ArifPay webhook error:', e);
    return res.status(500).json({ error: e.message || 'Webhook processing failed' });
  }
});

// Initiate a Chapa v2 hosted checkout session (amounts in integer minor units)
router.post('/bookings/chapa/initiate', publicBookingLimiter, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const { reservationIds, guestEmail, guestName, guestPhone, returnUrl } = req.body || {};
  if (!Array.isArray(reservationIds) || reservationIds.length === 0 || reservationIds.length > 50 || !reservationIds.every((id: unknown) => typeof id === 'string')) {
    return res.status(400).json({ error: 'reservationIds is required' });
  }
  if (typeof guestEmail !== 'string' || !guestEmail.trim()) {
    return res.status(400).json({ error: 'guestEmail is required' });
  }

  try {
    const { data: reservations, error: fetchError } = await scopeTenant(
      supabaseAdmin
        .from('reservations')
        .select('id, property_id, room_type, total_amount, payments, notes, guest_email, guest_name, status, channel, payment_status')
        .in('id', reservationIds),
      getRequestTenantId(req));

    if (fetchError) throw fetchError;
    if (!reservations || reservations.length !== reservationIds.length) {
      return res.status(404).json({ error: 'Reservations not found' });
    }
    const email = guestEmail.trim().toLowerCase();
    if (reservations.some((r: any) => String(r.guest_email || '').toLowerCase() !== email)) {
      return res.status(403).json({ error: 'Email does not match reservation' });
    }
    if (reservations.some((r: any) => r.channel !== 'Direct Website')) {
      return res.status(403).json({ error: 'Reservation is not payable online' });
    }
    if (reservations.every((r: any) => r.payment_status === 'Paid')) {
      return res.json({ success: true, alreadyPaid: true });
    }
    if (reservations.some((r: any) => !['Waitlisted', 'Pending', 'Reserved'].includes(r.status))) {
      return res.status(409).json({ error: 'Reservation can no longer be paid online' });
    }

    const cfg = await resolveChapaConfig(req, reservations[0]?.property_id);
    if (!cfg) {
      return res.status(503).json({
        error: 'Chapa is not configured yet. Set CHAPA_SECRET_KEY on the server or configure it in Admin → Payment Gateways.',
        code: 'CHAPA_NOT_CONFIGURED'
      });
    }

    const totalAmount = Math.round(reservations.reduce((s: number, r: any) => s + (Number(r.total_amount) || 0), 0) * 100) / 100;
    const chargeAmount = await toGatewayAmount(totalAmount, cfg.currency);
    const amountMinor = Math.round(chargeAmount * 100);
    if (amountMinor <= 0) {
      return res.status(400).json({ error: 'Invalid reservation total amount' });
    }

    const apiOrigin = getPublicApiOrigin(req);
    const safeReturnBase = (typeof returnUrl === 'string' && returnUrl.startsWith('http'))
      ? returnUrl.split('?')[0]
      : `${apiOrigin}/public-portal`;
    const sep = safeReturnBase.includes('?') ? '&' : '?';
    const resQuery = encodeURIComponent(reservationIds.join(','));
    const merchantReference = `CH-${randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase()}`;

    const fullName = String(guestName || reservations[0]?.guest_name || 'Guest').trim();
    const parts = fullName.split(/\s+/);
    const firstName = parts[0] || 'Guest';
    const lastName = parts.slice(1).join(' ') || 'Guest';

    const customer: Record<string, string> = {
      email: guestEmail.trim(),
      first_name: firstName,
      last_name: lastName,
    };
    if (typeof guestPhone === 'string' && guestPhone.trim()) {
      const digits = guestPhone.replace(/\D/g, '');
      customer.phone_number = digits.startsWith('251') ? digits : `251${digits.replace(/^0+/, '')}`;
    }

    const callbackUrl = `${apiOrigin}/api/public/bookings/chapa/webhook/${resQuery}`;
    const returnUrlFull = `${safeReturnBase}${sep}chapa=success&ref=${encodeURIComponent(merchantReference)}`;

    const endpoint = cfg.version === 'v1'
      ? `${cfg.baseUrl}/transaction/initialize`
      : `${cfg.baseUrl}/payments/hosted`;

    const v1Phone = customer.phone_number
      ? `0${customer.phone_number.replace(/^251/, '').replace(/^0+/, '')}`
      : undefined;

    const payload = cfg.version === 'v1'
      ? {
          amount: chargeAmount.toFixed(2),
          currency: cfg.currency,
          email: customer.email,
          first_name: firstName,
          last_name: lastName,
          ...(v1Phone && v1Phone.length === 10 ? { phone_number: v1Phone } : {}),
          tx_ref: merchantReference,
          callback_url: callbackUrl,
          return_url: returnUrlFull,
        }
      : {
          amount: amountMinor,
          currency: cfg.currency,
          merchant_reference: merchantReference,
          customer,
          callback_url: callbackUrl,
          return_url: returnUrlFull,
          customization: {
            title: String(req.tenant?.name || 'Hotel').slice(0, 16),
            description: 'Room booking payment',
          },
          meta: {
            payment_reason: 'Hotel room booking',
          },
        };

    const headers: Record<string, string> = {
      Authorization: `Bearer ${cfg.apiKey}`,
      'Content-Type': 'application/json',
    };
    if (cfg.version === 'v2') {
      headers['Idempotency-Key'] = randomUUID();
    }

    const chapaRes = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const chapaData = await chapaRes.json().catch(() => ({}));
    if (!chapaRes.ok || chapaData?.status === 'failed') {
      console.error('Chapa initiate upstream error:', JSON.stringify({ status: chapaRes.status, version: cfg.version, endpoint, payload, data: chapaData }));
      return res.status(502).json({ error: formatChapaError(chapaData, `Failed to create Chapa checkout session (${chapaRes.status})`) });
    }

    const checkoutUrl = chapaData?.data?.checkout_url || chapaData?.checkout_url || chapaData?.data?.payment_url || chapaData?.payment_url;
    if (!checkoutUrl) {
      console.error('Chapa initiate missing checkoutUrl:', chapaData);
      return res.status(502).json({ error: 'Invalid response from Chapa checkout API' });
    }

    return res.json({ success: true, checkoutUrl, merchantReference });
  } catch (e: any) {
    console.error('Chapa initiate error:', e);
    return res.status(500).json({ error: e.message || 'Failed to initiate Chapa checkout' });
  }
});

// Verify a Chapa v2 checkout session when the guest returns to return_url
router.post('/bookings/chapa/verify', publicBookingLimiter, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const { reservationIds, guestEmail, reference } = req.body || {};
  if (!Array.isArray(reservationIds) || reservationIds.length === 0 || !reference || typeof guestEmail !== 'string') {
    return res.status(400).json({ error: 'reservationIds, guestEmail, and reference are required' });
  }

  try {
    const { data: reservations, error: fetchError } = await scopeTenant(
      supabaseAdmin
        .from('reservations')
        .select('id, property_id, total_amount, payments, notes, guest_email, status, channel, payment_status')
        .in('id', reservationIds),
      getRequestTenantId(req));

    if (fetchError) throw fetchError;
    if (!reservations || reservations.length !== reservationIds.length) {
      return res.status(404).json({ error: 'Reservations not found' });
    }
    const email = guestEmail.trim().toLowerCase();
    if (reservations.some((r: any) => String(r.guest_email || '').toLowerCase() !== email)) {
      return res.status(403).json({ error: 'Email does not match reservation' });
    }
    if (reservations.every((r: any) => r.payment_status === 'Paid')) {
      return res.json({ success: true, status: 'Confirmed', paymentStatus: 'Paid', alreadyPaid: true, roomAssignments: {} });
    }

    const cfg = await resolveChapaConfig(req, reservations[0]?.property_id);
    if (!cfg) {
      return res.status(503).json({ error: 'Chapa is not configured' });
    }

    const verification = await fetchChapaVerification(cfg, String(reference));
    if (!verification.paid) {
      return res.status(402).json({ error: `Chapa payment status is ${verification.statusText}. Please complete payment and try again.` });
    }

    const expectedMajor = await toGatewayAmount(
      Math.round(reservations.reduce((s: number, r: any) => s + (Number(r.total_amount) || 0), 0) * 100) / 100,
      verification.currency,
    );
    if (verification.amountMajor > 0 && verification.amountMajor + 0.02 < expectedMajor) {
      return res.status(400).json({ error: 'Verified Chapa amount does not match reservation total' });
    }

    const roomAssignments = await confirmPublicReservationsPayment(
      req,
      reservations,
      'Chapa',
      { gateway: 'Chapa', transactionRef: verification.chapaRef, merchantReference: String(reference) }
    );

    return res.json({ success: true, status: 'Confirmed', paymentStatus: 'Paid', roomAssignments });
  } catch (e: any) {
    console.error('Chapa verify error:', e);
    return res.status(500).json({ error: e.message || 'Chapa verification failed' });
  }
});

// Chapa server-to-server webhook — validates signature (when secret set) & re-verifies via /verify
router.post(['/bookings/chapa/webhook', '/bookings/chapa/webhook/:res'], async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const reference = String(
    req.body?.merchant_reference ||
    req.body?.chapa_reference ||
    req.body?.tx_ref ||
    req.body?.data?.merchant_reference ||
    req.body?.data?.chapa_reference ||
    ''
  ).trim();
  const resParam = typeof req.params.res === 'string' ? req.params.res : (typeof req.query.res === 'string' ? req.query.res : '');
  const reservationIds = resParam.split(',').map(s => s.trim()).filter(Boolean);

  if (!reference) {
    return res.status(400).json({ error: 'Missing payment reference' });
  }
  if (reservationIds.length === 0) {
    return res.json({ received: true, deferredToCheckoutVerify: true });
  }

  try {
    const { data: reservations } = await supabaseAdmin
      .from('reservations')
      .select('id, property_id, total_amount, payments, notes, guest_email, status, channel, payment_status')
      .in('id', reservationIds);

    if (!reservations || reservations.length === 0) {
      return res.status(404).json({ error: 'Reservations not found' });
    }
    if (reservations.every((r: any) => r.payment_status === 'Paid')) {
      return res.json({ received: true, alreadyPaid: true });
    }

    const cfg = await resolveChapaConfig(req, reservations[0]?.property_id);
    if (!cfg) return res.status(503).json({ error: 'Chapa not configured' });

    const sig = String(req.headers['x-chapa-signature'] || '').trim().toLowerCase();
    if (cfg.webhookSecret && sig) {
      const expectedSig = createHmac('sha256', cfg.webhookSecret).update(JSON.stringify(req.body || {})).digest('hex').toLowerCase();
      if (sig !== expectedSig) {
        return res.status(401).json({ error: 'Invalid Chapa webhook signature' });
      }
    }

    const verification = await fetchChapaVerification(cfg, reference);
    if (!verification.paid) {
      return res.json({ received: true, paid: false, status: verification.statusText });
    }

    await confirmPublicReservationsPayment(
      req,
      reservations,
      'Chapa',
      { gateway: 'Chapa', transactionRef: verification.chapaRef, merchantReference: reference }
    );

    return res.json({ received: true, paid: true });
  } catch (e: any) {
    console.error('Chapa webhook error:', e);
    return res.status(500).json({ error: e.message || 'Webhook processing failed' });
  }
});

// ── Unified Public Payment Gateway (Chapa / ArifPay) ─────────────────────
// Both Chapa and ArifPay support Card, Mobile Wallet, and Bank Transfer on
// their hosted checkout. This unified layer lets the frontend use one API
// while the backend selects whichever gateway is configured/preferred.
type GatewayProvider = 'chapa' | 'arifpay';
type PaymentChannelHint = 'card' | 'wallet' | 'bank';

async function resolveActivePaymentGateway(
  req: any,
  propertyId?: string | null,
  preferredProvider?: unknown,
): Promise<{
  provider: GatewayProvider | null;
  availableProviders: GatewayProvider[];
  chapaCfg: Awaited<ReturnType<typeof resolveChapaConfig>>;
  arifpayCfg: Awaited<ReturnType<typeof resolveArifpayConfig>>;
}> {
  const [chapaCfg, arifpayCfg] = await Promise.all([
    resolveChapaConfig(req, propertyId),
    resolveArifpayConfig(req, propertyId),
  ]);
  const availableProviders: GatewayProvider[] = [];
  if (chapaCfg) availableProviders.push('chapa');
  if (arifpayCfg) availableProviders.push('arifpay');

  const preferred = typeof preferredProvider === 'string' ? preferredProvider.toLowerCase().trim() : '';
  if ((preferred === 'chapa' || preferred === 'arifpay') && availableProviders.includes(preferred)) {
    return { provider: preferred, availableProviders, chapaCfg, arifpayCfg };
  }
  const envDefault = String(process.env.PUBLIC_PAYMENT_GATEWAY || '').toLowerCase().trim();
  if ((envDefault === 'chapa' || envDefault === 'arifpay') && availableProviders.includes(envDefault)) {
    return { provider: envDefault, availableProviders, chapaCfg, arifpayCfg };
  }
  return { provider: availableProviders[0] || null, availableProviders, chapaCfg, arifpayCfg };
}

router.get('/bookings/payment-gateway', async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const propertyId = isUuid(req.query.propertyId) ? String(req.query.propertyId) : null;
  const { provider, availableProviders, chapaCfg } = await resolveActivePaymentGateway(req, propertyId);
  return res.json({
    configured: provider !== null,
    provider,
    availableProviders,
    supportedChannels: ['card', 'wallet', 'bank'],
    currencies: chapaCfg?.currencies || ['ETB'],
    supportsInternational: availableProviders.includes('chapa'),
  });
});

router.post('/bookings/checkout/initiate', publicBookingLimiter, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const { reservationIds, guestEmail, guestName, guestPhone, returnUrl, paymentChannel, guestType, currency: requestedCurrency, provider: requestedProvider } = req.body || {};
  if (!Array.isArray(reservationIds) || reservationIds.length === 0 || reservationIds.length > 50 || !reservationIds.every((id: unknown) => typeof id === 'string')) {
    return res.status(400).json({ error: 'reservationIds is required' });
  }
  if (typeof guestEmail !== 'string' || !guestEmail.trim()) {
    return res.status(400).json({ error: 'guestEmail is required' });
  }

  try {
    const { data: reservations, error: fetchError } = await scopeTenant(
      supabaseAdmin
        .from('reservations')
        .select('id, property_id, room_type, total_amount, payments, notes, guest_email, guest_name, status, channel, payment_status')
        .in('id', reservationIds),
      getRequestTenantId(req));

    if (fetchError) throw fetchError;
    if (!reservations || reservations.length !== reservationIds.length) {
      return res.status(404).json({ error: 'Reservations not found' });
    }
    const email = guestEmail.trim().toLowerCase();
    if (reservations.some((r: any) => String(r.guest_email || '').toLowerCase() !== email)) {
      return res.status(403).json({ error: 'Email does not match reservation' });
    }
    if (reservations.some((r: any) => r.channel !== 'Direct Website')) {
      return res.status(403).json({ error: 'Reservation is not payable online' });
    }
    if (reservations.every((r: any) => r.payment_status === 'Paid')) {
      return res.json({ success: true, alreadyPaid: true });
    }
    if (reservations.some((r: any) => !['Waitlisted', 'Pending', 'Reserved'].includes(r.status))) {
      return res.status(409).json({ error: 'Reservation can no longer be paid online' });
    }

    const effectiveProviderHint = requestedProvider || (guestType === 'international' ? 'chapa' : undefined);
    const { provider, chapaCfg, arifpayCfg } = await resolveActivePaymentGateway(req, reservations[0]?.property_id, effectiveProviderHint);
    if (!provider) {
      return res.status(503).json({
        error: 'Online payment gateway is not configured yet. Please configure Chapa or ArifPay in Admin → Payment Gateways, or use Manual Bank Transfer.',
        code: 'GATEWAY_NOT_CONFIGURED',
      });
    }

    const totalAmount = Math.round(reservations.reduce((s: number, r: any) => s + (Number(r.total_amount) || 0), 0) * 100) / 100;
    if (totalAmount <= 0) {
      return res.status(400).json({ error: 'Invalid reservation total amount' });
    }

    const apiOrigin = getPublicApiOrigin(req);
    const safeReturnBase = (typeof returnUrl === 'string' && returnUrl.startsWith('http'))
      ? returnUrl.split('?')[0]
      : `${apiOrigin}/public-portal`;
    const sep = safeReturnBase.includes('?') ? '&' : '?';
    const resQuery = encodeURIComponent(reservationIds.join(','));

    if (provider === 'chapa' && chapaCfg) {
      const merchantReference = `CH-${randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase()}`;
      const fullName = String(guestName || reservations[0]?.guest_name || 'Guest').trim();
      const parts = fullName.split(/\s+/);
      const firstName = parts[0] || 'Guest';
      const lastName = parts.slice(1).join(' ') || 'Guest';

      const customer: Record<string, string> = { email: guestEmail.trim(), first_name: firstName, last_name: lastName };
      if (typeof guestPhone === 'string' && guestPhone.trim()) {
        const digits = guestPhone.replace(/\D/g, '');
        if (guestType === 'international') {
          if (digits.length >= 7) customer.phone_number = digits;
        } else {
          customer.phone_number = digits.startsWith('251') ? digits : `251${digits.replace(/^0+/, '')}`;
        }
      }

      // Public bookings always settle in ETB — base-currency (USD) totals are
      // converted via the system exchange rate in toGatewayAmount. USD is only
      // used when this gateway has no ETB configured.
      const desiredCurrency = typeof requestedCurrency === 'string' ? requestedCurrency.trim().toUpperCase() : '';
      const chapaCurrency = chapaCfg.currencies.includes('ETB')
        ? 'ETB'
        : (desiredCurrency && chapaCfg.currencies.includes(desiredCurrency) ? desiredCurrency : chapaCfg.currency);
      const chargeAmount = await toGatewayAmount(totalAmount, chapaCurrency);
      const amountMinor = Math.round(chargeAmount * 100);

      const callbackUrl = `${apiOrigin}/api/public/bookings/chapa/webhook/${resQuery}`;
      const returnUrlFull = `${safeReturnBase}${sep}chapa=success&ref=${encodeURIComponent(merchantReference)}`;
      const endpoint = chapaCfg.version === 'v1' ? `${chapaCfg.baseUrl}/transaction/initialize` : `${chapaCfg.baseUrl}/payments/hosted`;
      const v1Phone = customer.phone_number && guestType !== 'international'
        ? `0${customer.phone_number.replace(/^251/, '').replace(/^0+/, '')}`
        : undefined;

      const payload = chapaCfg.version === 'v1'
        ? {
            amount: chargeAmount.toFixed(2),
            currency: chapaCurrency,
            email: customer.email,
            first_name: firstName,
            last_name: lastName,
            ...(v1Phone && v1Phone.length === 10 ? { phone_number: v1Phone } : {}),
            tx_ref: merchantReference,
            callback_url: callbackUrl,
            return_url: returnUrlFull,
            customization: {
              title: String(req.tenant?.name || 'Hotel').slice(0, 16),
              description: 'Room booking payment',
            },
            meta: {
              payment_reason: 'Hotel room booking',
            },
          }
        : {
            amount: amountMinor,
            currency: chapaCurrency,
            merchant_reference: merchantReference,
            customer,
            callback_url: callbackUrl,
            return_url: returnUrlFull,
            customization: {
              title: String(req.tenant?.name || 'Hotel').slice(0, 16),
              description: 'Room booking payment',
            },
            meta: {
              payment_reason: 'Hotel room booking',
            },
          };

      const headers: Record<string, string> = {
        Authorization: `Bearer ${chapaCfg.apiKey}`,
        'Content-Type': 'application/json',
      };
      if (chapaCfg.version === 'v2') headers['Idempotency-Key'] = randomUUID();

      const chapaRes = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(payload) });
      const chapaData = await chapaRes.json().catch(() => ({}));
      if (!chapaRes.ok || chapaData?.status === 'failed') {
        return res.status(502).json({ error: formatChapaError(chapaData, `Failed to create Chapa checkout session (${chapaRes.status})`) });
      }
      const checkoutUrl = chapaData?.data?.checkout_url || chapaData?.checkout_url || chapaData?.data?.payment_url || chapaData?.payment_url;
      if (!checkoutUrl) {
        return res.status(502).json({ error: 'Invalid response from Chapa checkout API' });
      }
      return res.json({ success: true, provider: 'chapa', checkoutUrl, reference: merchantReference });
    }

    if (provider === 'arifpay' && arifpayCfg) {
      const channelHint: PaymentChannelHint | undefined =
        paymentChannel === 'card' || paymentChannel === 'wallet' || paymentChannel === 'bank' ? paymentChannel : undefined;
      const methodsByChannel: Record<PaymentChannelHint, string[]> = {
        card: ['CARD'],
        wallet: ['TELEBIRR'],
        bank: ['CBE', 'AWASH'],
      };
      const payload: Record<string, any> = {
        cancelUrl: `${safeReturnBase}${sep}arifpay=cancel&res=${resQuery}`,
        errorUrl: `${safeReturnBase}${sep}arifpay=error&res=${resQuery}`,
        successUrl: `${safeReturnBase}${sep}arifpay=success&res=${resQuery}`,
        notifyUrl: `${apiOrigin}/api/public/bookings/arifpay/webhook?res=${resQuery}`,
        expireDate: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
        nonce: randomUUID(),
        paymentMethods: channelHint ? methodsByChannel[channelHint] : ['TELEBIRR', 'CBE', 'AWASH', 'CARD'],
        items: [
          {
            name: `Hotel Reservation (${reservationIds[0]}${reservationIds.length > 1 ? ` +${reservationIds.length - 1}` : ''})`,
            price: await toGatewayAmount(totalAmount, 'ETB'),
            quantity: 1,
          },
        ],
        email: guestEmail.trim(),
      };
      if (typeof guestPhone === 'string' && guestPhone.trim()) {
        payload.phone = guestPhone.trim();
      }

      const apRes = await fetch(`${arifpayCfg.baseUrl}/api/checkout/session`, {
        method: 'POST',
        headers: { 'x-arifpay-key': arifpayCfg.apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const apData = await apRes.json().catch(() => ({}));
      if (!apRes.ok || apData?.error) {
        const errMsg = (typeof apData?.error === 'string' ? apData.error : null) || apData?.msg || apData?.message || 'Failed to create ArifPay checkout session';
        return res.status(502).json({ error: errMsg });
      }
      const sessionId = apData?.data?.sessionId || apData?.sessionId;
      const paymentUrl = apData?.data?.paymentUrl || apData?.paymentUrl;
      if (!sessionId || !paymentUrl) {
        return res.status(502).json({ error: 'Invalid response from ArifPay checkout API' });
      }
      return res.json({ success: true, provider: 'arifpay', checkoutUrl: paymentUrl, reference: sessionId });
    }

    return res.status(503).json({ error: 'Payment gateway unavailable' });
  } catch (e: any) {
    console.error('Unified checkout initiate error:', e);
    return res.status(500).json({ error: e.message || 'Failed to initiate checkout' });
  }
});

router.post('/bookings/checkout/verify', publicBookingLimiter, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const { provider, reservationIds, guestEmail, reference } = req.body || {};
  if ((provider !== 'chapa' && provider !== 'arifpay') || !Array.isArray(reservationIds) || reservationIds.length === 0 || !reference || typeof guestEmail !== 'string') {
    return res.status(400).json({ error: 'provider, reservationIds, guestEmail, and reference are required' });
  }

  try {
    const { data: reservations, error: fetchError } = await scopeTenant(
      supabaseAdmin
        .from('reservations')
        .select('id, property_id, total_amount, payments, notes, guest_email, status, channel, payment_status')
        .in('id', reservationIds),
      getRequestTenantId(req));

    if (fetchError) throw fetchError;
    if (!reservations || reservations.length !== reservationIds.length) {
      return res.status(404).json({ error: 'Reservations not found' });
    }
    const email = guestEmail.trim().toLowerCase();
    if (reservations.some((r: any) => String(r.guest_email || '').toLowerCase() !== email)) {
      return res.status(403).json({ error: 'Email does not match reservation' });
    }
    if (reservations.every((r: any) => r.payment_status === 'Paid')) {
      return res.json({ success: true, status: 'Confirmed', paymentStatus: 'Paid', alreadyPaid: true, roomAssignments: {} });
    }

    if (provider === 'chapa') {
      const cfg = await resolveChapaConfig(req, reservations[0]?.property_id);
      if (!cfg) return res.status(503).json({ error: 'Chapa is not configured' });
      const verification = await fetchChapaVerification(cfg, String(reference));
      if (!verification.paid) {
        return res.status(402).json({ error: `Chapa payment status is ${verification.statusText}. Please complete payment and try again.` });
      }
      const expectedMajor = await toGatewayAmount(
        Math.round(reservations.reduce((s: number, r: any) => s + (Number(r.total_amount) || 0), 0) * 100) / 100,
        verification.currency,
      );
      if (verification.amountMajor > 0 && verification.amountMajor + 0.02 < expectedMajor) {
        return res.status(400).json({ error: 'Verified Chapa amount does not match reservation total' });
      }
      const roomAssignments = await confirmPublicReservationsPayment(
        req,
        reservations,
        'Chapa',
        { gateway: 'Chapa', transactionRef: verification.chapaRef, merchantReference: String(reference) },
      );
      return res.json({ success: true, status: 'Confirmed', paymentStatus: 'Paid', provider: 'chapa', roomAssignments });
    }

    const cfg = await resolveArifpayConfig(req, reservations[0]?.property_id);
    if (!cfg) return res.status(503).json({ error: 'ArifPay is not configured' });
    const session = await fetchArifpaySession(cfg.baseUrl, cfg.apiKey, String(reference));
    if (!session.paid) {
      return res.status(402).json({ error: `ArifPay payment status is ${session.statusText}. Please complete payment and try again.` });
    }
    const roomAssignments = await confirmPublicReservationsPayment(
      req,
      reservations,
      'Arifpay',
      { gateway: 'Arifpay', transactionRef: String(reference) },
    );
    return res.json({ success: true, status: 'Confirmed', paymentStatus: 'Paid', provider: 'arifpay', roomAssignments });
  } catch (e: any) {
    console.error('Unified checkout verify error:', e);
    return res.status(500).json({ error: e.message || 'Payment verification failed' });
  }
});

// ── Payment-first booking flow ─────────────────────────────────────────────
async function validateAndPricePublicBooking(req: any, bookingDetails: any, fallbackEmail?: string) {
  const {
    checkIn, checkOut, guestName, guestPhone, guestNationality,
    packageIds, guestServiceIds, specialRequests, items,
    airportShuttleRequests, groupName, primaryContact,
    operator_id, voucher_code, ratePlanId,
  } = bookingDetails || {};

  const effectiveGuestName = String(guestName || primaryContact || '').trim();
  const effectiveEmail = String(bookingDetails?.guestEmail || fallbackEmail || '').trim();
  if (!checkIn || !checkOut || !effectiveGuestName || !effectiveEmail || !Array.isArray(items) || items.length === 0) {
    return { ok: false as const, status: 400, error: 'Booking details incomplete' };
  }

  const tid = getRequestTenantId(req);
  const propIds = await getTenantPropertyIds(req);
  const roomTypeIds = await getTenantRoomTypeIds(req);

  const allotmentsQ = operator_id
    ? supabaseAdmin!.from('allotments').select('*').eq('operator_id', operator_id).gte('stay_date', checkIn).lt('stay_date', checkOut).eq('is_released', false)
    : null;
  if (allotmentsQ && roomTypeIds !== null) {
    allotmentsQ.in('room_type_id', roomTypeIds.length ? roomTypeIds : ['00000000-0000-0000-0000-000000000000']);
  }

  const roomsQ = roomTypeIds !== null
    ? supabaseAdmin!.from('rooms').select('*').in('room_type_id', roomTypeIds.length ? roomTypeIds : ['00000000-0000-0000-0000-000000000000'])
    : supabaseAdmin!.from('rooms').select('*');
  const reservationsQ = roomTypeIds !== null
    ? supabaseAdmin!.from('reservations').select('*').in('room_type_id', roomTypeIds.length ? roomTypeIds : ['00000000-0000-0000-0000-000000000000']).lt('check_in_date', checkOut).gt('check_out_date', checkIn)
    : supabaseAdmin!.from('reservations').select('*').lt('check_in_date', checkOut).gt('check_out_date', checkIn);

  const [{ data: roomTypes }, { data: rooms }, { data: existingReservations }, { data: packages }, { data: guestServices }, { data: allotments }, { data: seasons }, { data: ratePlans }, { data: rateOverrideRows }] = await Promise.all([
    scopeProperty(supabaseAdmin!.from('room_types').select('*'), propIds),
    roomsQ,
    reservationsQ,
    scopeTenant(supabaseAdmin!.from('packages').select('*'), tid),
    scopeTenant(supabaseAdmin!.from('guest_services').select('*'), tid),
    allotmentsQ ? allotmentsQ : Promise.resolve({ data: [] }),
    scopeTenant(supabaseAdmin!.from('seasons').select('*'), tid),
    scopeTenant(supabaseAdmin!.from('rate_plans').select('*'), tid),
    scopeProperty(supabaseAdmin!.from('rms_daily_rate_overrides').select('room_type_id, rate_date, rate, property_id').gte('rate_date', checkIn).lt('rate_date', checkOut), propIds, { allowNull: true }).then(r => r, () => ({ data: [] })),
  ]);

  const rateOverrides = buildRateOverrideMap(rateOverrideRows as RateOverrideRow[] | undefined);
  const roomTypesList = roomTypes || [];
  const roomsList = rooms || [];
  const reservationsList = existingReservations || [];
  const allotmentsList = allotments || [];
  const settings = await getGlobalSettings();
  const centralTax = await getTaxRates({ appliesTo: 'rooms' });
  const taxPercent = centralTax.vat ?? ((settings as any)?.tax_percent || 0);
  const serviceChargePercent = centralTax.serviceCharge ?? ((settings as any)?.service_charge_percent || 0);
  const feeComponents = ((settings as any)?.fee_components || []) as FeeComponent[];
  const nights = Math.max(1, Math.ceil((new Date(checkOut).getTime() - new Date(checkIn).getTime()) / (1000 * 60 * 60 * 24)));

  const season = getSeasonMultiplier(checkIn, (seasons || []) as SeasonRow[]);
  const ratePlan = getRatePlanModifier(ratePlanId, (ratePlans || []) as RatePlanRow[]);
  const packageIdsList: string[] = Array.isArray(packageIds) ? packageIds : (packageIds ? [packageIds] : []);
  const guestServiceIdsList: string[] = Array.isArray(guestServiceIds) ? guestServiceIds : (guestServiceIds ? [guestServiceIds] : []);

  const allotmentAvailability = new Map<string, Map<string, number>>();
  if (operator_id && allotmentsList.length > 0) {
    for (const allotment of allotmentsList) {
      const key = `${allotment.room_type_id}`;
      if (!allotmentAvailability.has(key)) allotmentAvailability.set(key, new Map());
      const available = (allotment.blocked_qty || 0) - (allotment.picked_up_qty || 0);
      allotmentAvailability.get(key)!.set(allotment.stay_date, available);
    }
  }

  const enrichedItems = [];
  let roomSubtotal = 0;
  for (const item of items) {
    const roomTypeId = item.roomType;
    const roomType = roomTypesList.find((rt: any) => rt.id === roomTypeId);
    if (!roomType) {
      return { ok: false as const, status: 400, error: `Room type ${roomTypeId} not found` };
    }
    const qty = Math.max(1, Number(item.quantity) || 1);
    const stayBase = avgNightlyBase(roomTypeId, Number(roomType.base_price) || 0, checkIn, checkOut, rateOverrides);
    const rate = getEffectiveNightlyRate(stayBase, season.multiplier, ratePlan.modifier);

    if (operator_id && allotmentAvailability.has(roomTypeId)) {
      const dateMap = allotmentAvailability.get(roomTypeId)!;
      let minAllotmentAvailable = Infinity;
      const currentDate = new Date(checkIn);
      while (currentDate < new Date(checkOut)) {
        const dateStr = currentDate.toISOString().split('T')[0];
        minAllotmentAvailable = Math.min(minAllotmentAvailable, dateMap.get(dateStr) || 0);
        currentDate.setDate(currentDate.getDate() + 1);
      }
      if (minAllotmentAvailable < qty) {
        return { ok: false as const, status: 409, error: `Only ${minAllotmentAvailable} ${roomType.name} room${minAllotmentAvailable === 1 ? '' : 's'} available in operator allotment for selected dates` };
      }
    } else {
      const availability = getTypeAvailability(roomTypeId, checkIn, checkOut, roomsList, reservationsList, undefined, qty);
      if (!availability.can_book) {
        return { ok: false as const, status: 409, error: `Only ${availability.available} ${roomType.name} room${availability.available === 1 ? '' : 's'} available for selected dates` };
      }
    }

    const itemRoomTotal = rate * nights * qty;
    roomSubtotal += itemRoomTotal;
    const occupancies = Array.isArray(item.occupancies) && item.occupancies.length > 0
      ? item.occupancies.map((o: any) => ({ adults: Number(o.adults) || 1, children: Number(o.children) || 0 }))
      : Array.from({ length: qty }, () => ({ adults: Number(item.adults) || 1, children: Number(item.children) || 0 }));
    enrichedItems.push({ roomTypeId, roomTypeName: roomType.name, propertyId: roomType.property_id || null, qty, rate, itemRoomTotal, adults: Number(item.adults) || 1, children: Number(item.children) || 0, occupancies });
  }

  const distinctProperties = new Set(enrichedItems.map(i => i.propertyId).filter(Boolean));
  if (distinctProperties.size > 1) {
    return { ok: false as const, status: 400, error: 'All rooms in a single booking must belong to the same property.' };
  }

  let packageTotal = 0;
  for (const pid of packageIdsList) {
    const pkg = (packages || []).find((p: any) => p.id === pid);
    if (pkg) packageTotal += Number(pkg.price) * (pkg.charge_frequency === 'daily' ? nights : 1);
  }

  const shuttleRequestsList = Array.isArray(airportShuttleRequests) ? airportShuttleRequests : [];
  const shuttleQuantity = shuttleRequestsList.reduce((sum, r) => sum + (Number(r.quantity) || 0), 0);

  let guestServicesTotal = 0;
  let shuttleServiceCounted = false;
  for (const gsid of guestServiceIdsList) {
    const gs = (guestServices || []).find((g: any) => g.id === gsid);
    if (gs) {
      const isShuttle = (gs.name || '').toLowerCase().includes('airport') || (gs.name || '').toLowerCase().includes('shuttle');
      if (isShuttle) {
        if (!shuttleServiceCounted) {
          guestServicesTotal += Number(gs.price) * Math.max(1, shuttleQuantity);
          shuttleServiceCounted = true;
        }
      } else {
        guestServicesTotal += Number(gs.price);
      }
    }
  }

  const subtotal = roomSubtotal + packageTotal + guestServicesTotal;
  const fees = computeFees(subtotal, feeComponents, taxPercent, serviceChargePercent);
  const tax = fees.tax;
  const serviceCharge = fees.serviceCharge;
  const additionalFees = fees.additionalFees;

  let voucherDiscountAmount = 0;
  let voucherNo: string | null = null;
  if (voucher_code) {
    const vc = await checkVoucher(voucher_code);
    if (!vc.ok) return { ok: false as const, status: vc.status, error: vc.error };
    voucherNo = vc.voucher.voucher_no;
    voucherDiscountAmount = Math.min(vc.discount, subtotal + tax + serviceCharge + additionalFees);
  }
  const totalAmount = Math.round((subtotal + tax + serviceCharge + additionalFees - voucherDiscountAmount) * 100) / 100;

  const totalRoomCount = enrichedItems.reduce((sum, item) => sum + item.qty, 0);
  const isGroupBooking = totalRoomCount > 1;

  const bookingRules = await evaluateBusinessRules('booking', {
    booking: { nights, total: totalAmount, rooms: totalRoomCount, channel: 'public', groupBooking: isGroupBooking, checkIn, checkOut },
  });
  if (bookingRules.blocked.length) {
    return { ok: false as const, status: 422, error: bookingRules.blocked.join('; ') };
  }

  return {
    ok: true as const,
    tid,
    settings,
    checkIn: String(checkIn),
    checkOut: String(checkOut),
    effectiveGuestName,
    effectiveEmail,
    guestPhone: String(guestPhone || ''),
    guestNationality: String(guestNationality || ''),
    specialRequests: String(specialRequests || ''),
    groupName: groupName || null,
    operator_id: operator_id && typeof operator_id === 'string' ? operator_id : null,
    propertyId: enrichedItems[0]?.propertyId || null,
    roomTypesList,
    guestServices: guestServices || [],
    allotmentsList,
    allotmentAvailability,
    enrichedItems,
    packageIdsList,
    guestServiceIdsList,
    shuttleRequestsList,
    packageTotal,
    guestServicesTotal,
    taxPercent,
    serviceChargePercent,
    tax,
    serviceCharge,
    additionalFees,
    voucherNo,
    voucherDiscountAmount,
    totalAmount,
    nights,
    totalRoomCount,
    isGroupBooking,
  };
}

// Initiate payment for a booking that doesn't exist yet (payment before booking)
router.post('/bookings/checkout/initiate-with-amount', publicPaymentInitiateLimiter, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const { amount, guestEmail, guestName, guestPhone, returnUrl, paymentChannel, guestType, currency: requestedCurrency, provider: requestedProvider, roomTypeId, bookingDetails } = req.body || {};
  if (typeof guestEmail !== 'string' || !guestEmail.trim()) {
    return res.status(400).json({ error: 'guestEmail is required' });
  }

  try {
    let propertyId: string | null = req.body?.propertyId || null;
    let computedTotal = typeof amount === 'number' ? Math.round(amount * 100) / 100 : 0;

    // When bookingDetails are supplied, verify availability & compute authoritative server total BEFORE charging
    if (bookingDetails && Array.isArray(bookingDetails.items) && bookingDetails.items.length > 0) {
      const priced = await validateAndPricePublicBooking(req, bookingDetails, guestEmail);
      if (!priced.ok) {
        return res.status(priced.status).json({ error: priced.error });
      }
      propertyId = propertyId || priced.propertyId;
      computedTotal = priced.totalAmount;
    } else if (!propertyId && roomTypeId) {
      const { data: roomType } = await supabaseAdmin.from('room_types').select('property_id').eq('id', roomTypeId).maybeSingle();
      propertyId = roomType?.property_id || null;
    }

    if (typeof computedTotal !== 'number' || computedTotal <= 0) {
      return res.status(400).json({ error: 'Total booking amount must be greater than zero' });
    }

    const effectiveProviderHint = requestedProvider || (guestType === 'international' ? 'chapa' : undefined);
    const { provider, chapaCfg, arifpayCfg } = await resolveActivePaymentGateway(req, propertyId, effectiveProviderHint);
    if (!provider) {
      return res.status(503).json({
        error: 'Online payment gateway is not configured yet. Please configure Chapa or ArifPay in Admin → Payment Gateways.',
        code: 'GATEWAY_NOT_CONFIGURED',
      });
    }
    if (provider === 'chapa' && chapaCfg?.invalidKeyReason) {
      return res.status(400).json({ error: chapaCfg.invalidKeyReason, code: 'INVALID_GATEWAY_KEY' });
    }

    const totalAmount = computedTotal;
    const apiOrigin = getPublicApiOrigin(req);
    const safeReturnBase = (typeof returnUrl === 'string' && returnUrl.startsWith('http'))
      ? returnUrl.split('?')[0]
      : `${apiOrigin}/public-portal`;
    const sep = safeReturnBase.includes('?') ? '&' : '?';

    if (provider === 'chapa' && chapaCfg) {
      const merchantReference = `CH-${randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase()}`;
      const fullName = String(guestName || 'Guest').trim();
      const parts = fullName.split(/\s+/);
      const firstName = parts[0] || 'Guest';
      const lastName = parts.slice(1).join(' ') || 'Guest';

      const customer: Record<string, string> = { email: guestEmail.trim(), first_name: firstName, last_name: lastName };
      if (typeof guestPhone === 'string' && guestPhone.trim()) {
        const digits = guestPhone.replace(/\D/g, '');
        if (guestType === 'international') {
          if (digits.length >= 7) customer.phone_number = digits;
        } else {
          customer.phone_number = digits.startsWith('251') ? digits : `251${digits.replace(/^0+/, '')}`;
        }
      }

      // Public bookings always settle in ETB — base-currency (USD) totals are
      // converted via the system exchange rate in toGatewayAmount. USD is only
      // used when this gateway has no ETB configured.
      const desiredCurrency = typeof requestedCurrency === 'string' ? requestedCurrency.trim().toUpperCase() : '';
      const chapaCurrency = chapaCfg.currencies.includes('ETB')
        ? 'ETB'
        : (desiredCurrency && chapaCfg.currencies.includes(desiredCurrency) ? desiredCurrency : chapaCfg.currency);
      const chargeAmount = await toGatewayAmount(totalAmount, chapaCurrency);
      const amountMinor = Math.round(chargeAmount * 100);

      const callbackUrl = `${apiOrigin}/api/public/bookings/chapa/webhook/`;
      const returnUrlFull = `${safeReturnBase}${sep}chapa=success&ref=${encodeURIComponent(merchantReference)}`;
      const endpoint = chapaCfg.version === 'v1' ? `${chapaCfg.baseUrl}/transaction/initialize` : `${chapaCfg.baseUrl}/payments/hosted`;
      const v1Phone = customer.phone_number && guestType !== 'international'
        ? `0${customer.phone_number.replace(/^251/, '').replace(/^0+/, '')}`
        : undefined;

      const payload: Record<string, any> = chapaCfg.version === 'v1'
        ? {
            amount: chargeAmount.toFixed(2),
            currency: chapaCurrency,
            email: customer.email,
            first_name: firstName,
            last_name: lastName,
            ...(v1Phone && v1Phone.length === 10 ? { phone_number: v1Phone } : {}),
            tx_ref: merchantReference,
            callback_url: callbackUrl,
            return_url: returnUrlFull,
            customization: {
              title: String(req.tenant?.name || 'Hotel').slice(0, 16),
              description: 'Room booking payment',
            },
            meta: {
              payment_reason: 'Hotel room booking',
            },
          }
        : {
            amount: amountMinor,
            currency: chapaCurrency,
            merchant_reference: merchantReference,
            customer,
            callback_url: callbackUrl,
            return_url: returnUrlFull,
            customization: {
              title: String(req.tenant?.name || 'Hotel').slice(0, 16),
              description: 'Room booking payment',
            },
            meta: {
              payment_reason: 'Hotel room booking',
            },
          };

      const headers: Record<string, string> = {
        Authorization: `Bearer ${chapaCfg.apiKey}`,
        'Content-Type': 'application/json',
      };
      if (chapaCfg.version === 'v2') headers['Idempotency-Key'] = randomUUID();

      let chapaRes: Awaited<ReturnType<typeof fetch>>;
      try {
        chapaRes = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(payload) });
      } catch (fetchErr: any) {
        console.error('Chapa fetch error:', fetchErr);
        return res.status(502).json({ error: `Failed to connect to Chapa: ${fetchErr.message}` });
      }
      const chapaData = await chapaRes.json().catch(() => ({}));
      if (!chapaRes.ok || chapaData?.status === 'failed') {
        console.error('Chapa initiate upstream error:', JSON.stringify({ status: chapaRes.status, version: chapaCfg.version, endpoint, data: chapaData }));
        return res.status(502).json({ error: formatChapaError(chapaData, `Failed to create Chapa checkout session (${chapaRes.status})`) });
      }
      const checkoutUrl = chapaData?.data?.checkout_url || chapaData?.checkout_url || chapaData?.data?.payment_url || chapaData?.payment_url;
      if (!checkoutUrl) {
        console.error('Chapa initiate missing checkoutUrl:', chapaData);
        return res.status(502).json({ error: 'Invalid response from Chapa checkout API' });
      }
      return res.json({ success: true, provider: 'chapa', checkoutUrl, reference: merchantReference, amount: chargeAmount, currency: chapaCurrency });
    }

    if (provider === 'arifpay' && arifpayCfg) {
      const channelHint: PaymentChannelHint | undefined =
        paymentChannel === 'card' || paymentChannel === 'wallet' || paymentChannel === 'bank' ? paymentChannel : undefined;
      const methodsByChannel: Record<PaymentChannelHint, string[]> = {
        card: ['CARD'],
        wallet: ['TELEBIRR'],
        bank: ['CBE', 'AWASH'],
      };
      const payload: Record<string, any> = {
        cancelUrl: `${safeReturnBase}${sep}arifpay=cancel`,
        errorUrl: `${safeReturnBase}${sep}arifpay=error`,
        successUrl: `${safeReturnBase}${sep}arifpay=success&ref=${encodeURIComponent(`PENDING-${randomUUID()}`)}`,
        notifyUrl: `${apiOrigin}/api/public/bookings/arifpay/webhook`,
        expireDate: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
        nonce: randomUUID(),
        paymentMethods: channelHint ? methodsByChannel[channelHint] : ['TELEBIRR', 'CBE', 'AWASH', 'CARD'],
        items: [
          {
            name: `Hotel Reservation (${guestName || 'Guest'})`,
            price: await toGatewayAmount(totalAmount, 'ETB'),
            quantity: 1,
          },
        ],
        email: guestEmail.trim(),
      };
      if (typeof guestPhone === 'string' && guestPhone.trim()) {
        payload.phone = guestPhone.trim();
      }

      const apRes = await fetch(`${arifpayCfg.baseUrl}/api/checkout/session`, {
        method: 'POST',
        headers: { 'x-arifpay-key': arifpayCfg.apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const apData = await apRes.json().catch(() => ({}));
      if (!apRes.ok || apData?.error) {
        const errMsg = (typeof apData?.error === 'string' ? apData.error : null) || apData?.msg || apData?.message || 'Failed to create ArifPay checkout session';
        return res.status(502).json({ error: errMsg });
      }
      const session_id = apData?.data?.sessionId || apData?.sessionId;
      const paymentUrl = apData?.data?.paymentUrl || apData?.paymentUrl;
      if (!session_id || !paymentUrl) {
        return res.status(502).json({ error: 'Invalid response from ArifPay checkout API' });
      }
      return res.json({ success: true, provider: 'arifpay', checkoutUrl: paymentUrl, reference: session_id, amount: payload.items[0].price, currency: 'ETB' });
    }

    return res.status(503).json({ error: 'Payment gateway unavailable' });
  } catch (e: any) {
    console.error('Initiate with amount error:', e);
    return res.status(500).json({ error: e.message || 'Failed to initiate checkout' });
  }
});

// Verify payment and create booking (payment-first flow)
router.post('/bookings/checkout/verify-and-create', publicPaymentVerifyLimiter, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const { provider, reference, guestEmail, bookingDetails } = req.body || {};
  if ((provider !== 'chapa' && provider !== 'arifpay') || !reference || typeof guestEmail !== 'string' || !bookingDetails) {
    return res.status(400).json({ error: 'provider, reference, guestEmail, and bookingDetails are required' });
  }

  try {
    const refStr = String(reference).trim();
    const idempotencyKey = `payment-first::${provider}::${refStr}`;

    // Idempotency fast-path: if polling or redirect already created the reservation for this payment ref, return it immediately
    const { data: existingByKey } = await scopeTenant(
      supabaseAdmin
        .from('reservations')
        .select('id, total_amount, booking_group_id, room_number')
        .eq('idempotency_key', idempotencyKey),
      getRequestTenantId(req),
    );
    if (existingByKey && existingByKey.length > 0) {
      const existingIds = existingByKey.map((r: any) => r.id);
      const existingGroup = existingByKey[0]?.booking_group_id || null;
      const existingTotal = Math.round(existingByKey.reduce((s: number, r: any) => s + (Number(r.total_amount) || 0), 0) * 100) / 100;
      const existingRooms: Record<string, string> = {};
      for (const r of existingByKey) {
        if (r.room_number) existingRooms[r.id] = r.room_number;
      }
      return res.json({
        success: true,
        status: 'Confirmed',
        paymentStatus: 'Paid',
        provider,
        reservationIds: existingIds,
        totalAmount: existingTotal,
        isGroupBooking: existingIds.length > 1 || Boolean(existingGroup),
        groupBookingId: existingGroup,
        roomAssignments: existingRooms,
        idempotent: true,
      });
    }

    // Resolve propertyId from bookingDetails or first room type
    let propertyId = bookingDetails.propertyId || null;
    if (!propertyId && bookingDetails.items?.length > 0) {
      const roomTypeId = bookingDetails.items[0].roomType;
      const { data: roomType } = await supabaseAdmin.from('room_types').select('property_id').eq('id', roomTypeId).maybeSingle();
      propertyId = roomType?.property_id || null;
    }

    // Verify payment with the gateway
    let paymentVerified = false;
    let amountVerified = 0;
    let paymentDetails: Record<string, string> = {};
    const paymentMethodLabel = provider === 'chapa' ? 'Chapa' : 'Arifpay';

    if (provider === 'chapa') {
      const cfg = await resolveChapaConfig(req, propertyId);
      if (!cfg) return res.status(503).json({ error: 'Chapa is not configured' });
      if (cfg.invalidKeyReason) return res.status(400).json({ error: cfg.invalidKeyReason });
      const verification = await fetchChapaVerification(cfg, refStr);
      if (!verification.paid) {
        return res.status(402).json({ error: `Chapa payment status is ${verification.statusText}. Please complete payment and try again.` });
      }
      paymentVerified = true;
      amountVerified = verification.amountMajor;
      paymentDetails = { gateway: 'Chapa', transactionRef: verification.chapaRef, merchantReference: refStr, currency: verification.currency };
    } else if (provider === 'arifpay') {
      const cfg = await resolveArifpayConfig(req, propertyId);
      if (!cfg) return res.status(503).json({ error: 'ArifPay is not configured' });
      const session = await fetchArifpaySession(cfg.baseUrl, cfg.apiKey, refStr);
      if (!session.paid) {
        return res.status(402).json({ error: `ArifPay payment status is ${session.statusText}. Please complete payment and try again.` });
      }
      paymentVerified = true;
      const rawSessionAmt = Number(session.raw?.data?.transaction?.amount ?? session.raw?.data?.totalAmount ?? session.raw?.amount ?? 0);
      amountVerified = rawSessionAmt > 0 ? rawSessionAmt : 0;
      const txId = String(session.raw?.data?.transaction?.transactionId || session.raw?.transactionId || refStr);
      paymentDetails = { gateway: 'Arifpay', sessionId: refStr, transactionRef: txId };
    }

    if (!paymentVerified) {
      return res.status(402).json({ error: 'Payment verification failed' });
    }

    const priced = await validateAndPricePublicBooking(req, bookingDetails, guestEmail);
    if (!priced.ok) {
      return res.status(priced.status).json({ error: priced.error });
    }

    const {
      tid, settings, checkIn, checkOut, effectiveGuestName, effectiveEmail,
      guestPhone, guestNationality, specialRequests, groupName, operator_id,
      roomTypesList, guestServices, allotmentsList, allotmentAvailability,
      enrichedItems, packageIdsList, guestServiceIdsList, shuttleRequestsList,
      packageTotal, guestServicesTotal, taxPercent, serviceChargePercent,
      tax, serviceCharge, additionalFees, voucherNo, voucherDiscountAmount,
      totalAmount, nights, totalRoomCount, isGroupBooking,
    } = priced;

    // Verify the paid amount matches the computed total (with small rounding tolerance)
    if (amountVerified > 0 && Math.abs(amountVerified - totalAmount) > 5) {
      return res.status(400).json({ error: `Paid amount (${amountVerified}) does not match booking total (${totalAmount})` });
    }

    const rpcPayload = {
      p_idempotency_key:   idempotencyKey,
      p_guest_name:        effectiveGuestName,
      p_guest_email:       effectiveEmail,
      p_guest_phone:       guestPhone,
      p_guest_nationality: guestNationality,
      p_special_requests:  specialRequests,
      p_check_in:          checkIn,
      p_check_out:         checkOut,
      p_items:             enrichedItems.map(i => ({
        roomTypeName: i.roomTypeName,
        roomTypeId:   i.roomTypeId,
        propertyId:   i.propertyId,
        qty:          i.qty,
        rate:         i.rate,
        adults:       i.adults,
        children:     i.children,
        occupancies:  i.occupancies,
      })),
      p_package_ids:       packageIdsList,
      p_guest_service_ids: guestServiceIdsList,
      p_package_total:     packageTotal,
      p_guest_svc_total:   guestServicesTotal,
      p_tax_percent:       taxPercent,
      p_svc_charge_pct:    serviceChargePercent,
      p_group_name:        groupName,
      p_operator_id:       operator_id,
      p_tax_amount:        tax,
      p_svc_amount:        serviceCharge,
      p_addon_amount:      additionalFees,
      p_channel:           'Direct Website',
      p_status:            'Confirmed',
      p_tenant_id:         tid || null,
      p_property_id:       enrichedItems[0]?.propertyId || null,
    };

    const { data: rpcResult, error: rpcError } = await supabaseAdmin.rpc('create_booking_atomic', rpcPayload);

    if (rpcError) {
      const msg: string = rpcError.message || '';
      const details: string = rpcError.details || '';
      console.error('Atomic booking RPC error after payment:', { message: msg, details, payload: rpcPayload });
      if (msg.includes('AVAILABILITY_ERROR:')) {
        return res.status(409).json({ error: msg.replace('AVAILABILITY_ERROR:', '').trim() });
      }
      return res.status(500).json({ error: 'Booking failed after payment. Please contact support with your payment reference.', details: msg });
    }

    const result = rpcResult as any;
    const reservationIds: string[] = result.reservationIds || [];
    const guestIds: string[] = result.guestIds || [];
    const guestId: string = guestIds[0] || result.guestId;
    const groupBookingId: string | null = result.groupId || null;

    if (!result.idempotent) {
      // Trigger central workflows (non-blocking)
      try {
        for (const rid of reservationIds) {
          await startWorkflows('reservation.created', { entityType: 'reservation', entityId: rid, context: { nights, total: totalAmount, channel: 'public', guestEmail: effectiveEmail } });
        }
      } catch (wfErr) {
        console.error('Non-blocking workflow error on paid public booking:', wfErr);
      }

      // Stamp property_id + tenant_id & mark Paid with structured payment object
      try {
        const { data: created } = await supabaseAdmin.from('reservations').select('id, room_type_id, property_id, tenant_id, total_amount, payments, notes').in('id', reservationIds);
        const nowIso = new Date().toISOString();
        const paymentNote = `Website direct payment confirmed via ${paymentMethodLabel}. Details: ${JSON.stringify(paymentDetails)}`;
        for (const r of created || []) {
          const propId = r.property_id || roomTypesList.find((rt: any) => rt.id === r.room_type_id)?.property_id || null;
          const paymentObj = {
            description: `Direct Website Deposit Payment (${paymentMethodLabel})`,
            amount: r.total_amount ?? totalAmount,
            date: nowIso,
            method: paymentMethodLabel,
            details: paymentDetails,
          };
          const currentPayments = Array.isArray(r.payments) ? r.payments : [];
          await supabaseAdmin.from('reservations').update({
            status: 'Confirmed',
            payment_status: 'Paid',
            payments: [...currentPayments, paymentObj],
            notes: r.notes ? `${r.notes}\n${paymentNote}` : paymentNote,
            ...(!r.property_id && propId ? { property_id: propId } : {}),
            ...(tid && !r.tenant_id ? { tenant_id: tid } : {}),
          }).eq('id', r.id);
        }
        if (tid && guestIds.length) {
          await supabaseAdmin.from('guests').update({ tenant_id: tid }).in('id', guestIds).is('tenant_id', null);
        }
        if (tid && groupBookingId) {
          await supabaseAdmin.from('group_bookings').update({ tenant_id: tid }).eq('id', groupBookingId).is('tenant_id', null);
        }
      } catch (scopeErr) {
        console.error('Failed to stamp paid public reservations:', scopeErr);
      }

      // Airport shuttle requests
      const airportShuttleService = guestServices.find((gs: any) => {
        const name = (gs.name || '').toLowerCase();
        return name.includes('airport') || name.includes('shuttle');
      });
      if (airportShuttleService && guestServiceIdsList.includes(airportShuttleService.id) && shuttleRequestsList.length > 0 && reservationIds.length > 0) {
        let shuttleIndex = 0;
        for (const shuttleReq of shuttleRequestsList) {
          const shuttleId = `shuttle_${Date.now()}_${shuttleIndex++}`;
          const { error: shuttleError } = await supabaseAdmin.from('airport_shuttle_requests').insert({
            id: shuttleId,
            guest_id: guestId,
            reservation_id: reservationIds[0],
            room_number: null,
            scheduled_date: shuttleReq.scheduledDate,
            scheduled_time: shuttleReq.scheduledTime,
            shuttle_type: shuttleReq.shuttleType,
            flight_number: shuttleReq.flightNumber || null,
            flight_time: shuttleReq.flightTime || null,
            status: 'Pending',
            notes: shuttleReq.notes || null,
            quantity: Math.max(1, Number(shuttleReq.quantity) || 1),
          });
          if (shuttleError) console.error('Error creating airport shuttle request:', shuttleError);
        }
      }

      // Redeem voucher if used
      if (voucherNo && reservationIds[0]) {
        try {
          const { data: redeemData, error: redeemError } = await supabaseAdmin.rpc('redeem_voucher', {
            p_voucher_no: voucherNo,
            p_reservation_id: reservationIds[0],
            p_redeemed_by: 'public-booking',
          });
          if (redeemError) throw redeemError;
          const applied = Math.min(Number((redeemData as any)?.net_value) || 0, voucherDiscountAmount);
          const { data: firstRes } = await supabaseAdmin.from('reservations').select('total_amount, charges').eq('id', reservationIds[0]).single();
          if (firstRes && applied > 0) {
            const newCharges = Array.isArray(firstRes.charges) ? [...firstRes.charges] : [];
            newCharges.push({ description: `Voucher discount (${voucherNo})`, amount: -applied, date: new Date().toISOString() });
            await supabaseAdmin.from('reservations')
              .update({ total_amount: Math.max(0, Number(firstRes.total_amount) - applied), charges: newCharges })
              .eq('id', reservationIds[0]);
          }
        } catch (voucherErr) {
          console.error('Failed to redeem voucher after paid booking:', voucherErr);
        }
      }

      // Update operator allotment pickup log
      if (operator_id && allotmentAvailability.size > 0) {
        try {
          const currentDate = new Date(checkIn);
          while (currentDate < new Date(checkOut)) {
            const dateStr = currentDate.toISOString().split('T')[0];
            for (const item of enrichedItems) {
              const allotment = allotmentsList.find((a: any) =>
                a.room_type_id === item.roomTypeId &&
                a.stay_date === dateStr &&
                a.operator_id === operator_id
              );
              if (allotment) {
                await supabaseAdmin.from('allotment_pickup_log').insert({
                  allotment_id: allotment.id,
                  reservation_id: reservationIds[0] || groupBookingId,
                  pickup_date: dateStr,
                  quantity: item.qty,
                  picked_up_by: 'system',
                  notes: 'Auto-pickup from paid public booking',
                });
                await supabaseAdmin.from('allotments')
                  .update({ picked_up_qty: (allotment.picked_up_qty || 0) + item.qty })
                  .eq('id', allotment.id);
              }
            }
            currentDate.setDate(currentDate.getDate() + 1);
          }
        } catch (allotmentErr) {
          console.error('Failed to update allotment pickup log:', allotmentErr);
        }
      }
    }

    // Auto-assign rooms
    const roomAssignments: Record<string, string> = {};
    try {
      const assigned = await autoAssignRoomsForPublicBookings(reservationIds, supabaseAdmin, checkIn, checkOut);
      Object.assign(roomAssignments, assigned);
    } catch (assignErr) {
      console.warn('Auto room assignment failed after payment:', assignErr);
    }

    if (!result.idempotent) {
      await writeAuditEvent({
        req,
        action: isGroupBooking ? 'public_group_booking.created' : 'public_booking.created',
        entityType: isGroupBooking ? 'GroupBooking' : 'Reservation',
        entityId: groupBookingId || reservationIds[0] || guestId,
        module: 'public_booking',
        outcome: 'success',
        details: { guestEmail: effectiveEmail, reservationIds, groupBookingId, checkIn, checkOut, totalAmount, roomCount: totalRoomCount, isGroupBooking, paymentMethod: paymentMethodLabel, reference: refStr, roomAssignments },
      });

      const hotelDisplayName = req.tenant?.name || (settings as any)?.custom_hotel_name || (settings as any)?.erp_name || 'SELEDA Hotel';
      void sendBookingConfirmationEmail({
        to: effectiveEmail,
        guestName: effectiveGuestName,
        hotelName: hotelDisplayName,
        reservationIds,
        checkIn,
        checkOut,
        totalAmount,
        status: 'Confirmed',
        paymentStatus: 'Paid',
        roomSummary: enrichedItems.map(i => `${i.qty}x ${i.roomTypeName}`).join(', '),
        tenantId: tid,
        guestId,
        guestPortalUrl: `${getPublicApiOrigin(req)}/guest`,
      });
    }

    return res.json({
      success: true,
      status: 'Confirmed',
      paymentStatus: 'Paid',
      provider,
      reservationIds,
      totalAmount,
      isGroupBooking,
      groupBookingId,
      roomAssignments,
    });
  } catch (e: any) {
    console.error('Verify and create error:', e);
    return res.status(500).json({ error: e.message || 'Payment verification and booking failed' });
  }
});

// Public billing calculation endpoint (no auth required for public booking portal)
router.get('/billing/calculate-breakdown', async (req, res) => {
    const { baseAmount, discountPercent, reservationId } = req.query;

    if (!baseAmount || isNaN(Number(baseAmount))) {
      return res.status(400).json({ error: 'baseAmount is required and must be a number' });
    }

    if (hasSupabaseAdminConfig && supabaseAdmin) {
      try {
        const { data, error } = await supabaseAdmin.rpc('calculate_billing_breakdown', {
          p_base_amount: Number(baseAmount),
          p_discount_percent: discountPercent ? Number(discountPercent) : 0,
          p_reservation_id: reservationId || null,
        });

        if (!error && data) return res.json(data);
        console.warn('calculate_billing_breakdown RPC failed, using computeFees fallback:', error?.message);
      } catch (error: any) {
        console.warn('calculate_billing_breakdown RPC threw, using computeFees fallback:', error?.message);
      }

      const settings = await getGlobalSettings();
      const base = Number(baseAmount);
      const disc = discountPercent ? Math.round(base * (Number(discountPercent) / 100)) : 0;
      const subtotal = Math.max(0, base - disc);
      const fees = computeFees(
        subtotal,
        ((settings as any)?.fee_components || []) as FeeComponent[],
        (settings as any)?.tax_percent || 0,
        (settings as any)?.service_charge_percent || 0,
      );
      return res.json({
        baseAmount: base,
        discountAmount: disc,
        subtotal,
        tax: fees.tax,
        serviceCharge: fees.serviceCharge,
        additionalFees: fees.additionalFees,
        totalAmount: subtotal + fees.totalFees,
        vat_amount: fees.tax,
        service_charge_total: fees.serviceCharge,
        non_vat_fees: fees.additionalFees,
        total_amount: subtotal + fees.totalFees,
        fee_breakdown: fees.additionalFeeDetails || [],
      });
    }

    return res.status(503).json({ error: 'Database not configured' });
  });

// Public: Submit a pre-registration (no auth required)
router.post('/pre-registration', publicInquiryLimiter, async (req, res) => {
    if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    const body = req.body;
    if (!body.reservation_id || !body.guest_email || !body.guest_name) {
      return res.status(400).json({ error: 'reservation_id, guest_email, and guest_name are required' });
    }

    // Verify the reservation exists, belongs to this tenant, and email matches
    const { data: resData, error: resError } = await scopeTenant(
      supabaseAdmin
        .from('reservations')
        .select('id, guest_email, guest_name, status, tenant_id, property_id')
        .eq('id', body.reservation_id),
      getRequestTenantId(req))
      .single();
    if (resError || !resData) {
      return res.status(404).json({ error: 'Reservation not found' });
    }
    if (resData.guest_email?.toLowerCase() !== body.guest_email?.toLowerCase()) {
      return res.status(403).json({ error: 'Email does not match reservation' });
    }

    const { data, error } = await supabaseAdmin
      .from('pre_registrations')
      .upsert({
        reservation_id: body.reservation_id,
        guest_email: body.guest_email,
        guest_name: body.guest_name,
        guest_phone: body.guest_phone || null,
        guest_nationality: body.guest_nationality || null,
        date_of_birth: body.date_of_birth || null,
        passport_number: body.passport_number || null,
        id_type: body.id_type || 'passport',
        id_number: body.id_number || null,
        id_expiry_date: body.id_expiry_date || null,
        id_issue_date: body.id_issue_date || null,
        id_issuing_country: body.id_issuing_country || null,
        room_type_preference: body.room_type_preference || null,
        pillow_preference: body.pillow_preference || null,
        dietary_restrictions: body.dietary_restrictions || null,
        language_preference: body.language_preference || null,
        tin: body.tin || null,
        vat_no: body.vat_no || null,
        vat_date: body.vat_date || null,
        vehicle_plate: body.vehicle_plate || null,
        vehicle_make: body.vehicle_make || null,
        vehicle_model: body.vehicle_model || null,
        emergency_contact_name: body.emergency_contact_name || null,
        emergency_contact_phone: body.emergency_contact_phone || null,
        emergency_contact_relationship: body.emergency_contact_relationship || null,
        estimated_arrival_time: body.estimated_arrival_time || null,
        id_front_image_url: body.id_front_image_url || null,
        id_back_image_url: body.id_back_image_url || null,
        special_requests: body.special_requests || null,
        status: 'pending',
        updated_at: new Date().toISOString(),
      }, { onConflict: 'reservation_id,guest_email' })
      .select('*')
      .single();

    if (error) return res.status(500).json({ error: error.message });
    res.json({ preRegistration: data });
  });

// Public: Check pre-registration status by reservation ID + email
router.get('/pre-registration/:reservationId', async (req, res) => {
    if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    const { reservationId } = req.params;
    const email = typeof req.query.email === 'string' ? req.query.email.trim() : '';
    // Pre-registrations hold ID documents — never return them on reservationId alone.
    if (!email) return res.status(400).json({ error: 'email is required' });
    // Pre-registrations hold ID documents — verify the parent reservation
    // belongs to this tenant before returning anything.
    const { data: parentRes } = await scopeTenant(
      supabaseAdmin.from('reservations').select('id').eq('id', reservationId),
      getRequestTenantId(req)).maybeSingle();
    if (!parentRes) return res.json({ preRegistration: null });
    const { data, error } = await supabaseAdmin.from('pre_registrations').select('*')
      .eq('reservation_id', reservationId).ilike('guest_email', email.replace(/[%_\\]/g, '\\$&')).maybeSingle();
    if (error || !data) return res.json({ preRegistration: null });
    res.json({ preRegistration: data });
  });

// Public: ERP subscription / demo inquiry from www.seledabet.com
router.post('/erp-subscribe', publicInquiryLimiter, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }

  const globalSettings = await getGlobalSettings();
  const landingConfig = (globalSettings?.landing_config && typeof globalSettings.landing_config === 'object')
    ? globalSettings.landing_config
    : {};
  if (landingConfig.subscribeEnabled === false) {
    return res.status(403).json({ error: 'Subscription requests are currently disabled.' });
  }

  const {
    companyName, contactName, email, phone, subdomain,
    plan, billingCycle, propertyCount, notes,
  } = req.body || {};

  if (!companyName || !contactName || !email) {
    return res.status(400).json({ error: 'companyName, contactName, and email are required' });
  }
  const cleanEmail = String(email).trim().slice(0, 150);
  if (!z.string().email().safeParse(cleanEmail).success) {
    return res.status(400).json({ error: 'Please enter a valid email address' });
  }

  const cleanCompany = String(companyName).trim().slice(0, 150);
  const cleanContact = String(contactName).trim().slice(0, 120);
  const cleanPhone = phone ? String(phone).trim().slice(0, 40) : undefined;
  const cleanPlan = String(plan || 'Growth').trim().slice(0, 60);
  const cleanCycle = billingCycle === 'monthly' ? 'monthly' : 'annual';
  const cleanProperties = propertyCount ? String(propertyCount).trim().slice(0, 20) : undefined;
  const cleanNotes = notes ? String(notes).trim().slice(0, 500) : undefined;
  const cleanSubdomain = subdomain
    ? String(subdomain).toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 63)
    : '';

  let subdomainStatusNote: string | null = null;
  if (cleanSubdomain) {
    if (RESERVED_SUBDOMAINS.has(cleanSubdomain) || !isValidTenantCode(cleanSubdomain)) {
      subdomainStatusNote = 'reserved/invalid';
    } else {
      const { data: existingTenant } = await supabaseAdmin
        .from('tenants')
        .select('id')
        .ilike('code', cleanSubdomain.replace(/[%_\\]/g, '\\$&'))
        .maybeSingle();
      subdomainStatusNote = existingTenant ? 'already taken' : 'available';
    }
  }

  const summary = [
    `Plan: ${cleanPlan} (${cleanCycle})`,
    cleanSubdomain
      ? `Preferred subdomain: ${cleanSubdomain}.${BASE_DOMAIN}${subdomainStatusNote ? ` (${subdomainStatusNote})` : ''}`
      : null,
    cleanProperties ? `Properties: ${cleanProperties}` : null,
    cleanNotes ? `Notes: ${cleanNotes}` : null,
  ].filter(Boolean).join(' | ');

  const lead = await createWebsiteLead({
    leadName: `ERP Subscription — ${cleanCompany.slice(0, 120)}`,
    company: cleanCompany,
    contactPerson: cleanContact,
    contactEmail: cleanEmail,
    contactPhone: cleanPhone,
    notes: summary,
    priority: 'High',
    tenantId: null,
    skipDefaultEmail: true,
  });

  if (!lead.ok) {
    return res.status(500).json({ error: 'Failed to submit subscription request. Please try again.' });
  }

  // Gather platform admin/sales recipients & notify super-admins in-app
  const adminRecipientSet = new Set<string>();
  const addIfEmail = (val: unknown) => {
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (trimmed && z.string().email().safeParse(trimmed).success) {
        adminRecipientSet.add(trimmed);
      }
    }
  };
  addIfEmail(landingConfig.contactEmail);
  addIfEmail(globalSettings?.contact_email);

  try {
    const { config: emailConfig } = await getEffectiveEmailConfig(null);
    addIfEmail(emailConfig.supportEmail);
    addIfEmail(emailConfig.replyTo);
    addIfEmail(emailConfig.fromEmail);
  } catch { /* ignore */ }

  let superAdminUsers: Array<{ id: string; email?: string | null; property_id?: string | null }> = [];
  try {
    const { data: assignments } = await supabaseAdmin
      .from('tenant_user_assignments')
      .select('user_id')
      .eq('is_super_admin', true);
    const superAdminIds = [...new Set((assignments || []).map((a: any) => a.user_id).filter(Boolean))];
    if (superAdminIds.length > 0) {
      const { data: users } = await supabaseAdmin
        .from('system_users')
        .select('id, email, property_id')
        .in('id', superAdminIds);
      superAdminUsers = users || [];
      for (const u of superAdminUsers) {
        addIfEmail(u.email);
      }
    }
  } catch { /* ignore */ }

  // Best-effort in-app bell notification for super-admins
  try {
    const notifRows = superAdminUsers
      .filter((u) => u.property_id)
      .map((u) => ({
        id: randomUUID(),
        property_id: u.property_id,
        message: `New ERP subscription request from ${cleanCompany} (${cleanContact}, ${cleanEmail}) — ${cleanPlan} (${cleanCycle}). Review in Super Admin → Website.`,
        type: 'info',
        department: 'Admin',
        read: false,
      }));
    if (notifRows.length > 0) {
      await supabaseAdmin.from('notifications').insert(notifRows);
    }
  } catch (err) {
    console.warn('[erp-subscribe] Failed to insert super-admin notification:', err);
  }

  // Deliver confirmation email to subscriber and notification email to admin/sales team
  const adminPortalUrl = `https://admin.${BASE_DOMAIN}`;
  let emailResult = { customerEmailSent: false, adminEmailSent: false, provider: 'log' };
  try {
    emailResult = await sendSubscriptionRequestEmails({
      referenceId: lead.id,
      companyName: cleanCompany,
      contactName: cleanContact,
      subscriberEmail: cleanEmail,
      phone: cleanPhone,
      subdomain: cleanSubdomain || undefined,
      plan: cleanPlan,
      billingCycle: cleanCycle,
      propertyCount: cleanProperties,
      notes: cleanNotes,
      adminRecipients: Array.from(adminRecipientSet),
      adminPortalUrl,
      baseDomain: BASE_DOMAIN,
    });
  } catch (err) {
    console.warn('[erp-subscribe] Email delivery error:', err);
  }

  await writeAuditEvent({
    req,
    action: 'public.erp_subscription_requested',
    entityType: 'SalesLead',
    entityId: lead.id,
    module: 'public_landing',
    outcome: 'success',
    details: {
      companyName: cleanCompany,
      email: cleanEmail,
      plan: cleanPlan,
      billingCycle: cleanCycle,
      subdomain: cleanSubdomain || null,
      propertyCount: cleanProperties || null,
      emailProvider: emailResult.provider,
      adminEmailSent: emailResult.adminEmailSent,
      customerEmailSent: emailResult.customerEmailSent,
    },
  });

  return res.status(201).json({
    success: true,
    referenceId: lead.id,
    delivered: {
      crmLead: true,
      adminNotified: emailResult.adminEmailSent || superAdminUsers.length > 0,
      customerConfirmed: emailResult.customerEmailSent,
      emailProvider: emailResult.provider,
    },
  });
});

export default router;
