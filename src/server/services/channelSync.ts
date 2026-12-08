/**
 * Channel sync execution layer for the RMS Channel Manager.
 *
 * Replaces the previously simulated POST /channels/:id/sync with real
 * outbound (rates + inventory) and inbound (bookings) calls, plus a
 * scheduled runner that picks up channels due for sync.
 *
 * Adapter selection: a channel runs the real REST adapter only when it has
 * credentials configured AND test_mode is off. Everything else takes the
 * simulated path and is honestly recorded status='simulated' in
 * inventory_sync_log so the UI can distinguish demo traffic from live sync.
 *
 * Per-channel configuration lives in channel_connections.settings:
 *   {
 *     "auth": "bearer" | "basic" | "apikey",      // default: inferred
 *     "api_key_header": "X-API-Key",              // for auth=apikey
 *     "hotel_code": "SEL01",                      // falls back to credentials.hotel_code / channel_code
 *     "endpoints": {                              // relative to api_endpoint or absolute
 *       "rates": "/rates",
 *       "inventory": "/inventory",
 *       "bookings": "/bookings",
 *       "health": "/health"
 *     },
 *     "booking_field_map": { "id": "booking_id", "guest_name": "guest.name", ... },
 *     "inventory_horizon_days": 14,
 *     "timeout_ms": 20000
 *   }
 * Credentials live in channel_connections.credentials and are never returned
 * to API clients: { api_key, api_secret, token, username, password, hotel_code, headers }
 */

import { hasSupabaseAdminConfig, supabaseAdmin } from '../supabaseAdmin';
import { BookingComAdapter, type PulledBookingWithMeta } from './bookingComAdapter';

// ── Types ────────────────────────────────────────────────────────────────

export interface ChannelConnection {
  id: string;
  channel_name: string;
  channel_code: string;
  channel_type: string;
  api_endpoint: string;
  api_version: string | null;
  credentials: Record<string, any> | null;
  webhook_url: string | null;
  sync_interval_minutes: number;
  last_sync_at: string | null;
  rate_parity_threshold: number;
  inventory_sync_enabled: boolean;
  booking_sync_enabled: boolean;
  active: boolean;
  test_mode: boolean;
  settings: Record<string, any> | null;
  property_id: string | null;
}

export interface ChannelRoomMapping {
  our_room_type_id: string;
  channel_room_code: string;
  channel_room_name: string | null;
  channel_rate_plan_code?: string | null;
  pricing_model?: string | null;
  rate_multiplier: number;
  inventory_multiplier: number;
  active: boolean;
  sync_enabled: boolean;
}

export interface SyncOutcome {
  processed: number;
  successful: number;
  failed: number;
  errors: string[];
}

export interface ChannelBooking {
  channel_booking_id: string;
  channel_confirmation_code: string | null;
  guest_name: string;
  guest_email: string | null;
  guest_phone: string | null;
  room_type_id: string | null;
  check_in_date: string;
  check_out_date: string;
  adults: number;
  children: number;
  channel_rate: number;
  channel_currency: string;
  booking_status: string;
  channel_raw_data: any;
}

export interface ChannelSyncResult {
  simulated: boolean;
  status: 'success' | 'partial' | 'failed' | 'simulated';
  processed: number;
  successful: number;
  failed: number;
  errors: string[];
  log: any;
}

export interface ChannelAdapter {
  testConnection(): Promise<{ ok: boolean; error?: string }>;
  pushRates(items: Record<string, any>[]): Promise<SyncOutcome>;
  pushInventory(items: Record<string, any>[]): Promise<SyncOutcome>;
  pullBookings(sinceIso: string): Promise<{ bookings: ChannelBooking[]; errors: string[] }>;
}

// ── Credentials / config helpers ─────────────────────────────────────────

export function hasChannelCredentials(channel: Pick<ChannelConnection, 'credentials'>): boolean {
  const c = channel.credentials || {};
  // Seed/demo rows ship 'placeholder_*' values — those are not real credentials
  // and must keep the channel on the simulated path.
  const real = (v: any) => typeof v === 'string' && v.trim() !== '' && !v.trim().toLowerCase().startsWith('placeholder');
  return !!(
    real(c.api_key) || real(c.apiKey) || real(c.token) || real(c.jwt) || real(c.access_token) ||
    (real(c.client_id) && real(c.client_secret)) ||
    (real(c.username) && real(c.password)) ||
    (c.headers && typeof c.headers === 'object' && Object.keys(c.headers).length > 0)
  );
}

const DEFAULT_TIMEOUT_MS = 20000;
const DEFAULT_INVENTORY_HORIZON_DAYS = 14;

// ── Generic REST adapter ─────────────────────────────────────────────────
// Drives real OTA/GDS endpoints using the channel's api_endpoint +
// settings.endpoints paths + credentials. Per-supplier adapters (Booking.com
// XML, Expedia EQC, etc.) can subclass or replace this via resolveAdapter.

class GenericRestChannelAdapter implements ChannelAdapter {
  constructor(
    private channel: ChannelConnection,
    // Accepted for adapter-signature parity; payload builders take mappings
    // explicitly, so the adapter itself never reads this.
    _mappings: ChannelRoomMapping[],
  ) {}

  private settings(): Record<string, any> { return this.channel.settings || {}; }
  private credentials(): Record<string, any> { return this.channel.credentials || {}; }

  private timeout(): number { return Number(this.settings().timeout_ms) || DEFAULT_TIMEOUT_MS; }

  private hotelCode(): string {
    return this.settings().hotel_code || this.credentials().hotel_code || this.channel.channel_code;
  }

  private endpoint(kind: 'rates' | 'inventory' | 'bookings' | 'health'): string | null {
    const path = this.settings().endpoints?.[kind];
    if (path === false || path === null) return null; // explicitly disabled
    const base = this.channel.api_endpoint.replace(/\/+$/, '');
    if (!path) {
      // Sensible defaults relative to the channel base URL.
      const defaults: Record<string, string> = { rates: '/rates', inventory: '/inventory', bookings: '/bookings', health: '' };
      const rel = defaults[kind];
      return rel ? `${base}${rel}` : base;
    }
    if (/^https?:\/\//i.test(path)) return path;
    return `${base}${String(path).startsWith('/') ? '' : '/'}${path}`;
  }

  private authHeaders(): Record<string, string> {
    const c = this.credentials();
    const s = this.settings();
    const headers: Record<string, string> = { ...(c.headers && typeof c.headers === 'object' ? c.headers : {}) };
    const authMode = s.auth || (c.username && c.password ? 'basic' : c.api_key && s.api_key_header ? 'apikey' : 'bearer');
    if (authMode === 'basic' && c.username) {
      headers['Authorization'] = `Basic ${Buffer.from(`${c.username}:${c.password || ''}`).toString('base64')}`;
    } else if (authMode === 'apikey' && (c.api_key || c.apiKey)) {
      headers[s.api_key_header || 'X-API-Key'] = String(c.api_key || c.apiKey);
    } else if (c.token || c.access_token || c.api_key || c.apiKey) {
      headers['Authorization'] = `Bearer ${c.token || c.access_token || c.api_key || c.apiKey}`;
    }
    return headers;
  }

  private async request(method: 'GET' | 'POST', url: string, body?: any): Promise<any> {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', ...this.authHeaders() },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeout()),
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`${method} ${url} → HTTP ${res.status}: ${text.slice(0, 300)}`);
    }
    try { return text ? JSON.parse(text) : {}; } catch { return {}; }
  }

  async testConnection(): Promise<{ ok: boolean; error?: string }> {
    const url = this.endpoint('health');
    if (!url) return { ok: false, error: 'No endpoint configured' };
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: { 'Accept': 'application/json', ...this.authHeaders() },
        signal: AbortSignal.timeout(this.timeout()),
      });
      return res.status < 400
        ? { ok: true }
        : { ok: false, error: `HTTP ${res.status}` };
    } catch (e: any) {
      return { ok: false, error: e?.message || 'Connection failed' };
    }
  }

  async pushRates(items: Record<string, any>[]): Promise<SyncOutcome> {
    const url = this.endpoint('rates');
    if (!url || !items.length) return { processed: 0, successful: 0, failed: 0, errors: [] };
    try {
      await this.request('POST', url, {
        channel: this.channel.channel_code,
        hotel: this.hotelCode(),
        generated_at: new Date().toISOString(),
        rates: items,
      });
      return { processed: items.length, successful: items.length, failed: 0, errors: [] };
    } catch (e: any) {
      return { processed: items.length, successful: 0, failed: items.length, errors: [e?.message || 'rate push failed'] };
    }
  }

  async pushInventory(items: Record<string, any>[]): Promise<SyncOutcome> {
    const url = this.endpoint('inventory');
    if (!url || !items.length) return { processed: 0, successful: 0, failed: 0, errors: [] };
    try {
      await this.request('POST', url, {
        channel: this.channel.channel_code,
        hotel: this.hotelCode(),
        generated_at: new Date().toISOString(),
        inventory: items,
      });
      return { processed: items.length, successful: items.length, failed: 0, errors: [] };
    } catch (e: any) {
      return { processed: items.length, successful: 0, failed: items.length, errors: [e?.message || 'inventory push failed'] };
    }
  }

  async pullBookings(sinceIso: string): Promise<{ bookings: ChannelBooking[]; errors: string[] }> {
    const url = this.endpoint('bookings');
    if (!url) return { bookings: [], errors: [] };
    try {
      const sep = url.includes('?') ? '&' : '?';
      const json = await this.request('GET', `${url}${sep}since=${encodeURIComponent(sinceIso)}&hotel=${encodeURIComponent(this.hotelCode())}`);
      const raw: any[] = Array.isArray(json) ? json : (json.bookings || json.reservations || []);
      const map = this.settings().booking_field_map || {};
      const pick = (obj: any, key: string, ...alts: string[]) => {
        const names = [map[key], key, ...alts].filter(Boolean) as string[];
        for (const n of names) {
          const v = n.split('.').reduce((o: any, p: string) => o?.[p], obj);
          if (v !== undefined && v !== null) return v;
        }
        return undefined;
      };
      const bookings: ChannelBooking[] = raw.map((b: any) => ({
        channel_booking_id: String(pick(b, 'channel_booking_id', 'id', 'booking_id', 'reservation_id')),
        channel_confirmation_code: pick(b, 'channel_confirmation_code', 'confirmation_code', 'confirmation') ?? null,
        guest_name: String(pick(b, 'guest_name', 'name', 'guest') ?? 'Unknown'),
        guest_email: pick(b, 'guest_email', 'email') ?? null,
        guest_phone: pick(b, 'guest_phone', 'phone') ?? null,
        room_type_id: pick(b, 'room_type_id', 'room_code', 'room_type') ?? null,
        check_in_date: String(pick(b, 'check_in_date', 'check_in', 'arrival')),
        check_out_date: String(pick(b, 'check_out_date', 'check_out', 'departure')),
        adults: Number(pick(b, 'adults') ?? 1),
        children: Number(pick(b, 'children') ?? 0),
        channel_rate: Number(pick(b, 'channel_rate', 'rate', 'amount', 'total') ?? 0),
        channel_currency: String(pick(b, 'channel_currency', 'currency') ?? 'USD'),
        booking_status: String(pick(b, 'booking_status', 'status') ?? 'confirmed'),
        channel_raw_data: b,
      })).filter(b => b.channel_booking_id && b.channel_booking_id !== 'undefined' && b.check_in_date && b.check_out_date);
      return { bookings, errors: [] };
    } catch (e: any) {
      return { bookings: [], errors: [e?.message || 'booking pull failed'] };
    }
  }
}

// ── Simulated adapter ────────────────────────────────────────────────────

class SimulatedChannelAdapter implements ChannelAdapter {
  constructor(_mappings: ChannelRoomMapping[]) {}
  async testConnection() { return { ok: true, error: 'Simulated channel — no real endpoint contacted' }; }
  async pushRates(items: Record<string, any>[]) { return { processed: items.length, successful: items.length, failed: 0, errors: [] }; }
  async pushInventory(items: Record<string, any>[]) { return { processed: items.length, successful: items.length, failed: 0, errors: [] }; }
  async pullBookings() { return { bookings: [] as ChannelBooking[], errors: [] }; }
}

function isBookingComChannel(channel: Pick<ChannelConnection, 'channel_code' | 'settings'>): boolean {
  const code = String(channel.channel_code || '').toUpperCase();
  return code === 'BOOKING' || code === 'BOOKING_COM' || channel.settings?.provider === 'booking_com';
}

function resolveAdapter(channel: ChannelConnection, mappings: ChannelRoomMapping[]): ChannelAdapter {
  if (channel.test_mode || !hasChannelCredentials(channel)) {
    return new SimulatedChannelAdapter(mappings);
  }
  if (isBookingComChannel(channel)) {
    return new BookingComAdapter(channel, mappings);
  }
  return new GenericRestChannelAdapter(channel, mappings);
}

// ── Payload builders ─────────────────────────────────────────────────────

const dayIso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);

async function buildRateItems(channel: ChannelConnection, mappings: ChannelRoomMapping[]) {
  const typeIds = mappings.map(m => m.our_room_type_id);
  const { data: types } = await supabaseAdmin!.from('room_types').select('id,name,base_price').in('id', typeIds);
  const byId = new Map((types || []).map((t: any) => [t.id, t]));
  return mappings.map(m => {
    const t: any = byId.get(m.our_room_type_id);
    const base = Number(t?.base_price ?? 0);
    return {
      room_code: m.channel_room_code,
      room_name: m.channel_room_name || t?.name || m.our_room_type_id,
      our_room_type_id: m.our_room_type_id,
      rate: Math.round(base * Number(m.rate_multiplier || 1) * 100) / 100,
      currency: channel.settings?.currency || 'USD',
      start_date: dayIso(new Date()),
      end_date: dayIso(addDays(new Date(), 365)),
    };
  });
}

const WEEKDAY_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

function matchesDayList(daysField: any, dateObj: Date): boolean {
  if (!daysField) return false;
  const dow = WEEKDAY_NAMES[dateObj.getUTCDay()];
  const list = Array.isArray(daysField)
    ? daysField.map((x: any) => String(x).toLowerCase().slice(0, 3))
    : String(daysField).toLowerCase().split(/[,\s]+/).map(s => s.slice(0, 3));
  return list.includes(dow);
}

async function buildInventoryItems(channel: ChannelConnection, mappings: ChannelRoomMapping[]) {
  const defaultHorizon = isBookingComChannel(channel) ? 365 : DEFAULT_INVENTORY_HORIZON_DAYS;
  const horizon = Number(channel.settings?.inventory_horizon_days) || defaultHorizon;
  const start = new Date(); start.setUTCHours(0, 0, 0, 0);
  const end = addDays(start, horizon);
  const typeIds = mappings.map(m => m.our_room_type_id);

  let roomsQ = supabaseAdmin!.from('rooms').select('id,room_type_id,status').in('room_type_id', typeIds);
  if (channel.property_id) roomsQ = roomsQ.eq('property_id', channel.property_id);
  let resQ = supabaseAdmin!.from('reservations')
    .select('room_type_id,check_in_date,check_out_date')
    .in('room_type_id', typeIds)
    .lt('check_in_date', dayIso(end))
    .gt('check_out_date', dayIso(start))
    .in('status', ['Confirmed', 'CheckedIn', 'confirmed', 'checked_in', 'in_house', 'Pending']);
  if (channel.property_id) resQ = resQ.eq('property_id', channel.property_id);

  let stopSellQ = supabaseAdmin!.from('rms_inventory_stop_sell').select('*').eq('active', true);
  if (channel.property_id) stopSellQ = stopSellQ.eq('property_id', channel.property_id);
  let losQ = supabaseAdmin!.from('rms_los_rules').select('*').eq('active', true).order('priority', { ascending: true });
  if (channel.property_id) losQ = losQ.eq('property_id', channel.property_id);
  const typesQ = supabaseAdmin!.from('room_types').select('id,name').in('id', typeIds);

  const [roomsRes, resRes, stopSellRes, losRes, typesRes] = await Promise.all([roomsQ, resQ, stopSellQ, losQ, typesQ]);
  const UNSELLABLE_STATUSES = new Set(['Out of Order', 'Out of Service', 'Maintenance']);
  const totalByType = new Map<string, number>();
  for (const r of roomsRes.data || []) {
    if (!UNSELLABLE_STATUSES.has(r.status)) {
      totalByType.set(r.room_type_id, (totalByType.get(r.room_type_id) || 0) + 1);
    }
  }
  const typeNameById = new Map<string, string>((typesRes.data || []).map((t: any) => [t.id, String(t.name || '').toLowerCase()]));
  const stopSells = stopSellRes.data || [];
  const losRules = losRes.data || [];

  const bookedByTypeDate = new Map<string, number>();
  for (const res of resRes.data || []) {
    for (let d = new Date(Math.max(start.getTime(), new Date(res.check_in_date).getTime())); d < new Date(res.check_out_date) && d < end; d = addDays(d, 1)) {
      const k = `${res.room_type_id}|${dayIso(d)}`;
      bookedByTypeDate.set(k, (bookedByTypeDate.get(k) || 0) + 1);
    }
  }

  const matchesRoom = (ruleRoom: any, roomTypeId: string) => {
    const rr = String(ruleRoom || 'all').toLowerCase();
    return rr === 'all' || rr === 'all room types' || rr === roomTypeId.toLowerCase() || rr === (typeNameById.get(roomTypeId) || '');
  };

  const items: Record<string, any>[] = [];
  const snapshots: Record<string, any>[] = [];
  for (const m of mappings) {
    const total = totalByType.get(m.our_room_type_id) || 0;
    for (let d = new Date(start); d < end; d = addDays(d, 1)) {
      const date = dayIso(d);
      const booked = bookedByTypeDate.get(`${m.our_room_type_id}|${date}`) || 0;
      const available = Math.max(0, Math.round((total - booked) * Number(m.inventory_multiplier || 1)));
      const stop_sell = stopSells.some((ss: any) =>
        matchesRoom(ss.room_type, m.our_room_type_id) &&
        (!ss.start_date || ss.start_date <= date) &&
        (!ss.end_date || ss.end_date >= date),
      );
      const los = losRules.find((lr: any) =>
        matchesRoom(lr.room_type, m.our_room_type_id) &&
        (!lr.start_date || lr.start_date <= date) &&
        (!lr.end_date || lr.end_date >= date),
      );
      items.push({
        room_code: m.channel_room_code,
        rate_plan_code: m.channel_rate_plan_code || null,
        date,
        total_rooms: total,
        available_rooms: available,
        stop_sell,
        min_los: los?.min_los ?? null,
        max_los: los?.max_los ?? null,
        cta: los ? matchesDayList(los.cta_closed_days, d) : false,
        ctd: los ? matchesDayList(los.ctd_closed_days, d) : false,
      });
      snapshots.push({ channel_id: channel.id, room_type_id: m.our_room_type_id, date, total_rooms: total, available_rooms: available, booked_rooms: booked, sync_status: 'pending' });
    }
  }
  return { items, snapshots };
}

// ── Main sync orchestrator ───────────────────────────────────────────────

export async function runChannelSync(
  channelId: string,
  opts: { trigger?: string; propertyId?: string } = {},
): Promise<ChannelSyncResult> {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) throw new Error('Database not configured');

  let chQ = supabaseAdmin.from('channel_connections').select('*').eq('id', channelId);
  if (opts.propertyId) chQ = chQ.eq('property_id', opts.propertyId);
  const { data: channel, error: chErr } = await chQ.maybeSingle();
  if (chErr) throw new Error(chErr.message);
  if (!channel) throw Object.assign(new Error('Channel not found'), { code: 'not_found' });
  if (!channel.active) throw Object.assign(new Error('Channel is inactive'), { code: 'inactive' });

  const { data: mappingRows } = await supabaseAdmin
    .from('channel_room_mapping').select('*').eq('channel_id', channelId).eq('active', true).eq('sync_enabled', true);
  const mappings = (mappingRows || []) as ChannelRoomMapping[];

  const startedAt = new Date();
  const adapter = resolveAdapter(channel as ChannelConnection, mappings);
  const simulated = adapter instanceof SimulatedChannelAdapter;

  const aggregate: SyncOutcome = { processed: 0, successful: 0, failed: 0, errors: [] };
  const merge = (o: SyncOutcome) => {
    aggregate.processed += o.processed;
    aggregate.successful += o.successful;
    aggregate.failed += o.failed;
    aggregate.errors.push(...o.errors);
  };

  // Outbound: rates + inventory
  const rateItems = await buildRateItems(channel as ChannelConnection, mappings);
  merge(await adapter.pushRates(rateItems));

  if (channel.inventory_sync_enabled) {
    const { items: invItems, snapshots } = await buildInventoryItems(channel as ChannelConnection, mappings);
    merge(await adapter.pushInventory(invItems));
    if (!simulated && snapshots.length) {
      await supabaseAdmin.from('channel_inventory_snapshot')
        .upsert(snapshots.map(s => ({ ...s, sync_status: aggregate.failed === 0 ? 'synced' : 'pending', synced_at: new Date().toISOString() })),
          { onConflict: 'channel_id,room_type_id,date' });
    }
  }

  // Inbound: bookings
  if (channel.booking_sync_enabled) {
    const since = channel.settings?.last_booking_pull || channel.last_sync_at || new Date(Date.now() - 86400000).toISOString();
    const pulled = await adapter.pullBookings(since);
    aggregate.errors.push(...pulled.errors);
    if (pulled.errors.length) aggregate.failed += 1;
    aggregate.processed += pulled.bookings.length;
    if (pulled.bookings.length && !simulated) {
      const bookingRows = pulled.bookings.map(b => {
        const meta = b as PulledBookingWithMeta;
        return {
          channel_booking_id: b.channel_booking_id,
          channel_confirmation_code: b.channel_confirmation_code,
          guest_name: b.guest_name,
          guest_email: b.guest_email,
          guest_phone: b.guest_phone,
          room_type_id: b.room_type_id,
          check_in_date: b.check_in_date,
          check_out_date: b.check_out_date,
          adults: b.adults,
          children: b.children,
          channel_rate: b.channel_rate,
          channel_currency: b.channel_currency,
          booking_status: b.booking_status,
          channel_raw_data: b.channel_raw_data,
          ruid: meta.ruid || null,
          channel_id: channelId,
          property_id: channel.property_id || null,
          nights: Math.max(1, Math.round((new Date(b.check_out_date).getTime() - new Date(b.check_in_date).getTime()) / 86400000) || 1),
          total_amount: Number(b.channel_rate || 0),
          sync_status: 'pending',
        };
      });
      const { error: upErr } = await supabaseAdmin.from('channel_bookings')
        .upsert(bookingRows, { onConflict: 'channel_id,channel_booking_id' });
      if (upErr) { aggregate.failed += pulled.bookings.length; aggregate.errors.push(upErr.message); }
      else {
        aggregate.successful += pulled.bookings.length;
        if (adapter instanceof BookingComAdapter) {
          const ackRes = await adapter.acknowledgeBookings(pulled.bookings as PulledBookingWithMeta[]);
          aggregate.errors.push(...ackRes.errors);
          if (ackRes.ackedIds.length) {
            await supabaseAdmin.from('channel_bookings')
              .update({ ack_status: 'acked', acked_at: new Date().toISOString() })
              .eq('channel_id', channelId)
              .in('channel_booking_id', ackRes.ackedIds);
          }
        }
        const newSettings = { ...(channel.settings || {}), last_booking_pull: new Date().toISOString() };
        await supabaseAdmin.from('channel_connections').update({ settings: newSettings }).eq('id', channelId);
      }
    }
  }

  const finishedAt = new Date();
  const status = simulated ? 'simulated' : aggregate.failed === 0 ? 'success' : aggregate.successful > 0 ? 'partial' : 'failed';
  const ruids = adapter instanceof BookingComAdapter ? adapter.getCollectedRuids() : [];
  const { data: log, error: logError } = await supabaseAdmin.from('inventory_sync_log').insert({
    channel_id: channelId,
    sync_type: 'full',
    sync_start: startedAt.toISOString(),
    sync_end: finishedAt.toISOString(),
    records_processed: aggregate.processed,
    records_successful: aggregate.successful,
    records_failed: aggregate.failed,
    status,
    error_summary: aggregate.errors.length ? { errors: aggregate.errors.slice(0, 10) } : null,
    ruids,
    trigger_type: opts.trigger || 'manual',
  }).select().single();
  if (logError) throw new Error(logError.message);

  await supabaseAdmin.from('channel_connections').update({
    last_sync_at: finishedAt.toISOString(),
    last_sync_status: status,
    last_sync_error: aggregate.errors[0] || null,
  }).eq('id', channelId);

  return {
    simulated,
    status,
    processed: aggregate.processed,
    successful: aggregate.successful,
    failed: aggregate.failed,
    errors: aggregate.errors,
    log,
  };
}

export async function testChannelConnection(channelId: string, propertyId?: string) {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) throw new Error('Database not configured');
  let chQ = supabaseAdmin.from('channel_connections').select('*').eq('id', channelId);
  if (propertyId) chQ = chQ.eq('property_id', propertyId);
  const { data: channel, error } = await chQ.maybeSingle();
  if (error) throw new Error(error.message);
  if (!channel) throw Object.assign(new Error('Channel not found'), { code: 'not_found' });
  const adapter = resolveAdapter(channel as ChannelConnection, []);
  return adapter.testConnection();
}

// ── Scheduled runner ─────────────────────────────────────────────────────

const SYNC_TICK_MS = Number(process.env.CHANNEL_SYNC_TICK_MS) || 60_000;
const BOOKING_COM_POLL_MS = Number(process.env.BOOKING_COM_POLL_MS) || 20_000;
let syncTimer: ReturnType<typeof setInterval> | null = null;
let bookingComPollTimer: ReturnType<typeof setInterval> | null = null;
let syncRunning = false;
let bookingComPollRunning = false;

/** Fast 20s reservation-only poll for live Booking.com channels (pull + ACK). */
async function pollBookingComReservations() {
  if (bookingComPollRunning || !hasSupabaseAdminConfig || !supabaseAdmin) return;
  bookingComPollRunning = true;
  try {
    const { data: channels, error } = await supabaseAdmin
      .from('channel_connections')
      .select('*')
      .eq('active', true)
      .eq('test_mode', false)
      .eq('booking_sync_enabled', true);
    if (error || !channels) return;

    for (const ch of channels as ChannelConnection[]) {
      if (!isBookingComChannel(ch) || !hasChannelCredentials(ch)) continue;
      try {
        const { data: mappingRows } = await supabaseAdmin
          .from('channel_room_mapping')
          .select('*')
          .eq('channel_id', ch.id)
          .eq('active', true);
        const adapter = new BookingComAdapter(ch, (mappingRows || []) as ChannelRoomMapping[]);
        const since = ch.settings?.last_booking_pull || ch.last_sync_at || new Date(Date.now() - 86400000).toISOString();
        const pulled = await adapter.pullBookings(since);
        if (pulled.bookings.length > 0) {
          const rows = pulled.bookings.map(b => ({
            channel_booking_id: b.channel_booking_id,
            channel_confirmation_code: b.channel_confirmation_code,
            guest_name: b.guest_name,
            guest_email: b.guest_email,
            guest_phone: b.guest_phone,
            room_type_id: b.room_type_id,
            check_in_date: b.check_in_date,
            check_out_date: b.check_out_date,
            adults: b.adults,
            children: b.children,
            channel_rate: b.channel_rate,
            channel_currency: b.channel_currency,
            booking_status: b.booking_status,
            channel_raw_data: b.channel_raw_data,
            ruid: b.ruid || null,
            channel_id: ch.id,
            property_id: ch.property_id || null,
            nights: Math.max(1, Math.round((new Date(b.check_out_date).getTime() - new Date(b.check_in_date).getTime()) / 86400000) || 1),
            total_amount: Number(b.channel_rate || 0),
            sync_status: 'pending',
          }));
          const { error: upErr } = await supabaseAdmin
            .from('channel_bookings')
            .upsert(rows, { onConflict: 'channel_id,channel_booking_id' });
          if (!upErr) {
            const ackRes = await adapter.acknowledgeBookings(pulled.bookings);
            if (ackRes.ackedIds.length) {
              await supabaseAdmin.from('channel_bookings')
                .update({ ack_status: 'acked', acked_at: new Date().toISOString() })
                .eq('channel_id', ch.id)
                .in('channel_booking_id', ackRes.ackedIds);
            }
          }
        }
      } catch (e) {
        console.error(`[booking-com-poll] failed for ${ch.channel_code}:`, (e as Error).message);
      }
    }
  } finally {
    bookingComPollRunning = false;
  }
}

async function syncDueChannels() {
  if (syncRunning || !hasSupabaseAdminConfig || !supabaseAdmin) return;
  syncRunning = true;
  try {
    const { data: channels, error } = await supabaseAdmin
      .from('channel_connections')
      .select('*')
      .eq('active', true)
      .eq('test_mode', false);
    if (error || !channels) return;
    const now = Date.now();
    for (const ch of channels as ChannelConnection[]) {
      if (!hasChannelCredentials(ch)) continue;
      const due = !ch.last_sync_at || now - new Date(ch.last_sync_at).getTime() >= (ch.sync_interval_minutes || 30) * 60000;
      if (!due) continue;
      try {
        await runChannelSync(ch.id, { trigger: 'scheduled', propertyId: ch.property_id || undefined });
      } catch (e) {
        console.error(`[channel-sync] scheduled sync failed for ${ch.channel_code}:`, (e as Error).message);
      }
    }
  } finally {
    syncRunning = false;
  }
}

export function startChannelSyncScheduler() {
  if (!hasSupabaseAdminConfig) return;
  if (!syncTimer) {
    syncTimer = setInterval(() => { syncDueChannels().catch(e => console.error('[channel-sync] tick error:', e)); }, SYNC_TICK_MS);
    if (typeof syncTimer.unref === 'function') syncTimer.unref();
  }
  if (!bookingComPollTimer) {
    bookingComPollTimer = setInterval(() => { pollBookingComReservations().catch(e => console.error('[booking-com-poll] tick error:', e)); }, BOOKING_COM_POLL_MS);
    if (typeof bookingComPollTimer.unref === 'function') bookingComPollTimer.unref();
  }
}

export function stopChannelSyncScheduler() {
  if (syncTimer) { clearInterval(syncTimer); syncTimer = null; }
  if (bookingComPollTimer) { clearInterval(bookingComPollTimer); bookingComPollTimer = null; }
}

// ── Phase 2: Reporting & Promotions helpers ──────────────────────────────

export async function reportChannelReservationEvent(
  reservationId: string,
  action: 'cc_is_invalid' | 'cancel_reservation_invalid_cc' | 'is_no_show',
  opts: { waivedFees?: boolean } = {},
): Promise<{ reported: boolean; simulated?: boolean; ruid?: string | null; reason?: string }> {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) throw new Error('Database not configured');

  const { data: cb } = await supabaseAdmin
    .from('channel_bookings')
    .select('channel_id, channel_booking_id')
    .eq('reservation_id', reservationId)
    .maybeSingle();
  if (!cb) return { reported: false, reason: 'Reservation is not linked to an OTA channel booking' };

  const { data: channel } = await supabaseAdmin
    .from('channel_connections')
    .select('*')
    .eq('id', cb.channel_id)
    .maybeSingle();
  if (!channel || !isBookingComChannel(channel)) {
    return { reported: false, reason: 'Channel does not support Booking.com Reporting API' };
  }
  if (channel.test_mode || !hasChannelCredentials(channel)) {
    return { reported: false, simulated: true, reason: 'Channel is in test_mode or missing credentials' };
  }

  const adapter = new BookingComAdapter(channel as ChannelConnection, []);
  const result = await adapter.reportReservationEvent(cb.channel_booking_id, action, opts);
  return { reported: result.ok, ruid: result.ruid };
}

export async function pushPromotionToBookingChannels(
  promotionId: string,
  propertyId?: string,
): Promise<{ results: Array<{ channelId: string; channelName: string; ok: boolean; simulated?: boolean; ruid?: string | null; error?: string }> }> {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) throw new Error('Database not configured');

  let promoQ = supabaseAdmin.from('rms_promotions').select('*').eq('id', promotionId);
  if (propertyId) promoQ = promoQ.eq('property_id', propertyId);
  const { data: promo, error: promoErr } = await promoQ.maybeSingle();
  if (promoErr) throw new Error(promoErr.message);
  if (!promo) throw Object.assign(new Error('Promotion not found'), { code: 'not_found' });

  let chQ = supabaseAdmin.from('channel_connections').select('*').eq('active', true);
  if (propertyId || promo.property_id) chQ = chQ.eq('property_id', propertyId || promo.property_id);
  const { data: channels } = await chQ;

  const results: Array<{ channelId: string; channelName: string; ok: boolean; simulated?: boolean; ruid?: string | null; error?: string }> = [];
  for (const ch of (channels || []) as ChannelConnection[]) {
    if (!isBookingComChannel(ch)) continue;
    if (ch.test_mode || !hasChannelCredentials(ch)) {
      results.push({ channelId: ch.id, channelName: ch.channel_name, ok: true, simulated: true });
      continue;
    }
    try {
      const adapter = new BookingComAdapter(ch, []);
      const res = await adapter.syncPromotion({
        id: promo.id,
        name: promo.name,
        promo_type: promo.promo_type,
        discount: Number(promo.discount || 0),
        start_date: promo.start_date,
        end_date: promo.end_date,
        active: promo.status === 'active',
      });
      results.push({ channelId: ch.id, channelName: ch.channel_name, ok: res.ok, ruid: res.ruid });
    } catch (e: any) {
      results.push({ channelId: ch.id, channelName: ch.channel_name, ok: false, error: e?.message || 'Promotion sync failed' });
    }
  }
  return { results };
}

// ── Phase 3: Messaging, Guest Reviews & Payments (VCC) helpers ───────────

async function getLiveBookingComChannel(channelId: string, propertyId?: string) {
  let q = supabaseAdmin!.from('channel_connections').select('*').eq('id', channelId);
  if (propertyId) q = q.eq('property_id', propertyId);
  const { data: channel, error } = await q.maybeSingle();
  if (error) throw new Error(error.message);
  if (!channel) throw Object.assign(new Error('Channel not found'), { code: 'not_found' });
  if (!isBookingComChannel(channel)) throw Object.assign(new Error('Not a Booking.com channel'), { code: 'unsupported' });
  return channel as ChannelConnection;
}

export async function syncBookingComMessages(channelId: string, propertyId?: string) {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) throw new Error('Database not configured');
  const ch = await getLiveBookingComChannel(channelId, propertyId);
  if (ch.test_mode || !hasChannelCredentials(ch)) {
    return { simulated: true, imported: 0 };
  }

  const adapter = new BookingComAdapter(ch, []);
  const conversations = await adapter.fetchConversations();
  let imported = 0;

  for (const conv of conversations) {
    const convId = String(conv?.conversation_id || conv?.id || '');
    const latest = conv?.latest_message || conv?.last_message || conv?.messages?.[0];
    const msgId = String(latest?.message_id || latest?.id || '');
    const content = String(latest?.content || latest?.text || '').trim();
    if (!convId || !msgId || !content) continue;
    // Only import guest-authored messages
    if (String(latest?.sender?.type || '').toLowerCase() === 'property') continue;

    const { data: existing } = await supabaseAdmin
      .from('guest_communications')
      .select('id')
      .eq('external_source', 'booking_com')
      .eq('external_message_id', msgId)
      .maybeSingle();
    if (existing) continue;

    const extResId = conv?.reservation_id || conv?.context?.reservation_id || null;
    let reservationId: string | null = null;
    let guestId: string | null = null;
    let roomNumber: string | null = null;

    if (extResId) {
      const { data: cb } = await supabaseAdmin
        .from('channel_bookings')
        .select('reservation_id')
        .eq('channel_id', ch.id)
        .eq('channel_booking_id', String(extResId))
        .maybeSingle();
      reservationId = cb?.reservation_id || null;
      if (reservationId) {
        const { data: resv } = await supabaseAdmin
          .from('reservations')
          .select('guest_id, room_number')
          .eq('id', reservationId)
          .maybeSingle();
        guestId = resv?.guest_id || null;
        roomNumber = resv?.room_number || null;
      }
    }

    const { error: insErr } = await supabaseAdmin.from('guest_communications').insert({
      guest_id: guestId,
      reservation_id: reservationId,
      room_number: roomNumber,
      message: content,
      message_type: 'Inquiry',
      status: 'Open',
      external_source: 'booking_com',
      external_conversation_id: convId,
      external_message_id: msgId,
    });
    if (!insErr) imported++;
  }

  return { simulated: false, imported, conversations: conversations.length };
}

export async function replyToBookingComMessage(communicationId: string, replyText: string): Promise<{ sent: boolean; error?: string }> {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return { sent: false };
  const { data: comm } = await supabaseAdmin
    .from('guest_communications')
    .select('external_source, external_conversation_id, reservation_id')
    .eq('id', communicationId)
    .maybeSingle();

  if (comm?.external_source !== 'booking_com' || !comm?.external_conversation_id) {
    return { sent: false };
  }

  let ch: ChannelConnection | null = null;
  if (comm.reservation_id) {
    const { data: cb } = await supabaseAdmin
      .from('channel_bookings')
      .select('channel_id')
      .eq('reservation_id', comm.reservation_id)
      .maybeSingle();
    if (cb?.channel_id) {
      const { data } = await supabaseAdmin.from('channel_connections').select('*').eq('id', cb.channel_id).maybeSingle();
      ch = data as ChannelConnection | null;
    }
  }
  if (!ch) {
    const { data } = await supabaseAdmin
      .from('channel_connections')
      .select('*')
      .eq('active', true)
      .eq('test_mode', false)
      .in('channel_code', ['BOOKING', 'BOOKING_COM'])
      .limit(1)
      .maybeSingle();
    ch = data as ChannelConnection | null;
  }

  if (!ch || ch.test_mode || !hasChannelCredentials(ch)) {
    return { sent: false, error: 'No live Booking.com channel configured' };
  }

  try {
    const adapter = new BookingComAdapter(ch, []);
    await adapter.sendConversationMessage(comm.external_conversation_id, replyText);
    return { sent: true };
  } catch (e: any) {
    return { sent: false, error: e?.message || 'Booking.com message reply failed' };
  }
}

export async function syncBookingComReviews(channelId: string, opts: { propertyId?: string; fromDate?: string } = {}) {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) throw new Error('Database not configured');
  const ch = await getLiveBookingComChannel(channelId, opts.propertyId);
  if (ch.test_mode || !hasChannelCredentials(ch)) {
    return { simulated: true, imported: 0 };
  }

  const adapter = new BookingComAdapter(ch, []);
  const reviews = await adapter.fetchReviews(opts.fromDate);
  let imported = 0;

  for (const rev of reviews) {
    const revId = String(rev?.review_id || rev?.id || '');
    if (!revId) continue;

    const { data: existing } = await supabaseAdmin
      .from('guest_feedback')
      .select('id')
      .eq('external_source', 'booking_com')
      .eq('external_review_id', revId)
      .maybeSingle();
    if (existing) continue;

    const rawScore = Number(rev?.scoring?.review_score ?? rev?.score ?? 0);
    // Booking.com scores are 1-10; normalize to 1-5 integer for guest_feedback
    const rating = rawScore > 5 ? Math.max(1, Math.min(5, Math.round(rawScore / 2))) : Math.max(1, Math.min(5, Math.round(rawScore || 5)));
    const comments = [rev?.content?.headline, rev?.content?.positive, rev?.content?.negative]
      .filter(Boolean)
      .join(' | ')
      .trim() || 'Booking.com Guest Review';

    const { error: insErr } = await supabaseAdmin.from('guest_feedback').insert({
      property_id: ch.property_id || opts.propertyId || null,
      category: 'Stay',
      rating,
      comments,
      external_source: 'booking_com',
      external_review_id: revId,
      property_reply: rev?.reply?.text || null,
      replied_at: rev?.reply?.created_timestamp || null,
    });
    if (!insErr) imported++;
  }

  return { simulated: false, imported, totalFetched: reviews.length };
}

export async function syncBookingComReservationPayment(reservationId: string) {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) throw new Error('Database not configured');
  const { data: cb } = await supabaseAdmin
    .from('channel_bookings')
    .select('id, channel_id, channel_booking_id, vcc_details, payout_type')
    .eq('reservation_id', reservationId)
    .maybeSingle();
  if (!cb) return { synced: false, reason: 'Reservation is not linked to an OTA channel booking' };

  const { data: ch } = await supabaseAdmin
    .from('channel_connections')
    .select('*')
    .eq('id', cb.channel_id)
    .maybeSingle();
  if (!ch || !isBookingComChannel(ch)) {
    return { synced: false, reason: 'Channel is not Booking.com' };
  }
  if (ch.test_mode || !hasChannelCredentials(ch)) {
    return { synced: false, simulated: true, vcc_details: cb.vcc_details, payout_type: cb.payout_type };
  }

  const adapter = new BookingComAdapter(ch as ChannelConnection, []);
  const [payout, vcc] = await Promise.all([
    adapter.fetchReservationPayout(cb.channel_booking_id).catch(() => null),
    adapter.fetchReservationVcc(cb.channel_booking_id).catch(() => null),
  ]);

  const payoutType = payout?.payout_type || (vcc ? 'VCC' : null);
  // Store only safe VCC metadata (activation, balance, expiry, card_type) — never raw PAN/CVC
  const safeVcc = vcc ? {
    vcc_id: vcc.vcc_id || vcc.id || null,
    card_type: vcc.card_type || null,
    status: vcc.status || null,
    activation_date: vcc.activation_date || null,
    expiration_date: vcc.expiration_date || null,
    balance: vcc.balance ?? vcc.amount ?? null,
    currency: vcc.currency || null,
    last4: vcc.card_number ? String(vcc.card_number).slice(-4) : null,
    synced_at: new Date().toISOString(),
  } : cb.vcc_details;

  await supabaseAdmin
    .from('channel_bookings')
    .update({ payout_type: payoutType, vcc_details: safeVcc, updated_at: new Date().toISOString() })
    .eq('id', cb.id);

  return { synced: true, payout_type: payoutType, payout, vcc: safeVcc };
}
