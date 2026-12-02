/**
 * Interactive demo mode — "Try Demo" on the landing/login pages.
 *
 * Everything runs 100% client-side: a synthetic full-access user is injected
 * into app state, `window.fetch` is intercepted for `/api/*` calls, and the
 * Supabase client is swapped for an in-memory query mock. No account is
 * required and NOTHING is written to the database — mutations return fake
 * success responses and only mutate the in-memory demo store.
 */

import { User } from '../types/erp';
import { demoHooks } from './supabase';
import {
  DEMO_TABLES,
  DEMO_SETTINGS_SNAKE,
  DEMO_PROPERTY,
  DEMO_ORGANIZATION,
  DEMO_FIN_DASHBOARD,
  DEMO_HR_DASHBOARD,
  DEMO_FB_EXEC_DASHBOARD,
} from './demoData';

const DEMO_FLAG_KEY = 'seleda-demo-mode';

export function isDemoMode(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(DEMO_FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

export function createDemoUser(): User {
  return {
    id: 'demo-user-001',
    name: 'Demo Manager',
    email: 'demo@seledabet.com',
    role: 'general_manager',
    roleDescription: 'General Manager — Interactive Demo',
    avatarInitials: 'DM',
    status: 'Active',
    lastLogin: new Date().toISOString(),
    department: 'executive',
  };
}

// ── In-memory table store (fresh copy per demo session) ──────────────────

let store: Record<string, Record<string, any>[]> = {};

function resetStore() {
  store = {};
  for (const [table, rows] of Object.entries(DEMO_TABLES)) {
    store[table] = rows.map((r) => ({ ...r }));
  }
}

const rowsFor = (table: string): Record<string, any>[] => {
  if (!store[table]) store[table] = [];
  return store[table];
};

// ── Demo Supabase query builder ──────────────────────────────────────────

type DemoResult = { data: any; error: any };
type Filter = (row: Record<string, any>) => boolean;

class DemoQuery implements PromiseLike<DemoResult> {
  private filters: Filter[] = [];
  private op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
  private payload: any = null;
  private singleMode: 'none' | 'single' | 'maybe' = 'none';
  private orderSpec: { col: string; asc: boolean } | null = null;
  private limitN: number | null = null;
  private rangeSpec: [number, number] | null = null;
  private promise: Promise<DemoResult> | null = null;

  constructor(private table: string) {}

  // ── chainable modifiers ──
  select() { return this; }
  eq(col: string, val: any) { this.filters.push((r) => r[col] === val); return this; }
  neq(col: string, val: any) { this.filters.push((r) => r[col] !== val); return this; }
  gt(col: string, val: any) { this.filters.push((r) => r[col] > val); return this; }
  gte(col: string, val: any) { this.filters.push((r) => r[col] >= val); return this; }
  lt(col: string, val: any) { this.filters.push((r) => r[col] < val); return this; }
  lte(col: string, val: any) { this.filters.push((r) => r[col] <= val); return this; }
  in(col: string, vals: any[]) { const set = new Set(vals); this.filters.push((r) => set.has(r[col])); return this; }
  is(col: string, val: any) { this.filters.push((r) => (val === null ? r[col] == null : r[col] === val)); return this; }
  like(col: string, val: string) { const needle = String(val).replace(/%/g, '').toLowerCase(); this.filters.push((r) => String(r[col] ?? '').toLowerCase().includes(needle)); return this; }
  ilike(col: string, val: string) { return this.like(col, val); }
  contains() { return this; }
  containedBy() { return this; }
  overlaps() { return this; }
  filter() { return this; }
  match() { return this; }
  or() { return this; }
  not() { return this; }
  textSearch() { return this; }

  order(col: string, opts?: { ascending?: boolean }) {
    this.orderSpec = { col, asc: opts?.ascending !== false };
    return this;
  }
  limit(n: number) { this.limitN = n; return this; }
  range(from: number, to: number) { this.rangeSpec = [from, to]; return this; }
  single() { this.singleMode = 'single'; return this; }
  maybeSingle() { this.singleMode = 'maybe'; return this; }

  // ── writes ──
  insert(rows: any) { this.op = 'insert'; this.payload = rows; return this; }
  update(obj: any) { this.op = 'update'; this.payload = obj; return this; }
  upsert(rows: any) { this.op = 'upsert'; this.payload = rows; return this; }
  delete() { this.op = 'delete'; return this; }

  private matched(): Record<string, any>[] {
    const rows = rowsFor(this.table);
    return rows.filter((r) => this.filters.every((f) => f(r)));
  }

  private exec(): DemoResult {
    const now = new Date().toISOString();
    const table = this.table;

    if (this.op === 'select') {
      let rows = this.matched().map((r) => ({ ...r }));
      if (this.orderSpec) {
        const { col, asc } = this.orderSpec;
        rows.sort((a, b) => {
          const av = a[col]; const bv = b[col];
          if (av === bv) return 0;
          const cmp = av > bv ? 1 : -1;
          return asc ? cmp : -cmp;
        });
      }
      if (this.rangeSpec) rows = rows.slice(this.rangeSpec[0], this.rangeSpec[1] + 1);
      if (this.limitN != null) rows = rows.slice(0, this.limitN);
      if (this.singleMode === 'maybe') return { data: rows[0] ?? null, error: null };
      if (this.singleMode === 'single') {
        return rows.length === 1
          ? { data: rows[0], error: null }
          : { data: null, error: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' } };
      }
      return { data: rows, error: null };
    }

    if (this.op === 'insert') {
      const input = Array.isArray(this.payload) ? this.payload : [this.payload];
      const inserted = input.map((row: any, i: number) => {
        const r = { ...(row || {}) };
        if (r.id === undefined || r.id === null) r.id = `${table}-${Date.now()}-${i}`;
        if (!r.created_at) r.created_at = now;
        if (!r.updated_at) r.updated_at = now;
        rowsFor(table).push(r);
        return { ...r };
      });
      return { data: inserted, error: null };
    }

    if (this.op === 'update') {
      const targets = this.matched();
      targets.forEach((r) => {
        Object.assign(r, this.payload || {}, { updated_at: now });
      });
      return { data: targets.map((r) => ({ ...r })), error: null };
    }

    if (this.op === 'upsert') {
      const input = Array.isArray(this.payload) ? this.payload : [this.payload];
      const rows = rowsFor(table);
      const out = input.map((row: any) => {
        const existing = row?.id != null ? rows.find((r) => r.id === row.id) : undefined;
        if (existing) {
          Object.assign(existing, row, { updated_at: now });
          return { ...existing };
        }
        const r = { ...(row || {}) };
        if (r.id === undefined || r.id === null) r.id = `${table}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
        if (!r.created_at) r.created_at = now;
        if (!r.updated_at) r.updated_at = now;
        rows.push(r);
        return { ...r };
      });
      return { data: out, error: null };
    }

    // delete
    const targets = this.matched();
    const all = rowsFor(table);
    targets.forEach((t) => {
      const idx = all.indexOf(t);
      if (idx >= 0) all.splice(idx, 1);
    });
    return { data: targets.map((r) => ({ ...r })), error: null };
  }

  private run(): Promise<DemoResult> {
    if (!this.promise) this.promise = Promise.resolve().then(() => this.exec());
    return this.promise;
  }

  then<TResult1 = DemoResult, TResult2 = never>(
    onfulfilled?: ((value: DemoResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return this.run().then(onfulfilled, onrejected);
  }
}

// ── Demo Supabase auth/channel stubs ─────────────────────────────────────

const demoAuth = {
  getSession: async () => ({ data: { session: null, user: null }, error: null }),
  getUser: async () => ({ data: { user: null }, error: null }),
  signInWithPassword: async () => ({ data: { user: null, session: null }, error: { message: 'Demo mode — no real sign-in' } }),
  signUp: async () => ({ data: { user: null, session: null }, error: null }),
  signOut: async () => ({ error: null }),
  refreshSession: async () => ({ data: { session: null, user: null }, error: null }),
  setSession: async () => ({ data: { session: null, user: null }, error: null }),
  updateUser: async () => ({ data: { user: null }, error: null }),
  resetPasswordForEmail: async () => ({ data: {}, error: null }),
  onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
  admin: {
    createUser: async () => ({ data: { user: null }, error: null }),
    listUsers: async () => ({ data: { users: [] }, error: null }),
  },
};

function demoChannel() {
  const channel: any = {
    on: () => channel,
    subscribe: (cb?: (status: string) => void) => { cb?.('SUBSCRIBED'); return channel; },
    unsubscribe: async () => 'ok',
    send: async () => ({}),
    track: async () => ({}),
  };
  return channel;
}

// ── Install / uninstall ──────────────────────────────────────────────────

let installed = false;
let originalFetch: typeof window.fetch | null = null;

function jsonResponse(body: any, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Shape-tolerant populated payload for GET endpoints we don't specifically mock. */
function defaultGetBody(): Record<string, any> {
  return {
    success: true,
    data: [],
    items: store.uinv_items ?? [],
    results: [],
    rows: [],
    list: [],
    records: [],
    entries: store.fin_journals ?? [],
    notifications: store.notifications ?? [],
    reservations: store.reservations ?? [],
    guests: store.guests ?? [],
    rooms: store.rooms ?? [],
    roomTypes: store.room_types ?? [],
    ratePlans: store.rate_plans ?? [],
    seasons: store.seasons ?? [],
    packages: store.packages ?? [],
    groupBookings: store.group_bookings ?? [],
    users: [{
      id: 'demo-user-001',
      name: 'Demo Manager',
      email: 'demo@seledabet.com',
      role: 'general_manager',
      role_description: 'General Manager — Interactive Demo',
      avatar_initials: 'DM',
      status: 'Active',
    }],
    tasks: store.housekeeping_task_mgmt ?? [],
    orders: store.fb_orders ?? [],
    employees: store.hr_employees ?? [],
    invoices: [],
    transactions: store.uinv_stock_ledger ?? [],
    products: store.menu_items ?? [],
    messages: store.guest_communications ?? [],
    requests: store.guest_requests ?? [],
    events: store.banquet_events ?? [],
    folios: store.folios ?? [],
    vehicles: store.transport_vehicles ?? [],
    drivers: store.transport_drivers ?? [],
    incidents: store.sec_incidents ?? [],
    vendors: store.proc_vendors ?? [],
    leads: store.sales_leads ?? [],
    appointments: store.spa_appointments ?? [],
    venues: store.banquet_venues ?? [],
    outlets: store.fb_outlets ?? [],
    workOrders: store.work_orders ?? [],
    stats: {},
    summary: {},
    dashboard: {},
    settings: {},
    user: null,
  };
}

/**
 * Answer a `/api/*` request locally. Returns {status, body}.
 */
export function handleDemoApi(pathname: string, method: string, rawBody?: string): { status: number; body: any } {
  const path = pathname.replace(/\/+$/, '') || '/';
  const m = method.toUpperCase();

  // Auth endpoints — never mint a real session in demo mode.
  if (path === '/api/auth/login') {
    return { status: 401, body: { error: 'Demo mode is active. Exit the demo to sign in.' } };
  }
  if (path === '/api/auth/verify' || path === '/api/auth/session' || path === '/api/auth/me') {
    return { status: 200, body: { user: createDemoUser() } };
  }
  if (path === '/api/auth/logout' || path === '/api/auth/refresh') {
    return { status: 200, body: { success: true } };
  }

  if (m !== 'GET' && m !== 'HEAD') {
    // Mutations are accepted but only touch the in-memory store (supabase
    // writes) — REST writes are acknowledged without persistence.
    let echoed: any = null;
    try { echoed = rawBody ? JSON.parse(rawBody) : null; } catch { /* ignore */ }
    return { status: 200, body: { success: true, data: echoed ?? {}, id: echoed?.id ?? `demo-${Date.now()}` } };
  }

  // ── Specific GET routes ──
  switch (path) {
    case '/api/settings':
      return { status: 200, body: { settings: DEMO_SETTINGS_SNAKE } };
    case '/api/public/settings':
      return {
        status: 200,
        body: {
          settings: {
            erpName: 'SELEDA',
            erpLogo: '',
            hotelName: 'SELEDA Demo Grand Hotel',
            contactEmail: 'demo@seledabet.com',
            contactPhone: '+251 11 000 0000',
          },
        },
      };
    case '/api/properties':
      return { status: 200, body: { properties: [DEMO_PROPERTY], organizations: [DEMO_ORGANIZATION] } };
    case '/api/notifications':
      return { status: 200, body: { notifications: store.notifications ?? [] } };
    case '/api/admin/roles':
      return {
        status: 200,
        body: {
          roles: [
            { id: 'general_manager', name: 'General Manager', description: 'Full access across all 18+ portals' },
            { id: 'front_office', name: 'Front Office', description: 'Reservations, check-in, folios & night audit' },
            { id: 'finance', name: 'Finance Controller', description: 'GL, AP/AR, ERCA VAT & treasury' },
            { id: 'housekeeping', name: 'Housekeeping Supervisor', description: 'Rooms, inspections & linen' },
          ],
        },
      };
    case '/api/admin/pending-changes':
      return { status: 200, body: [] };
    case '/api/admin/users':
      return {
        status: 200,
        body: {
          users: [{
            id: 'demo-user-001',
            name: 'Demo Manager',
            email: 'demo@seledabet.com',
            role: 'general_manager',
            role_description: 'General Manager — Interactive Demo',
            avatar_initials: 'DM',
            status: 'Active',
          }, ...(store.hr_employees ?? []).slice(0, 4).map((e) => ({
            id: e.id,
            name: e.name,
            email: e.email,
            role: e.department?.toLowerCase() || 'staff',
            role_description: e.position,
            avatar_initials: String(e.name || 'S').split(' ').map((w: string) => w[0]).join('').slice(0, 2).toUpperCase(),
            status: e.status || 'Active',
          }))],
        },
      };
    case '/api/audit/events':
    case '/api/audit/log':
      return { status: 200, body: store.audit_logs ?? [] };
    case '/api/guests':
      return { status: 200, body: { guests: store.guests ?? [] } };
    case '/api/rooms':
      return { status: 200, body: { rooms: store.rooms ?? [] } };
    case '/api/reservations':
      return { status: 200, body: { reservations: store.reservations ?? [] } };
    case '/api/room-types':
      return { status: 200, body: { roomTypes: store.room_types ?? [] } };
    case '/api/rate-plans':
      return { status: 200, body: { ratePlans: store.rate_plans ?? [], rate_plans: store.rate_plans ?? [] } };
    case '/api/seasons':
      return { status: 200, body: { seasons: store.seasons ?? [] } };
    case '/api/packages':
      return { status: 200, body: { packages: store.packages ?? [] } };
    case '/api/group-bookings':
      return { status: 200, body: { groupBookings: store.group_bookings ?? [], group_bookings: store.group_bookings ?? [] } };
    case '/api/folios':
      return { status: 200, body: { folios: store.folios ?? [] } };
    case '/api/cashier-shifts':
      return { status: 200, body: { shifts: store.cashier_shifts ?? [] } };
    case '/api/channels':
      return { status: 200, body: { channels: store.channels ?? [] } };
    case '/api/front-office/guest-requests':
      return { status: 200, body: { requests: store.guest_requests ?? [], data: store.guest_requests ?? [] } };
    case '/api/pos/my-outlets':
      return { status: 200, body: { outlets: store.fb_outlets ?? [] } };
    case '/api/fb/analytics/executive-dashboard':
      return { status: 200, body: DEMO_FB_EXEC_DASHBOARD };
    case '/api/fb/menu-items':
    case '/api/food-beverage/menu-items':
      return { status: 200, body: { items: store.menu_items ?? [], data: store.menu_items ?? [] } };
    case '/api/fb/tables':
      return { status: 200, body: { tables: store.fb_tables ?? [], data: store.fb_tables ?? [] } };
    case '/api/fin-portal/dashboard':
      return { status: 200, body: DEMO_FIN_DASHBOARD };
    case '/api/fin-portal/journals':
      return { status: 200, body: store.fin_journals ?? [] };
    case '/api/finance/chart-of-accounts':
    case '/api/fin-portal/coa':
      return { status: 200, body: store.fin_chart_of_accounts ?? [] };
    default:
      break;
  }

  // ── Prefix-based Portal Routes ─────────────────────────────────────────
  if (path.startsWith('/api/hk-portal/')) {
    if (path.includes('/dashboard/alerts')) return { status: 200, body: { alerts: store.hk_dashboard_alerts ?? [] } };
    if (path.includes('/dashboard/productivity')) {
      return {
        status: 200,
        body: {
          trend: [
            { day: 'Mon', completed: 18, verified: 16 },
            { day: 'Tue', completed: 22, verified: 20 },
            { day: 'Wed', completed: 19, verified: 18 },
            { day: 'Thu', completed: 24, verified: 22 },
            { day: 'Fri', completed: 26, verified: 24 },
          ],
          staffPerformance: (store.hk_staff ?? []).map((s) => ({ name: s.name, completed: s.tasks_completed, avgMinutes: 24 })),
        },
      };
    }
    if (path.includes('/dashboard')) {
      return {
        status: 200,
        body: {
          roomStats: { dirty: 1, clean: 4, ready: 3, inspected: 1, occupied: 3, vacant: 7, ooo: 1, oos: 0, totalRooms: (store.rooms ?? []).length },
          taskStats: { pending: 1, inProgress: 1, completed: 1, verified: 1, total: 4, cleaningProgress: 68 },
          maintenanceStats: { openIssues: 2, total: 2 },
          guestRequestStats: { outstanding: 1 },
        },
      };
    }
    if (path.includes('/tasks')) return { status: 200, body: { tasks: store.housekeeping_task_mgmt ?? [], data: store.housekeeping_task_mgmt ?? [] } };
    if (path.includes('/linen')) return { status: 200, body: { items: store.hk_linen_stock ?? [], data: store.hk_linen_stock ?? [] } };
    if (path.includes('/amenities')) return { status: 200, body: { items: store.hk_amenity_stock ?? [], data: store.hk_amenity_stock ?? [] } };
    if (path.includes('/maintenance')) return { status: 200, body: { issues: store.housekeeping_maintenance_issues ?? [], data: store.housekeeping_maintenance_issues ?? [] } };
    if (path.includes('/staff')) return { status: 200, body: { staff: store.hk_staff ?? [], data: store.hk_staff ?? [] } };
    return { status: 200, body: { ...defaultGetBody(), tasks: store.housekeeping_task_mgmt ?? [] } };
  }

  if (path.startsWith('/api/eng-portal/')) {
    if (path.includes('/dashboard/alerts')) return { status: 200, body: { alerts: store.eng_dashboard_alerts ?? [] } };
    if (path.includes('/dashboard/productivity')) {
      return {
        status: 200,
        body: {
          trend: [
            { day: 'Mon', opened: 4, resolved: 5 },
            { day: 'Tue', opened: 3, resolved: 4 },
            { day: 'Wed', opened: 5, resolved: 4 },
            { day: 'Thu', opened: 2, resolved: 3 },
            { day: 'Fri', opened: 3, resolved: 4 },
          ],
        },
      };
    }
    if (path.includes('/dashboard')) {
      return {
        status: 200,
        body: {
          workOrderStats: { open: 2, completedToday: 1, overdue: 0, emergency: 1, total: 3 },
          pmStats: { active: 2, overdue: 0, dueToday: 1, compliancePct: 96 },
          complianceStats: { valid: 14, overdue: 0, failed: 0, total: 14 },
          assetStats: { total: 3, operational: 2, availabilityPct: 92 },
          roomStats: { outOfOrder: 1 },
          sparePartsStats: { lowStock: 1, total: 3 },
        },
      };
    }
    if (path.includes('/work-orders')) return { status: 200, body: { workOrders: store.work_orders ?? [], data: store.work_orders ?? [] } };
    if (path.includes('/work-requests')) return { status: 200, body: { requests: store.work_requests ?? [], data: store.work_requests ?? [] } };
    if (path.includes('/pm')) return { status: 200, body: { schedules: store.pm_schedules ?? [], data: store.pm_schedules ?? [] } };
    if (path.includes('/equipment')) return { status: 200, body: { equipment: store.eng_equipment ?? [], data: store.eng_equipment ?? [] } };
    if (path.includes('/spare-parts')) return { status: 200, body: { parts: store.eng_spare_parts ?? [], data: store.eng_spare_parts ?? [] } };
    return { status: 200, body: { ...defaultGetBody(), workOrders: store.work_orders ?? [] } };
  }

  if (path.startsWith('/api/hr-portal/')) {
    if (path.includes('/dashboard/realtime')) return { status: 200, body: DEMO_HR_DASHBOARD };
    if (path.includes('/employees')) return { status: 200, body: { employees: store.hr_employees ?? [], data: store.hr_employees ?? [] } };
    if (path.includes('/leave')) return { status: 200, body: { requests: store.hr_leave_requests ?? [], data: store.hr_leave_requests ?? [] } };
    if (path.includes('/attendance')) return { status: 200, body: { records: store.hr_attendance ?? [], data: store.hr_attendance ?? [] } };
    return { status: 200, body: { ...defaultGetBody(), employees: store.hr_employees ?? [] } };
  }

  if (path.startsWith('/api/uinv-portal/')) {
    if (path.includes('/stores')) return { status: 200, body: store.uinv_stores ?? [] };
    if (path.includes('/items')) return { status: 200, body: store.uinv_items ?? [] };
    if (path.includes('/balances')) return { status: 200, body: store.uinv_stock_balances ?? [] };
    if (path.includes('/ledger')) return { status: 200, body: store.uinv_stock_ledger ?? [] };
    if (path.includes('/consumption')) return { status: 200, body: store.uinv_consumption_stats ?? [] };
    return { status: 200, body: store.uinv_items ?? [] };
  }

  if (path.startsWith('/api/proc-portal/')) {
    if (path.includes('/vendors')) return { status: 200, body: { vendors: store.proc_vendors ?? [], data: store.proc_vendors ?? [] } };
    if (path.includes('/requisitions')) return { status: 200, body: { requisitions: store.proc_requisitions ?? [], data: store.proc_requisitions ?? [] } };
    if (path.includes('/purchase-orders')) return { status: 200, body: { orders: store.proc_purchase_orders ?? [], data: store.proc_purchase_orders ?? [] } };
    return { status: 200, body: { ...defaultGetBody(), vendors: store.proc_vendors ?? [] } };
  }

  if (path.startsWith('/api/sec-portal/')) {
    if (path.includes('/incidents')) return { status: 200, body: { incidents: store.sec_incidents ?? [], data: store.sec_incidents ?? [] } };
    if (path.includes('/patrols')) return { status: 200, body: { patrols: store.sec_patrols ?? [], data: store.sec_patrols ?? [] } };
    if (path.includes('/visitors')) return { status: 200, body: { visitors: store.sec_visitor_logs ?? [], data: store.sec_visitor_logs ?? [] } };
    return { status: 200, body: { ...defaultGetBody(), incidents: store.sec_incidents ?? [] } };
  }

  if (path.startsWith('/api/transport/')) {
    if (path.includes('/vehicles')) return { status: 200, body: { vehicles: store.transport_vehicles ?? [], data: store.transport_vehicles ?? [] } };
    if (path.includes('/drivers')) return { status: 200, body: { drivers: store.transport_drivers ?? [], data: store.transport_drivers ?? [] } };
    if (path.includes('/requests')) return { status: 200, body: { requests: store.transport_requests ?? [], data: store.transport_requests ?? [] } };
    return { status: 200, body: { ...defaultGetBody(), vehicles: store.transport_vehicles ?? [], drivers: store.transport_drivers ?? [] } };
  }

  if (path.startsWith('/api/spa-wellness/')) {
    if (path.includes('/treatments')) return { status: 200, body: { treatments: store.spa_treatments ?? [], data: store.spa_treatments ?? [] } };
    if (path.includes('/therapists')) return { status: 200, body: { therapists: store.spa_therapists ?? [], data: store.spa_therapists ?? [] } };
    if (path.includes('/appointments')) return { status: 200, body: { appointments: store.spa_appointments ?? [], data: store.spa_appointments ?? [] } };
    return { status: 200, body: { ...defaultGetBody(), appointments: store.spa_appointments ?? [] } };
  }

  if (path.startsWith('/api/banquet-events') || path.startsWith('/api/sales-events') || path.startsWith('/api/sales')) {
    if (path.includes('/venues')) return { status: 200, body: { venues: store.banquet_venues ?? [], data: store.banquet_venues ?? [] } };
    if (path.includes('/leads')) return { status: 200, body: { leads: store.sales_leads ?? [], data: store.sales_leads ?? [] } };
    return { status: 200, body: { events: store.banquet_events ?? [], leads: store.sales_leads ?? [], venues: store.banquet_venues ?? [], data: store.banquet_events ?? [] } };
  }

  if (path.startsWith('/api/concierge/')) {
    return { status: 200, body: { requests: store.guest_requests ?? [], services: store.guest_services ?? [], messages: store.guest_communications ?? [], data: store.guest_requests ?? [] } };
  }

  if (path.startsWith('/api/executive') || path.startsWith('/api/ops-portal') || path.startsWith('/api/rms-portal')) {
    return {
      status: 200,
      body: {
        ...defaultGetBody(),
        kpis: {
          occupancyPct: 78.5,
          adr: 164,
          revpar: 128.7,
          mtdRevenue: 120600,
          guestSatisfaction: 4.8,
        },
        summary: {
          arrivalsToday: 2,
          departuresToday: 1,
          inHouseGuests: 3,
          openWorkOrders: 2,
          pendingApprovals: 2,
        },
      },
    };
  }

  return { status: 200, body: defaultGetBody() };
}

function installFetchInterceptor() {
  if (typeof window === 'undefined' || originalFetch) return;
  originalFetch = window.fetch.bind(window);
  window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    try {
      const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const url = new URL(rawUrl, window.location.origin);
      if (url.pathname.startsWith('/api/')) {
        const method = (init?.method || (input instanceof Request ? input.method : 'GET') || 'GET').toUpperCase();
        let rawBody: string | undefined;
        if (init?.body != null) {
          rawBody = typeof init.body === 'string' ? init.body : String(init.body);
        } else if (input instanceof Request) {
          try { rawBody = await input.clone().text(); } catch { /* ignore */ }
        }
        const { status, body } = handleDemoApi(url.pathname, method, rawBody);
        return jsonResponse(body, status);
      }
    } catch {
      // Fall through to the real fetch on any parsing surprise.
    }
    return originalFetch!(input as any, init);
  }) as typeof window.fetch;
}

function uninstallFetchInterceptor() {
  if (originalFetch) {
    window.fetch = originalFetch;
    originalFetch = null;
  }
}

function installSupabaseMock() {
  // The `supabase` export is a Proxy that consults demoHooks first — filling
  // the hooks swaps the whole data layer for the in-memory mock.
  demoHooks.from = (table: string) => new DemoQuery(table);
  demoHooks.channel = demoChannel;
  demoHooks.auth = demoAuth;
  demoHooks.rpc = async () => ({ data: null, error: null });
}

function uninstallSupabaseMock() {
  demoHooks.from = undefined;
  demoHooks.channel = undefined;
  demoHooks.auth = undefined;
  demoHooks.rpc = undefined;
}

/**
 * Enter demo mode: persist the flag and install all client-side mocks.
 * Idempotent — safe to call on session restore after a page refresh.
 */
export function enterDemoMode(): void {
  try {
    window.localStorage.setItem(DEMO_FLAG_KEY, '1');
  } catch { /* storage unavailable */ }
  // Only seed the store once per demo session — enterDemoMode is also called
  // on every route change by the session-restore effect, and re-seeding would
  // wipe in-memory demo mutations the user just made.
  if (!installed) resetStore();
  demoHooks.enabled = true;
  installFetchInterceptor();
  installSupabaseMock();
  installed = true;
}

/** Leave demo mode: remove mocks and clear the persisted flag. */
export function exitDemoMode(): void {
  try {
    window.localStorage.removeItem(DEMO_FLAG_KEY);
  } catch { /* ignore */ }
  demoHooks.enabled = false;
  uninstallFetchInterceptor();
  uninstallSupabaseMock();
  installed = false;
}

/** Re-install mocks when the flag is already set (e.g. page refresh). */
export function ensureDemoMode(): void {
  if (isDemoMode() && !installed) enterDemoMode();
}
