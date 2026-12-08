/**
 * Booking.com Connectivity Adapter (OTA 2003B XML + Token-Based Auth).
 *
 * Implements Booking.com's Connectivity API specifications:
 *  - Token-Based Authentication (Machine Account JWT, 1h TTL, 30 req/hr limit)
 *  - ARI: OTA_HotelAvailNotif & OTA_HotelRateAmountNotif (monthly-batched, RUID logging)
 *  - Reservations: OTA_HotelResNotif & OTA_HotelResModifyNotif (pull + explicit POST ACK)
 *
 * Designed to plug into channelSync.ts via resolveAdapter().
 */

import { XMLParser } from 'fast-xml-parser';
import type {
  ChannelAdapter,
  ChannelBooking,
  ChannelConnection,
  ChannelRoomMapping,
  SyncOutcome,
} from './channelSync';

const SUPPLY_XML_BASE = 'https://supply-xml.booking.com/hotels/ota';
const SECURE_SUPPLY_XML_BASE = 'https://secure-supply-xml.booking.com/hotels/ota';
const TOKEN_EXCHANGE_URL = 'https://connectivity-authentication.booking.com/token-based-authentication/exchange';
const DEFAULT_TIMEOUT_MS = 20_000;
const TOKEN_SAFETY_BUFFER_MS = 5 * 60_000; // Refresh 5 min before 1h expiry

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  parseAttributeValue: false,
  trimValues: true,
});

// ── JWT Token Cache (per machine account) ────────────────────────────────

interface CachedToken {
  token: string;
  expiresAt: number;
}

const tokenCache = new Map<string, CachedToken>();
const inflightTokenRequests = new Map<string, Promise<string>>();

async function fetchMachineAccountJwt(
  clientId: string,
  clientSecret: string,
  tokenUrl: string,
  timeoutMs: number,
): Promise<string> {
  const cacheKey = `${tokenUrl}|${clientId}`;
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.expiresAt - TOKEN_SAFETY_BUFFER_MS > Date.now()) {
    return cached.token;
  }

  const inflight = inflightTokenRequests.get(cacheKey);
  if (inflight) return inflight;

  const promise = (async () => {
    try {
      const res = await fetch(tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ client_id: clientId, client_secret: clientSecret }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || !data?.jwt) {
        throw new Error(`Booking.com token exchange failed (HTTP ${res.status}): ${data?.error || data?.message || 'missing jwt'}`);
      }
      const ttlMs = (Number(data.expires_in) || 3600) * 1000;
      tokenCache.set(cacheKey, { token: data.jwt, expiresAt: Date.now() + ttlMs });
      return String(data.jwt);
    } finally {
      inflightTokenRequests.delete(cacheKey);
    }
  })();

  inflightTokenRequests.set(cacheKey, promise);
  return promise;
}

// ── XML & RUID Helpers ───────────────────────────────────────────────────

export function escapeXml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function extractRuid(xmlText: string): string | null {
  const match = xmlText.match(/<!--\s*RUID:\s*([^\s>]+)\s*-->/i);
  return match ? match[1] : null;
}

function asArray<T>(val: T | T[] | undefined | null): T[] {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

function parseOtaErrors(parsed: any): string[] {
  const root = Object.values(parsed || {})[0] as any;
  if (!root) return ['Empty XML response'];
  const errors = asArray(root?.Errors?.Error);
  return errors.map((e: any) => {
    const code = e?.['@_Code'] ? `[${e['@_Code']}] ` : '';
    const msg = e?.['#text'] || e?.['@_ShortText'] || 'Unknown Booking.com OTA error';
    return `${code}${msg}`;
  });
}

// ── Monthly Batching & Date-Range Compression ────────────────────────────

interface DailyInventoryItem {
  room_code: string;
  rate_plan_code?: string | null;
  date: string; // YYYY-MM-DD
  available_rooms: number;
  stop_sell?: boolean;
  min_los?: number | null;
  max_los?: number | null;
  cta?: boolean;
  ctd?: boolean;
}

interface DailyRateItem {
  room_code: string;
  rate_plan_code?: string | null;
  date: string; // YYYY-MM-DD
  rate: number;
  currency: string;
  guests?: number;
}

function nextDayIso(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Group daily items by YYYY-MM (Booking.com requires <=1 month per ARI request). */
function groupByMonth<T extends { date: string }>(items: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const ym = item.date.slice(0, 7);
    const list = map.get(ym);
    if (list) list.push(item);
    else map.set(ym, [item]);
  }
  return map;
}

/** Merge consecutive identical inventory days into [start, end] ranges. */
function compressInventoryRanges(items: DailyInventoryItem[]) {
  const sorted = [...items].sort((a, b) =>
    `${a.room_code}|${a.rate_plan_code || ''}|${a.date}`.localeCompare(`${b.room_code}|${b.rate_plan_code || ''}|${b.date}`),
  );
  const ranges: Array<DailyInventoryItem & { end: string }> = [];
  for (const item of sorted) {
    const prev = ranges[ranges.length - 1];
    const sameKey =
      prev &&
      prev.room_code === item.room_code &&
      (prev.rate_plan_code || '') === (item.rate_plan_code || '') &&
      prev.available_rooms === item.available_rooms &&
      Boolean(prev.stop_sell) === Boolean(item.stop_sell) &&
      (prev.min_los ?? null) === (item.min_los ?? null) &&
      (prev.max_los ?? null) === (item.max_los ?? null) &&
      Boolean(prev.cta) === Boolean(item.cta) &&
      Boolean(prev.ctd) === Boolean(item.ctd) &&
      nextDayIso(prev.end) === item.date;

    if (sameKey) {
      prev.end = item.date;
    } else {
      ranges.push({ ...item, end: item.date });
    }
  }
  return ranges;
}

/** Merge consecutive identical rate days into [start, end] ranges. */
function compressRateRanges(items: DailyRateItem[]) {
  const sorted = [...items].sort((a, b) =>
    `${a.room_code}|${a.rate_plan_code || ''}|${a.date}`.localeCompare(`${b.room_code}|${b.rate_plan_code || ''}|${b.date}`),
  );
  const ranges: Array<DailyRateItem & { end: string }> = [];
  for (const item of sorted) {
    const prev = ranges[ranges.length - 1];
    const sameKey =
      prev &&
      prev.room_code === item.room_code &&
      (prev.rate_plan_code || '') === (item.rate_plan_code || '') &&
      prev.rate === item.rate &&
      prev.currency === item.currency &&
      (prev.guests ?? 2) === (item.guests ?? 2) &&
      nextDayIso(prev.end) === item.date;

    if (sameKey) {
      prev.end = item.date;
    } else {
      ranges.push({ ...item, end: item.date });
    }
  }
  return ranges;
}

// ── Booking.com Adapter ──────────────────────────────────────────────────

export interface PulledBookingWithMeta extends ChannelBooking {
  res_type: 'new' | 'modify';
  ruid?: string | null;
}

export class BookingComAdapter implements ChannelAdapter {
  private lastRuids: string[] = [];

  constructor(
    private channel: ChannelConnection,
    private mappings: ChannelRoomMapping[],
  ) {}

  private settings(): Record<string, any> { return this.channel.settings || {}; }
  private credentials(): Record<string, any> { return this.channel.credentials || {}; }
  private timeout(): number { return Number(this.settings().timeout_ms) || DEFAULT_TIMEOUT_MS; }

  private hotelCode(): string {
    return String(this.settings().hotel_code || this.credentials().hotel_code || this.channel.channel_code);
  }

  private partnerId(): string {
    return String(this.credentials().client_id || this.credentials().api_key || this.credentials().requestor_id || this.settings().partner_id || this.hotelCode());
  }

  private supplyBase(): string {
    const ep = (this.channel.api_endpoint || '').replace(/\/+$/, '');
    return ep && !ep.includes('example.com') ? ep : SUPPLY_XML_BASE;
  }

  private secureBase(): string {
    const ep = (this.settings().secure_endpoint || '').replace(/\/+$/, '');
    return ep || SECURE_SUPPLY_XML_BASE;
  }

  public getCollectedRuids(): string[] {
    return [...this.lastRuids];
  }

  private async getAuthHeader(): Promise<Record<string, string>> {
    const c = this.credentials();
    const s = this.settings();

    if (s.auth === 'basic' && c.username) {
      return { Authorization: `Basic ${Buffer.from(`${c.username}:${c.password || ''}`).toString('base64')}` };
    }
    const clientId = c.client_id || c.api_key;
    const clientSecret = c.client_secret || c.api_secret;
    if (clientId && clientSecret) {
      const tokenUrl = s.token_endpoint || TOKEN_EXCHANGE_URL;
      const jwt = await fetchMachineAccountJwt(clientId, clientSecret, tokenUrl, this.timeout());
      return { Authorization: `Bearer ${jwt}` };
    }
    if (c.token || c.jwt || c.access_token) {
      return { Authorization: `Bearer ${c.token || c.jwt || c.access_token}` };
    }
    if (c.username && c.password) {
      return { Authorization: `Basic ${Buffer.from(`${c.username}:${c.password}`).toString('base64')}` };
    }
    return {};
  }

  private async sendXml(method: 'GET' | 'POST', url: string, xmlBody?: string): Promise<{ parsed: any; ruid: string | null; raw: string }> {
    const auth = await this.getAuthHeader();
    const res = await fetch(url, {
      method,
      headers: {
        'Accept-Version': '1.1',
        'Content-Type': 'application/xml; charset=utf-8',
        Accept: 'application/xml',
        ...auth,
      },
      body: xmlBody,
      signal: AbortSignal.timeout(this.timeout()),
    });

    const raw = await res.text();
    const ruid = extractRuid(raw);
    if (ruid) this.lastRuids.push(ruid);

    if (!res.ok) {
      throw new Error(`${method} ${url} → HTTP ${res.status}${ruid ? ` (RUID:${ruid})` : ''}: ${raw.slice(0, 300)}`);
    }

    const parsed = raw.trim() ? xmlParser.parse(raw) : {};
    const errs = parseOtaErrors(parsed);
    if (errs.length > 0) {
      throw new Error(`Booking.com OTA error${ruid ? ` (RUID:${ruid})` : ''}: ${errs.join('; ')}`);
    }
    return { parsed, ruid, raw };
  }

  async testConnection(): Promise<{ ok: boolean; error?: string }> {
    try {
      const url = `${this.secureBase()}/OTA_HotelResNotif?hotel_ids=${encodeURIComponent(this.hotelCode())}`;
      await this.sendXml('GET', url);
      return { ok: true };
    } catch (e: any) {
      return { ok: false, error: e?.message || 'Booking.com connection test failed' };
    }
  }

  async pushInventory(items: Record<string, any>[]): Promise<SyncOutcome> {
    if (!items.length) return { processed: 0, successful: 0, failed: 0, errors: [] };

    const mapByRoom = new Map(this.mappings.map(m => [m.channel_room_code, m]));
    const daily: DailyInventoryItem[] = items
      .filter(i => i.room_code && i.date)
      .map(i => {
        const mapping = mapByRoom.get(i.room_code);
        return {
          room_code: String(i.room_code),
          rate_plan_code: i.rate_plan_code || mapping?.channel_rate_plan_code || null,
          date: String(i.date),
          // Booking.com caps BookingLimit at 254
          available_rooms: Math.max(0, Math.min(254, Math.floor(Number(i.available_rooms ?? 0)))),
          stop_sell: Boolean(i.stop_sell),
          min_los: i.min_los ?? null,
          max_los: i.max_los ?? null,
          cta: Boolean(i.cta),
          ctd: Boolean(i.ctd),
        };
      });

    const monthlyBatches = groupByMonth(daily);
    const url = this.settings().endpoints?.inventory || `${this.supplyBase()}/OTA_HotelAvailNotif`;
    let processed = 0, successful = 0, failed = 0;
    const errors: string[] = [];

    for (const [, monthItems] of monthlyBatches) {
      const ranges = compressInventoryRanges(monthItems);
      const messagesXml = ranges.map(r => {
        const rateAttr = r.rate_plan_code ? ` RatePlanCode="${escapeXml(r.rate_plan_code)}"` : '';
        const statusAttrs = r.stop_sell
          ? ' Status="Close"'
          : ' Status="Open"';
        const losNodes: string[] = [];
        if (r.min_los) losNodes.push(`<LengthOfStay MinMaxMessageType="SetMinLOS" Time="${r.min_los}" TimeUnit="Day"/>`);
        if (r.max_los) losNodes.push(`<LengthOfStay MinMaxMessageType="SetMaxLOS" Time="${r.max_los}" TimeUnit="Day"/>`);
        const losXml = losNodes.length ? `<LengthsOfStay>${losNodes.join('')}</LengthsOfStay>` : '';
        const ctaAttr = r.cta ? ' Restriction="Arrival"' : r.ctd ? ' Restriction="Departure"' : '';
        const restrXml = `<RestrictionStatus${statusAttrs}${ctaAttr}/>`;

        return `<AvailStatusMessage BookingLimit="${r.available_rooms}">` +
          `<StatusApplicationControl Start="${escapeXml(r.date)}" End="${escapeXml(r.end)}" InvTypeCode="${escapeXml(r.room_code)}"${rateAttr}/>` +
          `${losXml}${restrXml}</AvailStatusMessage>`;
      }).join('');

      const xml = `<?xml version="1.0" encoding="UTF-8"?>` +
        `<OTA_HotelAvailNotifRQ xmlns="http://www.opentravel.org/OTA/2003/05" Version="3.0">` +
        `<POS><Source><RequestorID ID="${escapeXml(this.partnerId())}"/></Source></POS>` +
        `<AvailStatusMessages HotelCode="${escapeXml(this.hotelCode())}">${messagesXml}</AvailStatusMessages>` +
        `</OTA_HotelAvailNotifRQ>`;

      processed += monthItems.length;
      try {
        await this.sendXml('POST', url, xml);
        successful += monthItems.length;
      } catch (e: any) {
        failed += monthItems.length;
        errors.push(e?.message || 'OTA_HotelAvailNotif failed');
      }
    }

    return { processed, successful, failed, errors };
  }

  async pushRates(items: Record<string, any>[]): Promise<SyncOutcome> {
    if (!items.length) return { processed: 0, successful: 0, failed: 0, errors: [] };

    const mapByRoom = new Map(this.mappings.map(m => [m.channel_room_code, m]));
    const daily: DailyRateItem[] = [];
    for (const i of items) {
      if (!i.room_code) continue;
      const mapping = mapByRoom.get(i.room_code);
      const ratePlanCode = i.rate_plan_code || mapping?.channel_rate_plan_code || null;
      if (i.date) {
        daily.push({
          room_code: String(i.room_code),
          rate_plan_code: ratePlanCode,
          date: String(i.date),
          rate: Number(i.rate ?? 0),
          currency: String(i.currency || 'USD'),
          guests: Number(i.guests ?? 2),
        });
      } else if (i.start_date && i.end_date) {
        // Expand flat start_date..end_date span into daily items so monthly batching works
        const cur = new Date(`${i.start_date}T00:00:00Z`);
        const end = new Date(`${i.end_date}T00:00:00Z`);
        while (cur <= end) {
          daily.push({
            room_code: String(i.room_code),
            rate_plan_code: ratePlanCode,
            date: cur.toISOString().slice(0, 10),
            rate: Number(i.rate ?? 0),
            currency: String(i.currency || 'USD'),
            guests: Number(i.guests ?? 2),
          });
          cur.setUTCDate(cur.getUTCDate() + 1);
        }
      }
    }

    const monthlyBatches = groupByMonth(daily);
    const url = this.settings().endpoints?.rates || `${this.supplyBase()}/OTA_HotelRateAmountNotif`;
    let processed = 0, successful = 0, failed = 0;
    const errors: string[] = [];

    for (const [, monthItems] of monthlyBatches) {
      const ranges = compressRateRanges(monthItems);
      const messagesXml = ranges.map(r => {
        const rateAttr = r.rate_plan_code ? ` RatePlanCode="${escapeXml(r.rate_plan_code)}"` : '';
        return `<RateAmountMessage>` +
          `<StatusApplicationControl Start="${escapeXml(r.date)}" End="${escapeXml(r.end)}" InvTypeCode="${escapeXml(r.room_code)}"${rateAttr}/>` +
          `<Rates><Rate><BaseByGuestAmts>` +
          `<BaseByGuestAmt AmountBeforeTax="${r.rate.toFixed(2)}" CurrencyCode="${escapeXml(r.currency)}" NumberOfGuests="${r.guests ?? 2}"/>` +
          `</BaseByGuestAmts></Rate></Rates></RateAmountMessage>`;
      }).join('');

      const xml = `<?xml version="1.0" encoding="UTF-8"?>` +
        `<OTA_HotelRateAmountNotifRQ xmlns="http://www.opentravel.org/OTA/2003/05" Version="3.0">` +
        `<POS><Source><RequestorID ID="${escapeXml(this.partnerId())}"/></Source></POS>` +
        `<RateAmountMessages HotelCode="${escapeXml(this.hotelCode())}">${messagesXml}</RateAmountMessages>` +
        `</OTA_HotelRateAmountNotifRQ>`;

      processed += monthItems.length;
      try {
        await this.sendXml('POST', url, xml);
        successful += monthItems.length;
      } catch (e: any) {
        failed += monthItems.length;
        errors.push(e?.message || 'OTA_HotelRateAmountNotif failed');
      }
    }

    return { processed, successful, failed, errors };
  }

  async pullBookings(_sinceIso: string): Promise<{ bookings: PulledBookingWithMeta[]; errors: string[] }> {
    const bookings: PulledBookingWithMeta[] = [];
    const errors: string[] = [];
    const roomMapByCode = new Map(this.mappings.map(m => [m.channel_room_code, m.our_room_type_id]));

    const pullQueue = async (resType: 'new' | 'modify') => {
      const endpoint = resType === 'new' ? 'OTA_HotelResNotif' : 'OTA_HotelResModifyNotif';
      const url = `${this.secureBase()}/${endpoint}?hotel_ids=${encodeURIComponent(this.hotelCode())}`;
      try {
        const { parsed, ruid } = await this.sendXml('GET', url);
        const root = parsed?.OTA_HotelResNotifRQ || parsed?.OTA_HotelResModifyNotifRQ;
        const list = asArray(root?.HotelReservations?.HotelReservation);
        for (const hr of list) {
          const booking = this.mapHotelReservation(hr, resType, roomMapByCode, ruid);
          if (booking) bookings.push(booking);
        }
      } catch (e: any) {
        errors.push(`${endpoint}: ${e?.message || 'pull failed'}`);
      }
    };

    await pullQueue('new');
    await pullQueue('modify');

    return { bookings, errors };
  }

  private mapHotelReservation(
    hr: any,
    resType: 'new' | 'modify',
    roomMapByCode: Map<string, string>,
    ruid: string | null,
  ): PulledBookingWithMeta | null {
    const uniqueId = asArray(hr?.UniqueID).find((u: any) => u?.['@_ID']) || hr?.UniqueID;
    const resId = String(
      uniqueId?.['@_ID'] ||
      hr?.ResGlobalInfo?.HotelReservationIDs?.HotelReservationID?.['@_ResID_Value'] ||
      '',
    );
    if (!resId) return null;

    const statusAttr = String(hr?.['@_ResStatus'] || '').toLowerCase();
    const bookingStatus =
      statusAttr.includes('cancel') ? 'cancelled' :
      resType === 'modify' || statusAttr.includes('modif') ? 'modified' :
      'confirmed';

    const roomStays = asArray(hr?.RoomStays?.RoomStay);
    const firstStay = roomStays[0] || {};
    const roomCode = String(asArray(firstStay?.RoomTypes?.RoomType)[0]?.['@_RoomTypeCode'] || '');
    const roomTypeId = roomMapByCode.get(roomCode) || null;

    const timeSpan = firstStay?.TimeSpan || {};
    const checkIn = String(timeSpan?.['@_Start'] || '').slice(0, 10);
    const checkOut = String(timeSpan?.['@_End'] || '').slice(0, 10);
    if (!checkIn || !checkOut) return null;

    const guestCounts = asArray(firstStay?.GuestCounts?.GuestCount);
    const adults = Number(guestCounts.find((g: any) => g?.['@_AgeQualifyingCode'] === '10')?.['@_Count'] ?? 1);
    const children = Number(guestCounts.find((g: any) => g?.['@_AgeQualifyingCode'] === '8')?.['@_Count'] ?? 0);

    const firstGuest = asArray(hr?.ResGuests?.ResGuest)[0]?.Profiles?.ProfileInfo?.Profile?.Customer || {};
    const person = firstGuest?.PersonName || {};
    const guestName = [person?.GivenName, person?.Surname].filter(Boolean).join(' ').trim() || 'Booking.com Guest';
    const guestEmail = firstGuest?.Email?.['#text'] || (typeof firstGuest?.Email === 'string' ? firstGuest.Email : null);
    const guestPhone = firstGuest?.Telephone?.['@_PhoneNumber'] || null;

    const total = firstStay?.Total || hr?.ResGlobalInfo?.Total || {};
    const channelRate = Number(total?.['@_AmountAfterTax'] ?? total?.['@_AmountBeforeTax'] ?? 0);
    const currency = String(total?.['@_CurrencyCode'] || 'USD');

    return {
      channel_booking_id: resId,
      channel_confirmation_code: resId,
      guest_name: guestName,
      guest_email: guestEmail,
      guest_phone: guestPhone,
      room_type_id: roomTypeId,
      check_in_date: checkIn,
      check_out_date: checkOut,
      adults,
      children,
      channel_rate: channelRate,
      channel_currency: currency,
      booking_status: bookingStatus,
      channel_raw_data: hr,
      res_type: resType,
      ruid,
    };
  }

  /**
   * Acknowledge pulled reservations so Booking.com removes them from the queue.
   * Must only be called AFTER persisting to channel_bookings.
   */
  async acknowledgeBookings(bookings: Array<{ channel_booking_id: string; res_type?: 'new' | 'modify' }>): Promise<{ ackedIds: string[]; errors: string[] }> {
    const ackedIds: string[] = [];
    const errors: string[] = [];

    for (const resType of ['new', 'modify'] as const) {
      const batch = bookings.filter(b => (b.res_type || 'new') === resType);
      if (!batch.length) continue;

      const endpoint = resType === 'new' ? 'OTA_HotelResNotif' : 'OTA_HotelResModifyNotif';
      const rootTag = resType === 'new' ? 'OTA_HotelResNotifRQ' : 'OTA_HotelResModifyNotifRQ';
      const resXml = batch.map(b =>
        `<HotelReservation><UniqueID Type="14" ID="${escapeXml(b.channel_booking_id)}"/></HotelReservation>`,
      ).join('');
      const xml = `<?xml version="1.0" encoding="UTF-8"?>` +
        `<${rootTag} xmlns="http://www.opentravel.org/OTA/2003/05" Version="3.0">` +
        `<HotelReservations>${resXml}</HotelReservations>` +
        `</${rootTag}>`;

      try {
        await this.sendXml('POST', `${this.secureBase()}/${endpoint}`, xml);
        ackedIds.push(...batch.map(b => b.channel_booking_id));
      } catch (e: any) {
        errors.push(`${endpoint} ACK: ${e?.message || 'ack failed'}`);
      }
    }

    return { ackedIds, errors };
  }

  /**
   * Booking.com Reporting API (POST /hotels/xml/reporting).
   * Reports invalid credit cards (cc_is_invalid / cancel_reservation_invalid_cc)
   * or guest no-shows (is_no_show).
   */
  async reportReservationEvent(
    channelBookingId: string,
    action: 'cc_is_invalid' | 'cancel_reservation_invalid_cc' | 'is_no_show',
    opts: { waivedFees?: boolean } = {},
  ): Promise<{ ok: boolean; ruid: string | null; status: string }> {
    const url = this.settings().endpoints?.reporting || `${this.supplyBase().replace(/\/ota$/, '')}/xml/reporting`;
    const reportNode = action === 'is_no_show'
      ? `<report waived_fees="${opts.waivedFees ? 'yes' : 'no'}">is_no_show</report>`
      : `<report>${action}</report>`;
    const xml = `<?xml version="1.0" encoding="UTF-8"?>` +
      `<request><reservation_id>${escapeXml(channelBookingId)}</reservation_id>${reportNode}</request>`;

    const { parsed, ruid } = await this.sendXml('POST', url, xml);
    const status = String(parsed?.response?.status || parsed?.status || 'enqueued');
    return { ok: true, ruid, status };
  }

  /**
   * Booking.com Promotions API (POST / DELETE /hotels/xml/promotions).
   * Pushes active RMS promotions or deletes inactive ones.
   */
  async syncPromotion(promo: {
    id?: string;
    external_id?: string | null;
    name: string;
    promo_type?: string | null;
    discount: number;
    start_date?: string | null;
    end_date?: string | null;
    active?: boolean;
  }): Promise<{ ok: boolean; ruid: string | null }> {
    const baseXml = this.supplyBase().replace(/\/ota$/, '/xml');
    const url = this.settings().endpoints?.promotions || `${baseXml}/promotions`;
    const promoId = promo.external_id || promo.id || promo.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');

    if (promo.active === false) {
      const delUrl = `${url}?id=${encodeURIComponent(promoId)}&hotel_id=${encodeURIComponent(this.hotelCode())}`;
      const auth = await this.getAuthHeader();
      const res = await fetch(delUrl, {
        method: 'DELETE',
        headers: { 'Accept-Version': '1.1', Accept: 'application/xml', ...auth },
        signal: AbortSignal.timeout(this.timeout()),
      });
      const raw = await res.text();
      const ruid = extractRuid(raw);
      if (!res.ok) throw new Error(`DELETE ${delUrl} → HTTP ${res.status}: ${raw.slice(0, 200)}`);
      return { ok: true, ruid };
    }

    const typeMap: Record<string, string> = {
      early_booker: 'early_booker',
      last_minute: 'last_minute',
      mobile: 'mobile',
      discount: 'basic',
    };
    const bType = typeMap[String(promo.promo_type || 'discount').toLowerCase()] || 'basic';
    const start = promo.start_date || new Date().toISOString().slice(0, 10);
    const end = promo.end_date || new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);

    const xml = `<?xml version="1.0" encoding="UTF-8"?>` +
      `<request>` +
      `<promotion id="${escapeXml(promoId)}" hotel_id="${escapeXml(this.hotelCode())}" type="${escapeXml(bType)}" name="${escapeXml(promo.name)}">` +
      `<discount value="${Math.max(1, Math.min(90, Number(promo.discount) || 10))}"/>` +
      `<stay_dates><date_range start="${escapeXml(start)}" end="${escapeXml(end)}"/></stay_dates>` +
      `<active>1</active>` +
      `</promotion>` +
      `</request>`;

    const { ruid } = await this.sendXml('POST', url, xml);
    return { ok: true, ruid };
  }

  // ── Phase 3: REST JSON helper (Messaging, Guest Reviews, Payments v1.2) ──

  private restBase(): string {
    return this.supplyBase().replace(/\/hotels\/ota$/, '');
  }

  private async sendJson(
    method: 'GET' | 'POST',
    url: string,
    body?: unknown,
    extraHeaders: Record<string, string> = {},
  ): Promise<any> {
    const auth = await this.getAuthHeader();
    const res = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...auth,
        ...extraHeaders,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeout()),
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`${method} ${url} → HTTP ${res.status}: ${text.slice(0, 300)}`);
    }
    try { return text ? JSON.parse(text) : {}; } catch { return {}; }
  }

  /** Messaging API: list property conversations (most recent messages). */
  async fetchConversations(): Promise<any[]> {
    const url = this.settings().endpoints?.messaging_conversations ||
      `${this.restBase()}/messaging/properties/${encodeURIComponent(this.hotelCode())}/conversations`;
    const json = await this.sendJson('GET', url);
    return Array.isArray(json?.data) ? json.data : Array.isArray(json?.conversations) ? json.conversations : Array.isArray(json) ? json : [];
  }

  /** Messaging API: post a reply to an existing guest conversation. */
  async sendConversationMessage(conversationId: string, text: string): Promise<any> {
    const base = this.settings().endpoints?.messaging_conversations ||
      `${this.restBase()}/messaging/properties/${encodeURIComponent(this.hotelCode())}/conversations`;
    const url = `${base.replace(/\/+$/, '')}/${encodeURIComponent(conversationId)}`;
    return this.sendJson('POST', url, { message: { content: text } });
  }

  /** Guest Review API: retrieve property reviews. */
  async fetchReviews(fromDate?: string, limit = 20): Promise<any[]> {
    const base = this.settings().endpoints?.reviews ||
      `${this.restBase()}/review-api/properties/${encodeURIComponent(this.hotelCode())}/reviews`;
    const params = new URLSearchParams({ limit: String(limit) });
    if (fromDate) params.set('from_date', fromDate);
    const json = await this.sendJson('GET', `${base}?${params.toString()}`);
    return Array.isArray(json?.reviews) ? json.reviews : Array.isArray(json?.data) ? json.data : Array.isArray(json) ? json : [];
  }

  /** Guest Review API: post a public property reply to a guest review. */
  async replyToReview(reviewId: string, reply: string): Promise<any> {
    const base = this.settings().endpoints?.reviews ||
      `${this.restBase()}/review-api/properties/${encodeURIComponent(this.hotelCode())}/reviews`;
    return this.sendJson('POST', `${base}/${encodeURIComponent(reviewId)}`, { reply });
  }

  /** Payments API v1.2: retrieve reservation payout breakdown. */
  async fetchReservationPayout(channelBookingId: string): Promise<any> {
    const base = this.settings().endpoints?.payments || `${this.restBase()}/connectivity-payments`;
    const url = `${base.replace(/\/+$/, '')}/reservations/${encodeURIComponent(channelBookingId)}`;
    return this.sendJson('GET', url, undefined, { 'accept-version': '1.2' });
  }

  /** Payments API v1.2: retrieve Virtual Credit Card (VCC) details for a reservation. */
  async fetchReservationVcc(channelBookingId: string): Promise<any> {
    const base = this.settings().endpoints?.payments || `${this.restBase()}/connectivity-payments`;
    const url = `${base.replace(/\/+$/, '')}/reservations/${encodeURIComponent(channelBookingId)}/payout/vcc`;
    return this.sendJson('GET', url, undefined, { 'accept-version': '1.2' });
  }
}
