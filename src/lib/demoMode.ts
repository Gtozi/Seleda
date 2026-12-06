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
  DEMO_SALES_DASHBOARD_WIDGETS,
  DEMO_CORPORATE_ACCOUNTS,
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
    teardown: () => {},
    rejoin: () => {},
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
    series: [],
    bills: [],
    payments: [],
    creditNotes: [],
    collections: [],
    reports: store.proc_reports ?? [],
    schedules: store.pm_schedules ?? [],
    alerts: store.hk_dashboard_alerts ?? [],
    policies: store.yield_policies ?? [],
    profiles: store.group_bookings ?? [],
    templates: [],
    channels: store.channels ?? [],
    categories: [],
    assets: store.fin_fixed_assets ?? [],
    accounts: store.fin_chart_of_accounts ?? [],
    budgets: store.proc_budgets ?? [],
    costCenters: [],
    shifts: store.cashier_shifts ?? [],
    recipes: store.recipes ?? [],
    subRecipes: [],
    operators: store.b2b_operators ?? [],
    allotments: [],
    contracts: store.proc_contracts ?? [],
    vouchers: [],
    kpis: {},
    metrics: {},
    stats: {},
    summary: {},
    dashboard: {},
    settings: {},
    user: null,
  };
}

function buildDemoSectionFromRows(title: string, rows: Record<string, any>[], maxCols = 8) {
  const cols = rows.length
    ? Array.from(new Set(rows.flatMap((r) => Object.keys(r)))).slice(0, maxCols)
    : ['Status'];
  const cleanRows = rows.length
    ? rows.map((r) => {
        const out: Record<string, any> = {};
        for (const c of cols) {
          const v = r[c];
          out[c] = v === null || v === undefined ? '—' : typeof v === 'object' ? JSON.stringify(v) : v;
        }
        return out;
      })
    : [{ Status: 'No records' }];
  return { title, columns: cols, rows: cleanRows };
}

function buildDemoReportData(table: string, reportRow: Record<string, any>) {
  const today = new Date().toISOString().slice(0, 10);
  const startD = new Date();
  startD.setDate(startD.getDate() - 30);
  const start = startD.toISOString().slice(0, 10);

  let rawRows: Record<string, any>[] = [];
  let summary: { label: string; value: string | number }[] = [];
  let sections: { title: string; columns: string[]; rows: Record<string, any>[] }[] = [];

  switch (table) {
    case 'proc_reports': {
      const pos = store.proc_purchase_orders ?? [];
      const vendors = store.proc_vendors ?? [];
      const budgets = store.proc_budgets ?? [];
      const savings = store.proc_savings ?? [];
      const cat = String(reportRow.category || '').toLowerCase();
      rawRows = cat.includes('vendor') ? vendors : cat.includes('budget') ? budgets : cat.includes('saving') ? savings : pos;
      const totalSpend = pos.reduce((s: number, p: any) => s + Number(p.total_amount || p.amount || 0), 0);
      summary = [
        { label: 'Purchase Orders', value: pos.length },
        { label: 'Active Vendors', value: vendors.length },
        { label: 'Total PO Value', value: totalSpend.toLocaleString() },
      ];
      sections = [buildDemoSectionFromRows(reportRow.name || 'Procurement Extract', rawRows)];
      break;
    }
    case 'hk_reports': {
      const tasks = store.housekeeping_task_mgmt ?? [];
      const linen = store.hk_linen_stock ?? [];
      const amenities = store.hk_amenity_stock ?? [];
      const cat = String(reportRow.category || '').toLowerCase();
      rawRows = cat.includes('linen') ? linen : cat.includes('amenit') ? amenities : tasks;
      summary = [
        { label: 'HK Tasks', value: tasks.length },
        { label: 'Completed', value: tasks.filter((t: any) => t.status === 'Completed').length },
        { label: 'Linen Items', value: linen.length },
      ];
      sections = [buildDemoSectionFromRows(reportRow.name || 'Housekeeping Extract', rawRows)];
      break;
    }
    case 'eng_reports': {
      const wos = store.work_orders ?? [];
      const equip = store.eng_equipment ?? [];
      const parts = store.eng_spare_parts ?? [];
      const cat = String(reportRow.category || '').toLowerCase();
      rawRows = cat.includes('equip') || cat.includes('asset') ? equip : cat.includes('part') || cat.includes('spare') ? parts : wos;
      summary = [
        { label: 'Work Orders', value: wos.length },
        { label: 'Equipment Assets', value: equip.length },
        { label: 'Spare Parts', value: parts.length },
      ];
      sections = [buildDemoSectionFromRows(reportRow.name || 'Engineering Extract', rawRows)];
      break;
    }
    case 'fb_reports': {
      const orders = store.fb_orders ?? [];
      const menu = store.menu_items ?? [];
      const tables = store.fb_tables ?? [];
      rawRows = orders.length ? orders : menu;
      const rev = orders.reduce((s: number, o: any) => s + Number(o.total || o.amount || 0), 0);
      summary = [
        { label: 'F&B Orders', value: orders.length },
        { label: 'Revenue', value: rev.toLocaleString() },
        { label: 'Menu Items', value: menu.length },
        { label: 'Dining Tables', value: tables.length },
      ];
      sections = [
        buildDemoSectionFromRows('Orders Summary', orders),
        buildDemoSectionFromRows('Menu Performance', menu),
      ];
      break;
    }
    case 'ops_reports': {
      const rooms = store.rooms ?? [];
      const res = store.reservations ?? [];
      const reqs = store.guest_requests ?? [];
      rawRows = res;
      summary = [
        { label: 'Total Rooms', value: rooms.length },
        { label: 'Reservations', value: res.length },
        { label: 'Open Requests', value: reqs.length },
      ];
      sections = [
        buildDemoSectionFromRows('Reservations & Occupancy', res),
        buildDemoSectionFromRows('Guest Requests', reqs),
      ];
      break;
    }
    case 'rms_reports': {
      const res = store.reservations ?? [];
      const rts = store.room_types ?? [];
      rawRows = res;
      const totalRev = res.reduce((s: number, r: any) => s + Number(r.total_amount || 0), 0);
      const adr = res.length ? Math.round(totalRev / res.length) : 0;
      summary = [
        { label: 'Bookings', value: res.length },
        { label: 'Room Revenue', value: totalRev.toLocaleString() },
        { label: 'Avg Booking Value', value: adr.toLocaleString() },
      ];
      sections = [
        buildDemoSectionFromRows('Booking Pace & Channel Mix', res),
        buildDemoSectionFromRows('Room Type Rates', rts),
      ];
      break;
    }
    case 'sec_reports': {
      const inc = store.sec_incidents ?? [];
      const pat = store.sec_patrols ?? [];
      const vis = store.sec_visitor_logs ?? [];
      const cat = String(reportRow.category || '').toLowerCase();
      rawRows = cat.includes('patrol') ? pat : cat.includes('access') || cat.includes('visitor') ? vis : inc;
      summary = [
        { label: 'Incidents', value: inc.length },
        { label: 'Patrols', value: pat.length },
        { label: 'Visitors Logged', value: vis.length },
      ];
      sections = [buildDemoSectionFromRows(reportRow.name || 'Security Log', rawRows)];
      break;
    }
    case 'concierge_reports': {
      const reqs = store.guest_requests ?? [];
      const guests = store.guests ?? [];
      const comms = store.guest_communications ?? [];
      const cat = String(reportRow.category || '').toLowerCase();
      rawRows = cat.includes('vip') ? guests.filter((g: any) => g.status === 'VIP') : cat.includes('comm') ? comms : reqs;
      summary = [
        { label: 'Guest Requests', value: reqs.length },
        { label: 'VIP Guests', value: guests.filter((g: any) => g.status === 'VIP').length },
        { label: 'Messages', value: comms.length },
      ];
      sections = [buildDemoSectionFromRows(reportRow.name || 'Concierge Activity', rawRows)];
      break;
    }
    case 'spa_reports': {
      const appts = store.spa_appointments ?? [];
      const treats = store.spa_treatments ?? [];
      const thers = store.spa_therapists ?? [];
      const cat = String(reportRow.category || '').toLowerCase();
      rawRows = cat.includes('therapist') ? thers : cat.includes('occupancy') ? appts : treats;
      summary = [
        { label: 'Appointments', value: appts.length },
        { label: 'Treatments', value: treats.length },
        { label: 'Therapists', value: thers.length },
      ];
      sections = [
        buildDemoSectionFromRows(reportRow.name || 'Spa Summary', rawRows),
        buildDemoSectionFromRows('Scheduled Appointments', appts),
      ];
      break;
    }
    case 'transport_reports': {
      const reqs = store.transport_requests ?? [];
      const veh = store.transport_vehicles ?? [];
      const drv = store.transport_drivers ?? [];
      const cat = String(reportRow.category || '').toLowerCase();
      rawRows = cat.includes('fleet') ? veh : cat.includes('driver') ? drv : reqs;
      summary = [
        { label: 'Trip Requests', value: reqs.length },
        { label: 'Fleet Vehicles', value: veh.length },
        { label: 'Drivers', value: drv.length },
      ];
      sections = [buildDemoSectionFromRows(reportRow.name || 'Transport Extract', rawRows)];
      break;
    }
    case 'fin_reports': {
      const coa = store.fin_chart_of_accounts ?? [];
      const jnls = store.fin_journals ?? [];
      const bills = store.fin_ap_bills ?? [];
      const folios = store.folios ?? [];
      const assetsFixed = store.fin_fixed_assets ?? [];
      const key = String(reportRow.report_key || reportRow.id || '').toLowerCase();

      const assets = coa.filter((a: any) => a.type === 'Asset');
      const liabilities = coa.filter((a: any) => a.type === 'Liability');
      const equityBase = coa.filter((a: any) => a.type === 'Equity');
      const revenue = coa.filter((a: any) => a.type === 'Revenue');
      const expenses = coa.filter((a: any) => a.type === 'Expense');

      const sumBal = (arr: any[]) => arr.reduce((s: number, a: any) => s + Number(a.balance || 0), 0);
      const totalAssets = sumBal(assets);
      const totalLiabilities = sumBal(liabilities);
      const totalRevenue = sumBal(revenue);
      const totalExpenses = sumBal(expenses);
      const netProfit = totalRevenue - totalExpenses;
      const totalEquity = sumBal(equityBase) + netProfit;

      if (key === 'bs') {
        rawRows = [...assets, ...liabilities, ...equityBase];
        summary = [
          { label: 'Total Assets', value: totalAssets.toLocaleString() },
          { label: 'Total Liabilities', value: totalLiabilities.toLocaleString() },
          { label: 'Total Equity', value: totalEquity.toLocaleString() },
          { label: 'Balanced', value: Math.abs(totalAssets - (totalLiabilities + totalEquity)) < 0.01 ? 'Yes' : 'No' },
        ];
        sections = [
          buildDemoSectionFromRows('Assets', assets.map(a => ({ Code: a.code, Account: a.name, Category: a.category, Balance: Number(a.balance || 0).toLocaleString() }))),
          buildDemoSectionFromRows('Liabilities', liabilities.map(a => ({ Code: a.code, Account: a.name, Category: a.category, Balance: Number(a.balance || 0).toLocaleString() }))),
          buildDemoSectionFromRows('Equity', [
            ...equityBase.map(a => ({ Code: a.code, Account: a.name, Category: a.category, Balance: Number(a.balance || 0).toLocaleString() })),
            { Code: '3999', Account: 'Current Period Net Income', Category: 'Retained Earnings', Balance: netProfit.toLocaleString() },
          ]),
        ];
      } else if (key === 'pl') {
        rawRows = [...revenue, ...expenses];
        summary = [
          { label: 'Total Revenue', value: totalRevenue.toLocaleString() },
          { label: 'Total Expenses', value: totalExpenses.toLocaleString() },
          { label: 'Net Profit', value: netProfit.toLocaleString() },
          { label: 'GOP Margin', value: totalRevenue ? `${((netProfit / totalRevenue) * 100).toFixed(1)}%` : '0%' },
        ];
        sections = [
          buildDemoSectionFromRows('Operating Revenue', revenue.map(a => ({ Code: a.code, Account: a.name, Category: a.category, Amount: Number(a.balance || 0).toLocaleString() }))),
          buildDemoSectionFromRows('Operating Expenses', expenses.map(a => ({ Code: a.code, Account: a.name, Category: a.category, Amount: Number(a.balance || 0).toLocaleString() }))),
        ];
      } else if (key === 'cf') {
        const opTotal = netProfit - 4200 + 3100;
        const invTotal = -8500;
        const netChange = opTotal + invTotal;
        rawRows = [
          { Activity: 'Operating', Item: 'Net Income', Amount: netProfit },
          { Activity: 'Operating', Item: 'Accounts Receivable Change', Amount: -4200 },
          { Activity: 'Operating', Item: 'Accounts Payable Change', Amount: 3100 },
          { Activity: 'Investing', Item: 'Equipment & Property Additions', Amount: -8500 },
        ];
        summary = [
          { label: 'Operating Cash Flow', value: opTotal.toLocaleString() },
          { label: 'Investing Cash Flow', value: invTotal.toLocaleString() },
          { label: 'Financing Cash Flow', value: '0' },
          { label: 'Net Cash Change', value: netChange.toLocaleString() },
        ];
        sections = [buildDemoSectionFromRows('Cash Flow Statement', rawRows)];
      } else if (key === 'equity') {
        const openEq = sumBal(equityBase);
        rawRows = [
          { Component: 'Share Capital & Opening Retained Earnings', Opening: openEq.toLocaleString(), Change: '0', Closing: openEq.toLocaleString() },
          { Component: 'Current Period Net Income', Opening: '0', Change: netProfit.toLocaleString(), Closing: netProfit.toLocaleString() },
          { Component: 'Total Equity', Opening: openEq.toLocaleString(), Change: netProfit.toLocaleString(), Closing: totalEquity.toLocaleString() },
        ];
        summary = [
          { label: 'Opening Equity', value: openEq.toLocaleString() },
          { label: 'Net Income', value: netProfit.toLocaleString() },
          { label: 'Closing Equity', value: totalEquity.toLocaleString() },
        ];
        sections = [buildDemoSectionFromRows('Changes in Equity', rawRows)];
      } else if (key === 'tb' || key === 'gl_tb') {
        rawRows = coa.map((a: any) => {
          const isDebit = a.type === 'Asset' || a.type === 'Expense';
          return {
            Code: a.code,
            Account: a.name,
            Type: a.type,
            Debit: isDebit ? Number(a.balance || 0).toLocaleString() : '0',
            Credit: isDebit ? '0' : Number(a.balance || 0).toLocaleString(),
          };
        });
        summary = [
          { label: 'GL Accounts', value: coa.length },
          { label: 'Total Assets & Expenses', value: (totalAssets + totalExpenses).toLocaleString() },
          { label: 'Total Liab, Eq & Rev', value: (totalLiabilities + sumBal(equityBase) + totalRevenue).toLocaleString() },
        ];
        sections = [buildDemoSectionFromRows('Trial Balance', rawRows)];
      } else if (key.includes('ap')) {
        rawRows = bills;
        summary = [
          { label: 'Vendor Bills', value: bills.length },
          { label: 'Total Payable', value: bills.reduce((s: number, b: any) => s + Number(b.amount || b.total || 0), 0).toLocaleString() },
        ];
        sections = [buildDemoSectionFromRows('Accounts Payable Aging', bills)];
      } else if (key.includes('ar')) {
        rawRows = folios;
        summary = [
          { label: 'Open Folios', value: folios.length },
          { label: 'Total Balance', value: folios.reduce((s: number, f: any) => s + Number(f.balance || 0), 0).toLocaleString() },
        ];
        sections = [buildDemoSectionFromRows('Accounts Receivable Aging', folios)];
      } else if (key.includes('je') || key.includes('general_ledger')) {
        rawRows = jnls;
        summary = [
          { label: 'Journal Entries', value: jnls.length },
          { label: 'Total Amount', value: jnls.reduce((s: number, j: any) => s + Number(j.amount || j.total_debit || 0), 0).toLocaleString() },
        ];
        sections = [buildDemoSectionFromRows('Journal Entry Register', jnls)];
      } else if (key.includes('asset')) {
        rawRows = assetsFixed;
        summary = [{ label: 'Fixed Assets', value: assetsFixed.length }];
        sections = [buildDemoSectionFromRows('Fixed Assets Register', assetsFixed)];
      } else if (key.includes('vat') || key.includes('tax') || key.includes('wht')) {
        const taxAccts = coa.filter((a: any) => String(a.category || '').toLowerCase().includes('tax') || String(a.name || '').toLowerCase().includes('vat'));
        rawRows = taxAccts.length ? taxAccts : liabilities;
        summary = [
          { label: 'Taxable Revenue', value: totalRevenue.toLocaleString() },
          { label: 'Output VAT Payable', value: sumBal(taxAccts).toLocaleString() },
        ];
        sections = [buildDemoSectionFromRows(reportRow.name || 'Tax & VAT Summary', rawRows)];
      } else {
        rawRows = coa;
        summary = [
          { label: 'GL Accounts', value: coa.length },
          { label: 'Journal Entries', value: jnls.length },
          { label: 'Total Assets', value: totalAssets.toLocaleString() },
          { label: 'Total Revenue', value: totalRevenue.toLocaleString() },
        ];
        sections = [
          buildDemoSectionFromRows(reportRow.name || 'Financial Report', coa),
          buildDemoSectionFromRows('Recent Journal Entries', jnls),
        ];
      }
      break;
    }
    case 'banquet_reports': {
      const evts = store.banquet_events ?? [];
      const venues = store.banquet_venues ?? [];
      const beos = store.banquet_beos ?? [];
      const cat = String(reportRow.category || '').toLowerCase();
      rawRows = cat === 'resource' ? venues : evts;
      const rev = evts.reduce((s: number, e: any) => s + Number(e.grand_total || e.total_amount || 0), 0);
      summary = [
        { label: 'Events', value: evts.length },
        { label: 'Venues', value: venues.length },
        { label: 'BEOs', value: beos.length },
        { label: 'Event Revenue', value: rev.toLocaleString() },
      ];
      sections = [
        buildDemoSectionFromRows('Event Bookings', evts),
        buildDemoSectionFromRows('Venues & Capacity', venues),
      ];
      break;
    }
    case 'hr_reports': {
      const emps = store.hr_employees ?? [];
      const att = store.hr_attendance ?? [];
      const leaves = store.hr_leave_requests ?? [];
      const cat = String(reportRow.category || '').toLowerCase();
      rawRows = cat.includes('attend') ? att : cat.includes('leave') ? leaves : emps;
      summary = [
        { label: 'Employees', value: emps.length },
        { label: 'Attendance Logs', value: att.length },
        { label: 'Leave Requests', value: leaves.length },
      ];
      sections = [buildDemoSectionFromRows(reportRow.name || 'HR Report', rawRows)];
      break;
    }
    case 'uinv_reports': {
      const items = store.uinv_items ?? [];
      const balances = store.uinv_stock_balances ?? [];
      const ledger = store.uinv_stock_ledger ?? [];
      const id = String(reportRow.id || '').toLowerCase();
      rawRows = id.includes('movement') || id.includes('ledger') ? ledger : balances.length ? balances : items;
      summary = [
        { label: 'Catalog Items', value: items.length },
        { label: 'Stock Balances', value: balances.length },
        { label: 'Ledger Entries', value: ledger.length },
      ];
      sections = [
        buildDemoSectionFromRows(reportRow.name || 'Inventory Report', rawRows),
        buildDemoSectionFromRows('Catalog Items', items),
      ];
      break;
    }
    case 'admin_reports':
    default: {
      const ds = String(reportRow.dataset || '').toLowerCase();
      if (ds.includes('audit')) rawRows = store.audit_logs ?? [];
      else if (ds.includes('reserv')) rawRows = store.reservations ?? [];
      else if (ds.includes('folio')) rawRows = store.folios ?? [];
      else rawRows = store.hr_employees ?? [createDemoUser()];
      summary = [
        { label: 'Rows Returned', value: rawRows.length },
        { label: 'Dataset', value: reportRow.dataset_label || reportRow.dataset || table },
      ];
      sections = [buildDemoSectionFromRows(reportRow.name || 'Report Data', rawRows)];
      break;
    }
  }

  return {
    report: reportRow,
    dateRange: { start, end: today },
    summary,
    sections,
    rows: rawRows,
  };
}

function handleDemoReports(
  path: string,
  prefix: string,
  method: string,
  table: string,
  rawBody?: string,
): { status: number; body: any } | null {
  if (!path.startsWith(prefix)) return null;
  const sub = path.slice(prefix.length); // '', '/stats', '/run-all', '/:id', '/:id/data', '/:id/run'
  const rows = rowsFor(table);
  const now = new Date().toISOString();

  if (method === 'GET') {
    if (sub === '' || sub === '/') return { status: 200, body: rows };
    if (sub === '/stats') {
      const byCategory: Record<string, number> = {};
      for (const r of rows) byCategory[r.category] = (byCategory[r.category] || 0) + 1;
      return {
        status: 200,
        body: {
          total: rows.length,
          ready: rows.filter((r) => r.status === 'Ready').length,
          scheduled: rows.filter((r) => r.status === 'Scheduled').length,
          failed: rows.filter((r) => r.status === 'Failed').length,
          byCategory,
        },
      };
    }
    if (sub.endsWith('/data')) {
      const id = decodeURIComponent(sub.slice(1, -5));
      const found = rows.find((r) => r.id === id || r.report_key === id) ?? { id, report_key: id, name: id.toUpperCase() };
      return { status: 200, body: buildDemoReportData(table, found) };
    }
    const id = decodeURIComponent(sub.replace(/^\//, ''));
    const found = rows.find((r) => r.id === id || r.report_key === id);
    return found ? { status: 200, body: found } : { status: 404, body: { error: 'Report not found' } };
  }

  if (method === 'POST' && sub === '/run-all') {
    rows.forEach((r) => {
      r.status = 'Ready';
      r.last_run = now;
      r.updated_at = now;
      r.last_result = { generatedAt: now, ...buildDemoReportData(table, r) };
    });
    return { status: 200, body: { refreshed: rows.length, reports: rows } };
  }

  if (method === 'POST' && sub.endsWith('/run')) {
    const id = decodeURIComponent(sub.slice(1, -4));
    const found = rows.find((r) => r.id === id || r.report_key === id);
    if (!found) return { status: 404, body: { error: 'Report not found' } };
    const data = buildDemoReportData(table, found);
    found.status = 'Ready';
    found.last_run = now;
    found.updated_at = now;
    found.last_result = { generatedAt: now, summary: data.summary, sections: data.sections };
    return { status: 200, body: { ...found } };
  }

  if (method === 'PATCH') {
    const id = decodeURIComponent(sub.replace(/^\//, ''));
    const found = rows.find((r) => r.id === id || r.report_key === id);
    if (!found) return { status: 404, body: { error: 'Report not found' } };
    try {
      const patch = rawBody ? JSON.parse(rawBody) : {};
      if (patch.frequency) found.frequency = patch.frequency;
      if (patch.format) found.format = patch.format;
      if (patch.status) found.status = patch.status;
      found.updated_at = now;
    } catch { /* ignore */ }
    return { status: 200, body: { ...found } };
  }

  return null;
}

const REPORT_ROUTE_MAP: [string, string][] = [
  ['/api/proc-portal/reports', 'proc_reports'],
  ['/api/hk-portal/reports', 'hk_reports'],
  ['/api/eng-portal/reports', 'eng_reports'],
  ['/api/fb/reports', 'fb_reports'],
  ['/api/ops-portal/reports', 'ops_reports'],
  ['/api/rms-portal/reports', 'rms_reports'],
  ['/api/sec-portal/reports', 'sec_reports'],
  ['/api/concierge/reports', 'concierge_reports'],
  ['/api/spa-wellness/reports', 'spa_reports'],
  ['/api/fin-portal/reports', 'fin_reports'],
];

function handleCustomDemoReports(path: string, m: string, rawBody?: string): { status: number; body: any } | null {
  const now = new Date().toISOString();

  // Admin reports (/api/admin/reports)
  if (path.startsWith('/api/admin/reports')) {
    const sub = path.slice('/api/admin/reports'.length);
    const rows = rowsFor('admin_reports');
    if (m === 'GET' && (sub === '' || sub === '/')) return { status: 200, body: { reports: rows } };
    if (m === 'GET' && sub === '/stats') {
      const byCategory: Record<string, number> = {};
      for (const r of rows) byCategory[r.category] = (byCategory[r.category] || 0) + 1;
      return { status: 200, body: { total: rows.length, ready: rows.filter(r => r.status === 'Ready').length, scheduled: rows.filter(r => r.status === 'Scheduled').length, failed: rows.filter(r => r.status === 'Failed').length, byCategory } };
    }
    if (m === 'POST' && sub === '/run-all') {
      rows.forEach((r) => { r.status = 'Ready'; r.last_run = now; r.updated_at = now; });
      return { status: 200, body: { refreshed: rows.length, reports: rows } };
    }
    if (m === 'POST' && sub.endsWith('/run')) {
      const id = decodeURIComponent(sub.slice(1, -4));
      const found = rows.find((r) => r.id === id);
      if (!found) return { status: 404, body: { error: 'Report not found' } };
      found.status = 'Ready';
      found.last_run = now;
      found.updated_at = now;
      const data = buildDemoReportData('admin_reports', found);
      return { status: 200, body: { report: found, rows: data.rows } };
    }
    if (m === 'PATCH') {
      const id = decodeURIComponent(sub.replace(/^\//, ''));
      const found = rows.find((r) => r.id === id);
      if (!found) return { status: 404, body: { error: 'Report not found' } };
      try {
        const patch = rawBody ? JSON.parse(rawBody) : {};
        if (patch.frequency) found.frequency = patch.frequency;
        if (patch.format) found.format = patch.format;
        if (patch.status) found.status = patch.status;
      } catch { /* ignore */ }
      return { status: 200, body: found };
    }
  }

  // Transportation reports (/api/transport/reports, /report/:id/data, /report/:id/run)
  if (path.startsWith('/api/transport/reports')) {
    const normalized = path.replace('/api/transport/reports/report/', '/api/transport/reports/');
    const res = handleDemoReports(normalized, '/api/transport/reports', m, 'transport_reports', rawBody);
    if (res) return res;
  }

  // Banquet & Events reports (/api/banquet-events/reports)
  if (path.startsWith('/api/banquet-events/reports')) {
    const sub = path.slice('/api/banquet-events/reports'.length);
    if (m === 'GET' && sub === '/generated') {
      return { status: 200, body: rowsFor('banquet_generated_reports') };
    }
    if (m === 'GET' && sub.startsWith('/generated/') && sub.endsWith('/export')) {
      return { status: 200, body: 'Report,Type,Status\nBanquet Event Summary,Event Summary,Completed\n' };
    }
    const res = handleDemoReports(path, '/api/banquet-events/reports', m, 'banquet_reports', rawBody);
    if (res) return res;
  }

  // Inventory reports (/api/uinv-portal/reports/:id)
  if (path.startsWith('/api/uinv-portal/reports/') && m === 'GET') {
    const id = decodeURIComponent(path.slice('/api/uinv-portal/reports/'.length));
    const data = buildDemoReportData('uinv_reports', { id, name: id.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) });
    return { status: 200, body: { title: data.report.name, summary: data.summary, sections: data.sections, rows: data.rows, data: data.rows } };
  }

  // HR Analytics reports (/api/hr-portal/analytics/*)
  if (path.startsWith('/api/hr-portal/analytics')) {
    const sub = path.slice('/api/hr-portal/analytics'.length);
    const rows = rowsFor('hr_reports');
    if (m === 'GET' && sub.startsWith('/all')) return { status: 200, body: rows };
    if (m === 'GET' && sub.startsWith('/data/')) {
      const id = decodeURIComponent(sub.slice('/data/'.length));
      const found = rows.find((r) => r.id === id) ?? rows[0];
      return { status: 200, body: buildDemoReportData('hr_reports', found || { id }) };
    }
    if (m === 'POST' && sub.endsWith('/run')) {
      const id = decodeURIComponent(sub.slice(1, -4));
      const found = rows.find((r) => r.id === id);
      if (found) { found.status = 'Ready'; found.last_run = now; }
      return { status: 200, body: found || { status: 'Ready', last_run: now } };
    }
  }

  // F&B analytics (/api/fb/analytics/*)
  if (path.startsWith('/api/fb/analytics') && m === 'GET') {
    const orders = store.fb_orders ?? [];
    const menu = store.menu_items ?? [];
    if (path.includes('/summary')) {
      const totalRevenue = orders.reduce((s: number, o: any) => s + Number(o.total || o.amount || 0), 0);
      return { status: 200, body: { totalRevenue, ordersCount: orders.length, avgCheck: orders.length ? Math.round(totalRevenue / orders.length) : 0, menuCount: menu.length } };
    }
    if (path.includes('/menu')) return { status: 200, body: menu };
    return { status: 200, body: orders };
  }

  // Executive BI Reports Center (/api/executive/reports-center)
  if (path.startsWith('/api/executive/reports-center')) {
    const sub = path.slice('/api/executive/reports-center'.length);
    const allSources: [string, string, string][] = [
      ['finance', 'fin_reports', 'financial'],
      ['fb', 'fb_reports', 'operational'],
      ['housekeeping', 'hk_reports', 'operational'],
      ['engineering', 'eng_reports', 'operational'],
      ['operations', 'ops_reports', 'executive'],
      ['rms', 'rms_reports', 'forecast'],
      ['procurement', 'proc_reports', 'operational'],
      ['security', 'sec_reports', 'operational'],
      ['concierge', 'concierge_reports', 'operational'],
      ['spa', 'spa_reports', 'operational'],
      ['banquet', 'banquet_reports', 'operational'],
      ['hr', 'hr_reports', 'operational'],
    ];
    if (m === 'GET' && (sub === '' || sub === '/')) {
      const reports = allSources.flatMap(([source, tbl, category]) =>
        rowsFor(tbl).map((r) => ({
          id: `${source}:${r.id}`,
          rawId: r.id,
          source,
          category,
          name: r.name,
          description: r.description,
          format: r.format || 'PDF',
          frequency: r.frequency || 'Daily',
          status: String(r.status || 'Ready').toLowerCase(),
          lastRun: r.last_run || now,
        })),
      );
      return { status: 200, body: { reports, total: reports.length } };
    }
    if (m === 'POST' && sub === '/run-all') {
      let refreshed = 0;
      for (const [, tbl] of allSources) {
        for (const r of rowsFor(tbl)) { r.status = 'Ready'; r.last_run = now; refreshed++; }
      }
      return { status: 200, body: { refreshed, errors: [] } };
    }
    const parts = sub.split('/').filter(Boolean);
    if (parts.length >= 2) {
      const [source, rawId, action] = parts;
      const match = allSources.find(([s]) => s === source);
      if (match) {
        const tbl = match[1];
        const found = rowsFor(tbl).find((r) => r.id === decodeURIComponent(rawId));
        if (found && m === 'POST' && action === 'run') {
          found.status = 'Ready';
          found.last_run = now;
          const data = buildDemoReportData(tbl, found);
          const firstSec = data.sections[0] || { columns: [], rows: [] };
          return {
            status: 200,
            body: {
              ok: true,
              lastRun: now,
              status: 'ready',
              queryId: found.id,
              query: { id: found.id, columns: firstSec.columns, rows: firstSec.rows, rowCount: firstSec.rows.length, tookMs: 12 },
            },
          };
        }
        if (found && m === 'PATCH') {
          try {
            const patch = rawBody ? JSON.parse(rawBody) : {};
            if (patch.frequency) found.frequency = patch.frequency;
            if (patch.format) found.format = patch.format;
            if (patch.status) found.status = patch.status;
          } catch { /* ignore */ }
          return { status: 200, body: { ok: true } };
        }
      }
    }
  }

  return null;
}

/**
 * Answer a `/api/*` request locally. Returns {status, body}.
 */
export function handleDemoApi(pathname: string, method: string, rawBody?: string): { status: number; body: any } {
  const path = pathname.replace(/\/+$/, '') || '/';
  const m = method.toUpperCase();

  // Interactive report registries (GET/POST/PATCH) across all portals
  for (const [prefix, table] of REPORT_ROUTE_MAP) {
    const res = handleDemoReports(path, prefix, m, table, rawBody);
    if (res) return res;
  }
  const customReportRes = handleCustomDemoReports(path, m, rawBody);
  if (customReportRes) return customReportRes;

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
    case '/api/front-office/guests':
      return { status: 200, body: { guests: store.guests ?? [], total: (store.guests ?? []).length } };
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
    case '/api/fin-portal/chart-of-accounts':
      return { status: 200, body: store.fin_chart_of_accounts ?? [] };
    default:
      break;
  }

  // ── Prefix-based Portal Routes ─────────────────────────────────────────
  if (path.startsWith('/api/accounts-payable')) {
    if (path.includes('/vendors')) return { status: 200, body: store.proc_vendors ?? [] };
    if (path.includes('/bills')) return { status: 200, body: store.fin_ap_bills ?? [] };
    if (path.includes('/payments')) return { status: 200, body: store.folio_payments ?? [] };
    return { status: 200, body: store.fin_ap_bills ?? [] };
  }
  if (path.startsWith('/api/fixed-assets')) {
    return { status: 200, body: store.fin_fixed_assets ?? [] };
  }
  if (path.startsWith('/api/budgeting')) {
    return { status: 200, body: store.proc_budgets ?? [] };
  }
  if (
    path.startsWith('/api/bank-reconciliation') ||
    path.startsWith('/api/cost-center') ||
    path.startsWith('/api/erca-vat') ||
    path.startsWith('/api/expense-management') ||
    path.startsWith('/api/period-close') ||
    path.startsWith('/api/revenue-accounting') ||
    path.startsWith('/api/treasury')
  ) {
    return { status: 200, body: store.fin_journals ?? [] };
  }
  if (path.startsWith('/api/trial-balance')) {
    const coa = store.fin_chart_of_accounts ?? [];
    const rows = coa.map((a: any) => {
      const isDebit = a.type === 'Asset' || a.type === 'Expense';
      return {
        code: a.code,
        name: a.name,
        type: a.type,
        debit: isDebit ? a.balance : 0,
        credit: isDebit ? 0 : a.balance,
      };
    });
    const totalDebit = rows.reduce((s: number, r: any) => s + r.debit, 0);
    const totalCredit = rows.reduce((s: number, r: any) => s + r.credit, 0);
    return { status: 200, body: { rows, totalDebit, totalCredit, balanced: totalDebit === totalCredit } };
  }
  if (path.startsWith('/api/financial-statements')) {
    const coa = store.fin_chart_of_accounts ?? [];
    const mapAcct = (a: any) => ({
      account_id: a.id,
      account_code: a.code,
      account_name: a.name,
      amount: Number(a.balance || 0),
    });
    const assets = coa.filter((a: any) => a.type === 'Asset').map(mapAcct);
    const liabilities = coa.filter((a: any) => a.type === 'Liability').map(mapAcct);
    const equityBase = coa.filter((a: any) => a.type === 'Equity').map(mapAcct);
    const revenue = coa.filter((a: any) => a.type === 'Revenue').map(mapAcct);
    const expenses = coa.filter((a: any) => a.type === 'Expense').map(mapAcct);
    const totalRevenue = revenue.reduce((s: number, r: any) => s + r.amount, 0);
    const totalExpenses = expenses.reduce((s: number, e: any) => s + e.amount, 0);
    const netProfit = totalRevenue - totalExpenses;
    const equity = [
      ...equityBase,
      { account_id: 'COA-NET-PROFIT', account_code: '3999', account_name: 'Current Period Net Income', amount: netProfit },
    ];
    const totalAssets = assets.reduce((s: number, a: any) => s + a.amount, 0);
    const totalLiabilities = liabilities.reduce((s: number, l: any) => s + l.amount, 0);
    const totalEquity = equity.reduce((s: number, e: any) => s + e.amount, 0);

    if (path.includes('/profit-loss')) {
      return {
        status: 200,
        body: {
          period: { start: new Date(new Date().getFullYear(), 0, 1).toISOString().slice(0, 10), end: new Date().toISOString().slice(0, 10) },
          revenue,
          expenses,
          summary: {
            total_revenue: totalRevenue,
            total_expenses: totalExpenses,
            gross_profit: totalRevenue - (expenses[0]?.amount || 0),
            net_profit: netProfit,
          },
        },
      };
    }
    if (path.includes('/balance-sheet')) {
      return {
        status: 200,
        body: {
          as_of_date: new Date().toISOString().slice(0, 10),
          assets,
          liabilities,
          equity,
          summary: {
            total_assets: totalAssets,
            total_liabilities: totalLiabilities,
            total_equity: totalEquity,
            is_balanced: Math.abs(totalAssets - (totalLiabilities + totalEquity)) < 0.01,
            difference: Math.round((totalAssets - (totalLiabilities + totalEquity)) * 100) / 100,
          },
        },
      };
    }
    if (path.includes('/cash-flow')) {
      const operatingChanges = [
        { account_id: 'cf-ar', account_code: '1200', account_name: 'Accounts Receivable Change', amount: -4200 },
        { account_id: 'cf-ap', account_code: '2010', account_name: 'Accounts Payable Change', amount: 3100 },
      ];
      const operatingTotal = netProfit + operatingChanges.reduce((s, c) => s + c.amount, 0);
      const investingItems = [{ account_id: 'cf-capex', account_code: '1500', account_name: 'Equipment & Property Additions', amount: -8500 }];
      const investingTotal = -8500;
      const financingItems = [{ account_id: 'cf-eq', account_code: '3000', account_name: 'Owner Capital Reserve', amount: 0 }];
      const financingTotal = 0;
      return {
        status: 200,
        body: {
          period: { start: new Date(new Date().getFullYear(), 0, 1).toISOString().slice(0, 10), end: new Date().toISOString().slice(0, 10) },
          operating_activities: { net_profit: netProfit, working_capital_changes: operatingChanges, total: operatingTotal },
          investing_activities: { items: investingItems, total: investingTotal },
          financing_activities: { items: financingItems, total: financingTotal },
          summary: {
            net_cash_change: operatingTotal + investingTotal + financingTotal,
            operating_total: operatingTotal,
            investing_total: investingTotal,
            financing_total: financingTotal,
          },
        },
      };
    }
    return { status: 200, body: { incomeStatement: revenue, balanceSheet: assets, cashFlow: [], equity } };
  }
  if (path.startsWith('/api/b2b')) {
    return { status: 200, body: { operators: store.b2b_operators ?? [], allotments: [], contracts: store.proc_contracts ?? [], vouchers: [], data: store.b2b_operators ?? [] } };
  }
  if (path.startsWith('/api/group-profiles')) {
    return { status: 200, body: { profiles: store.group_bookings ?? [], data: store.group_bookings ?? [] } };
  }
  if (path.startsWith('/api/reservation-series')) {
    return { status: 200, body: { series: [], reservations: store.reservations ?? [] } };
  }
  if (path.startsWith('/api/inventory/')) {
    if (path.includes('/menu-items')) return { status: 200, body: { items: store.menu_items ?? [], data: store.menu_items ?? [] } };
    return { status: 200, body: { recipes: store.recipes ?? [], subRecipes: [], history: store.uinv_stock_ledger ?? [], data: store.recipes ?? [] } };
  }
  if (path.startsWith('/api/kds')) {
    return { status: 200, body: { instances: [], orders: store.fb_orders ?? [], data: store.fb_orders ?? [] } };
  }
  if (path.startsWith('/api/gift-shop')) {
    return { status: 200, body: { sales: store.gift_shop_sales ?? [], issues: [], items: store.gift_shop_items ?? [], data: store.gift_shop_items ?? [] } };
  }
  if (path.startsWith('/api/yield-policies')) {
    return { status: 200, body: { policies: store.yield_policies ?? [], data: store.yield_policies ?? [] } };
  }
  if (path.startsWith('/api/airport-shuttle-requests')) {
    return { status: 200, body: { requests: store.transport_requests ?? [], data: store.transport_requests ?? [] } };
  }

  if (path.startsWith('/api/admin/control/overview')) {
    return {
      status: 200,
      body: {
        activeUsers: 12,
        users: 15,
        roles: 4,
        licensesActive: 15,
        properties: 1,
        organizations: 1,
        departments: 18,
        featureFlags: { enabled: 18, total: 18 },
        devices: { online: 6, total: 6 },
        paymentGatewaysEnabled: 3,
        auditEvents24h: 42,
        failedEvents24h: 0,
        generatedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    };
  }

  if (path.startsWith('/api/hk-portal/')) {
    if (path.includes('/dashboard/alerts')) return { status: 200, body: store.hk_dashboard_alerts ?? [] };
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
    if (path.includes('/inspections')) return { status: 200, body: { inspections: store.room_inspections ?? [], data: store.room_inspections ?? [] } };
    if (path.includes('/lost-found')) return { status: 200, body: { items: store.hk_lost_found ?? [], data: store.hk_lost_found ?? [] } };
    if (path.includes('/laundry')) return { status: 200, body: { items: store.hk_laundry ?? [], data: store.hk_laundry ?? [] } };
    if (path.includes('/minibar')) {
      const mbRooms = (store.rooms ?? []).map((rm: any) => ({
        id: rm.id,
        roomNumber: rm.number || rm.room_number || String(rm.id),
        roomType: rm.type || rm.room_type || 'Standard',
        guestName: null,
        reservationId: null,
        status: 'Checked',
        totalCharge: 0,
        consumedItems: [],
        inventory: [],
        lastCheckedAt: null,
      }));
      return {
        status: 200,
        body: {
          rooms: mbRooms,
          log: [],
          catalog: [],
          summary: {
            totalRooms: mbRooms.length,
            checked: mbRooms.length,
            pendingRestock: 0,
            restocked: 0,
            posted: 0,
            lowStock: 0,
            totalCharges: 0,
            totalItemsConsumed: 0,
            catalogCount: 0,
            autoReplenishCount: 0,
          },
        },
      };
    }
    return { status: 200, body: { ...defaultGetBody(), tasks: store.housekeeping_task_mgmt ?? [] } };
  }

  if (path.startsWith('/api/eng-portal/')) {
    if (path.includes('/dashboard/alerts')) return { status: 200, body: store.eng_dashboard_alerts ?? [] };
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
    if (path.includes('/spare-parts/requisitions')) return { status: 200, body: { requisitions: [], data: [] } };
    if (path.includes('/spare-parts/reorder-recommendations') || path.includes('/spare-parts-transactions')) return { status: 200, body: [] };
    if (path.includes('/spare-parts')) return { status: 200, body: store.eng_spare_parts ?? [] };
    if (path.includes('/supply-procurement/forecast')) return { status: 200, body: [] };
    if (path.includes('/supply-procurement/requisitions')) return { status: 200, body: [] };
    if (path.includes('/supply-procurement/suppliers')) return { status: 200, body: store.proc_vendors ?? [] };
    if (path.includes('/supply-procurement/stats')) {
      return {
        status: 200,
        body: { totalRequisitions: 0, pendingApprovals: 0, activeSuppliers: (store.proc_vendors ?? []).length, monthlySpend: 0, lowStockAlerts: 0 },
      };
    }
    if (path.includes('/technicians/available-employees')) return { status: 200, body: { employees: store.hr_employees ?? [] } };
    if (path.includes('/technicians/attendance/summary')) {
      return {
        status: 200,
        body: { propertyId: 'prop-demo-1', summary: [], totals: { staffCount: (store.hr_employees ?? []).length, totalHours: 24, totalOvertime: 0, avgAttendanceRate: 100 } },
      };
    }
    if (path.includes('/technicians/attendance')) {
      return {
        status: 200,
        body: { propertyId: 'prop-demo-1', attendance: store.hr_attendance ?? [], summary: { total: (store.hr_attendance ?? []).length, present: (store.hr_attendance ?? []).length, late: 0, absent: 0, onLeave: 0, totalHours: 24, totalOvertime: 0 } },
      };
    }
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
    if (path.includes('/dashboard/kpis')) {
      return {
        status: 200,
        body: {
          kpis: {
            openRequisitions: 4,
            pendingApprovals: 2,
            openRFQs: 3,
            openPOs: 5,
            overduePOs: 1,
            pendingDeliveries: 3,
            totalSpend: 48200,
            monthlySpend: 12450,
            annualSpend: 142800,
            procurementSavings: 3420,
            activeSuppliers: 14,
            activeAlerts: 2,
            budgetUtilization: 72,
            supplierPerformance: 94,
            contractExpiry: 1,
            supplierRisk: 1,
            departmentRequisitions: 8,
            departmentForecasts: 5,
            totalForecasts: 12,
            engineeringRequisitions: 3,
            housekeepingRequisitions: 2,
            foodBeverageRequisitions: 3,
          },
        },
      };
    }
    if (path.includes('/dashboard/alerts')) {
      return {
        status: 200,
        body: {
          alerts: [
            { id: 'pa-1', property_id: 'prop-demo-1', alert_type: 'Pending Approval', severity: 'High', title: 'HK Linen Replenishment PR', description: 'REQ-302 ($860) awaiting procurement sign-off.', entity_type: 'requisition', entity_id: 'REQ-302', action_required: true, is_resolved: false, created_at: new Date().toISOString() },
            { id: 'pa-2', property_id: 'prop-demo-1', alert_type: 'Delivery Due', severity: 'Medium', title: 'PO-2026-089 Due Tomorrow', description: 'EthioClean Hospitality Supplies delivery scheduled.', entity_type: 'po', entity_id: 'PO-2026-089', action_required: false, is_resolved: false, created_at: new Date().toISOString() },
          ],
        },
      };
    }
    if (path.includes('/dashboard/sections')) {
      return {
        status: 200,
        body: {
          spendTrend: [
            { month: 'Jul', spend: 9200 },
            { month: 'Aug', spend: 10800 },
            { month: 'Sep', spend: 11400 },
            { month: 'Oct', spend: 10900 },
            { month: 'Nov', spend: 13200 },
            { month: 'Dec', spend: 12450 },
          ],
          openRequisitions: [
            { id: 'REQ-301', pr_number: 'PR-2026-301', department: 'F&B', requester: 'Chef Solomon', priority: 'High', estimated_total: 1420 },
            { id: 'REQ-302', pr_number: 'PR-2026-302', department: 'Housekeeping', requester: 'Bethlehem Girma', priority: 'Normal', estimated_total: 860 },
          ],
          supplierPerformance: [
            { id: 'VND-1', legal_name: 'Addis Highland Roasters', quality_score: 98, on_time_delivery_rate: 97, overall_score: 97, risk_level: 'Low' },
            { id: 'VND-2', legal_name: 'EthioClean Hospitality Supplies', quality_score: 94, on_time_delivery_rate: 92, overall_score: 93, risk_level: 'Low' },
          ],
          deliveryAlerts: [
            { id: 'da-1', po_id: 'PO-2026-089', expected_date: new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 10), total_items: 12, status: 'In Transit' },
          ],
          contractExpiry: [
            { id: 'ce-1', contract_number: 'CNT-2026-014', end_date: new Date(Date.now() + 86400000 * 28).toISOString().slice(0, 10), contract_value: 24000 },
          ],
          budgetUtilization: [
            { id: 'bu-1', budget_code: 'FB-2026', department: 'Food & Beverage', category: 'Ingredients', budgeted_amount: 25000, committed_amount: 4200, actual_spend: 13800 },
            { id: 'bu-2', budget_code: 'HK-2026', department: 'Housekeeping', category: 'Linen & Supplies', budgeted_amount: 12000, committed_amount: 1800, actual_spend: 6900 },
          ],
          supplierRisk: [],
        },
      };
    }
    if (path.includes('/vendors') || path.includes('/suppliers')) return { status: 200, body: { vendors: store.proc_vendors ?? [], suppliers: store.proc_vendors ?? [], data: store.proc_vendors ?? [] } };
    if (path.includes('/requisitions')) return { status: 200, body: { requisitions: store.proc_requisitions ?? [], data: store.proc_requisitions ?? [] } };
    if (path.includes('/purchase-orders') || path.includes('/orders')) return { status: 200, body: { purchaseOrders: store.proc_purchase_orders ?? [], orders: store.proc_purchase_orders ?? [], data: store.proc_purchase_orders ?? [] } };
    if (path.includes('/rfqs')) return { status: 200, body: { rfqs: store.proc_rfqs ?? [], data: store.proc_rfqs ?? [] } };
    if (path.includes('/contracts')) return { status: 200, body: { contracts: store.proc_contracts ?? [], data: store.proc_contracts ?? [] } };
    if (path.includes('/budgets')) return { status: 200, body: { budgets: store.proc_budgets ?? [], data: store.proc_budgets ?? [] } };
    if (path.includes('/deliveries') || path.includes('/receiving')) return { status: 200, body: { deliveries: store.proc_deliveries ?? [], data: store.proc_deliveries ?? [] } };
    if (path.includes('/savings')) {
      const sav = store.proc_savings ?? [];
      const totalSavings = sav.reduce((s: number, x: any) => s + (Number(x.amount) || 0), 0);
      return { status: 200, body: { savings: sav, totalSavings, data: sav } };
    }
    return { status: 200, body: { ...defaultGetBody(), vendors: store.proc_vendors ?? [] } };
  }

  if (path.startsWith('/api/sec-portal/')) {
    if (path.includes('/dashboard/overview')) {
      return {
        status: 200,
        body: {
          kpis: {
            activeIncidents: 1, criticalIncidents: 0, openInvestigations: 1, highPriorityInvestigations: 0,
            patrolCompletion: 94, patrolsToday: 6, activeAlarms: 0, unacknowledgedAlarms: 0,
            accessViolations: 0, visitorsOnProperty: 4, lostFoundOpen: 2, lostFoundPendingClaims: 1,
            fireIssues: 0, fireOverdue: 0, cctvOnlinePct: 100, cctvTotal: 24,
            topRiskLevel: 'Low', highCriticalRisks: 0, staffOnDuty: 6, staffTotal: 10, keysIssued: 14,
          },
          incidentCategories: [
            { name: 'Access Control', value: 3 },
            { name: 'Lost Keycard', value: 5 },
            { name: 'Delivery Gate', value: 4 },
          ],
          incidentTrend: [
            { date: 'Mon', label: 'Mon', incidents: 2, resolved: 2 },
            { date: 'Tue', label: 'Tue', incidents: 1, resolved: 1 },
            { date: 'Wed', label: 'Wed', incidents: 3, resolved: 2 },
            { date: 'Thu', label: 'Thu', incidents: 1, resolved: 1 },
            { date: 'Fri', label: 'Fri', incidents: 1, resolved: 1 },
          ],
          riskByCategory: [
            { name: 'Perimeter', risk: 15 },
            { name: 'Fire Safety', risk: 10 },
            { name: 'Key Control', risk: 22 },
          ],
          patrolActivity: [
            { name: 'Morning', patrols: 4, completion: 100 },
            { name: 'Evening', patrols: 4, completion: 95 },
            { name: 'Night', patrols: 4, completion: 92 },
          ],
          alerts: [
            { id: 'sa-1', property_id: 'prop-demo-1', type: 'Patrol Missed', message: 'Floors 1–4 corridor patrol checkpoint #6 pending.', priority: 'Low', status: 'Active', ref_id: 'PAT-2', location: 'Floor 3', snoozed_until: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
          ],
        },
      };
    }
    if (path.includes('/incidents')) return { status: 200, body: { incidents: store.sec_incidents ?? [], data: store.sec_incidents ?? [] } };
    if (path.includes('/patrols')) return { status: 200, body: { patrols: store.sec_patrols ?? [], data: store.sec_patrols ?? [] } };
    if (path.includes('/visitors')) return { status: 200, body: { visitors: store.sec_visitor_logs ?? [], data: store.sec_visitor_logs ?? [] } };
    return { status: 200, body: { ...defaultGetBody(), incidents: store.sec_incidents ?? [] } };
  }

  if (path.startsWith('/api/transport/')) {
    if (path.includes('/dashboard')) {
      return {
        status: 200,
        body: {
          kpis: {
            activeTrips: 2, enRoute: 1, scheduledToday: 6, completedToday: 4,
            airportPickups: 3, airportDropoffs: 2, fleetUtilization: 78,
            vehiclesAvailable: 5, totalVehicles: 7, driversOnDuty: 5, totalDrivers: 8,
            pendingRequests: 2, onTimeRate: 96, fuelToday: 84, revenueToday: 340, alertsCount: 1,
          },
          tripsByType: [
            { name: 'Airport Transfer', value: 14 },
            { name: 'City Shuttle', value: 8 },
            { name: 'VIP Chauffeur', value: 5 },
          ],
          revenueTrend: [
            { date: 'Mon', revenue: 280, trips: 8 },
            { date: 'Tue', revenue: 320, trips: 10 },
            { date: 'Wed', revenue: 290, trips: 9 },
            { date: 'Thu', revenue: 360, trips: 11 },
            { date: 'Fri', revenue: 340, trips: 10 },
          ],
          vehicleUtilization: [
            { vehicle: 'VIP Sedan', utilization: 84 },
            { vehicle: 'HiAce Shuttle', utilization: 72 },
          ],
          driverPerformance: [
            { name: 'Yonas Haile', trips: 18, onTime: 98 },
            { name: 'Biruk Tesfaye', trips: 15, onTime: 95 },
          ],
          alerts: [
            { type: 'Flight Delayed', message: 'ET-309 arrival shifted +25 mins (Bole Terminal 2).', time: new Date().toISOString(), severity: 'warning' },
          ],
        },
      };
    }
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

  if (path.startsWith('/api/banquet-events')) {
    if (path.includes('/events')) return { status: 200, body: store.banquet_events ?? [] };
    if (path.includes('/venues')) return { status: 200, body: store.banquet_venues ?? [] };
    if (path.includes('/beos')) return { status: 200, body: store.banquet_beos ?? [] };
    if (path.includes('/tasks')) return { status: 200, body: store.banquet_tasks ?? [] };
    if (path.includes('/alerts')) {
      const now = new Date().toISOString();
      return {
        status: 200,
        body: [
          { id: 'ba-1', type: 'BEO', message: 'TechCorp Annual Summit AV setup confirmation due.', severity: 'Warning', timestamp: now, createdAt: now, date: now },
        ],
      };
    }
    if (path.includes('/kpis')) {
      return {
        status: 200,
        body: {
          eventsToday: 1, eventsThisWeek: 3, eventsThisMonth: 9,
          confirmedBookings: 6, tentativeBookings: 2, cancelledBookings: 0,
          totalRevenue: 28400, pendingDeposits: 4200, beoCompletion: 88, taskCompletion: 92, departmentReadiness: 95,
        },
      };
    }
    return { status: 200, body: [] };
  }

  if (path.startsWith('/api/sales-events')) {
    if (path.includes('/venues')) return { status: 200, body: { venues: store.banquet_venues ?? [], data: store.banquet_venues ?? [] } };
    if (path.includes('/leads')) return { status: 200, body: store.sales_leads ?? [] };
    return { status: 200, body: { events: store.banquet_events ?? [], leads: store.sales_leads ?? [], venues: store.banquet_venues ?? [], data: store.banquet_events ?? [] } };
  }

  if (path === '/api/sales' || path.startsWith('/api/sales/')) {
    if (path.includes('/analytics')) {
      return { status: 200, body: { totalLeads: (store.sales_leads ?? []).length, wonLeads: 1, totalPipelineValue: 56700 } };
    }
    if (path.includes('/leads')) return { status: 200, body: store.sales_leads ?? [] };
    if (path.includes('/corporate-accounts')) return { status: 200, body: DEMO_CORPORATE_ACCOUNTS };
    if (path.includes('/dashboard')) return { status: 200, body: DEMO_SALES_DASHBOARD_WIDGETS };
    return { status: 200, body: [] };
  }

  if (path.startsWith('/api/concierge/')) {
    if (path.includes('/dashboard/kpi')) {
      return {
        status: 200,
        body: {
          activeGuestRequests: 3, vipGuestsInHouse: 2, openConciergeTasks: 4,
          transportationRequests: 2, restaurantReservations: 5, tourBookings: 2,
          pendingDeliveries: 1, guestSatisfactionScore: 4.9, averageResponseTime: 8,
          serviceCompletionRate: 96, overdueRequests: 0, escalationThreshold: 45,
        },
      };
    }
    if (path.includes('/dashboard/alerts')) {
      return {
        status: 200,
        body: [
          { id: 'ca-1', type: 'VIP Arrival', message: 'Alemayehu Bekele (Suite 201) requested airport pickup at 16:00.', severity: 'Info', timestamp: new Date().toISOString(), guestId: 'guest-1' },
          { id: 'ca-2', type: 'Urgent Guest Request', message: 'Hypoallergenic pillows requested for Room 201.', severity: 'Warning', timestamp: new Date().toISOString(), requestId: 'GR-1' },
        ],
      };
    }
    return { status: 200, body: { requests: store.guest_requests ?? [], services: store.guest_services ?? [], messages: store.guest_communications ?? [], data: store.guest_requests ?? [] } };
  }

  if (path.startsWith('/api/rms-portal/')) {
    if (path.includes('/dashboard')) {
      return {
        status: 200,
        body: {
          kpis: {
            occupancyRate: 78.5, adr: 164, revpar: 128.7, goppar: 84.2,
            revenuePerGuest: 210, totalRevenue: 120600, marketPenetration: 108,
            mpi: 1.08, rgci: 1.12, forecastRevenue: 138000, revenueGrowth: 14.2,
            pendingRecommendations: 2, parityViolations: 0, forecastAccuracy: 94.5,
          },
          recommendations: [
            { id: 'rms-1', room_type: 'Deluxe Room', confidence: 92, reason: 'Weekend demand surge (+18% pace vs last year)', details: { currentRate: 159, recommendedRate: 179 } },
            { id: 'rms-2', room_type: 'Suite', confidence: 86, reason: 'Corporate summit compression in Addis Ababa', details: { currentRate: 259, recommendedRate: 289 } },
          ],
          parity: [
            { channel: 'Direct Website', status: 'ok', rate: 159, channelRate: 159 },
            { channel: 'Booking.com', status: 'ok', rate: 159, channelRate: 159 },
            { channel: 'Expedia', status: 'ok', rate: 159, channelRate: 159 },
          ],
          competitors: [
            { name: 'SELEDA Demo Grand Hotel', rate: 159, occupancy: 78.5, adr: 164, revpar: 128.7, isOurs: true },
            { name: 'Sheraton Addis Comp', rate: 195, occupancy: 74, adr: 190, revpar: 140.6 },
            { name: 'Skylight Comp', rate: 168, occupancy: 81, adr: 170, revpar: 137.7 },
          ],
          forecast: [0, 1, 2].map((offset, idx) => {
            const d = new Date();
            d.setDate(d.getDate() + offset);
            const levels = ['High', 'High', 'Peak'];
            return {
              day: d.toLocaleDateString('en-US', { weekday: 'short' }),
              date: d.toISOString().slice(0, 10),
              forecast: 76 + idx * 4,
              demand: 76 + idx * 4,
              adr: 158 + idx * 5,
              confidence: 95 - idx,
              level: levels[idx],
            };
          }),
          live: true,
        },
      };
    }
    return { status: 200, body: [] };
  }

  if (path.startsWith('/api/ops-portal/')) {
    if (path.includes('/dashboard')) {
      return {
        status: 200,
        body: {
          period: 'today',
          generatedAt: new Date().toISOString(),
          groups: {
            rooms: [
              { title: 'Occupancy Rate', value: '78.5%', change: 6.2, trend: 'up', caption: '8 of 11 rooms' },
              { title: 'Arrivals Today', value: 2, change: 0, trend: 'stable', caption: '1 VIP' },
              { title: 'Departures Today', value: 1, change: 0, trend: 'stable', caption: 'On schedule' },
              { title: 'Out of Order', value: 1, change: 0, trend: 'down', caption: 'Suite 302 HVAC' },
            ],
            revenue: [
              { title: 'Total Revenue Today', value: 6840, change: 12.4, trend: 'up', money: true },
              { title: 'Rooms Revenue', value: 4120, change: 8.1, trend: 'up', money: true },
              { title: 'F&B Revenue', value: 2720, change: 15.3, trend: 'up', money: true },
              { title: 'ADR', value: 164, change: 4.5, trend: 'up', money: true },
            ],
            guest: [
              { title: 'In-House Guests', value: 5, change: 2, trend: 'up' },
              { title: 'VIPs In-House', value: 2, change: 1, trend: 'up' },
              { title: 'Open Requests', value: 3, change: -1, trend: 'down' },
              { title: 'Satisfaction', value: '4.8/5', change: 0.2, trend: 'up' },
            ],
            operations: [
              { title: 'HK Clean Progress', value: '68%', change: 5, trend: 'up' },
              { title: 'Open Work Orders', value: 2, change: -1, trend: 'down' },
              { title: 'Staff On Duty', value: 46, change: 0, trend: 'stable' },
              { title: 'Pending Approvals', value: 2, change: 0, trend: 'stable' },
            ],
          },
          roomStatusDist: [
            { name: 'Occupied Clean', value: 3, color: '#10b981' },
            { name: 'Vacant Clean', value: 5, color: '#3b82f6' },
            { name: 'Dirty', value: 1, color: '#f59e0b' },
            { name: 'Out of Order', value: 1, color: '#ef4444' },
          ],
          flow7d: [
            { name: 'Mon', arrivals: 3, departures: 2, events: 1 },
            { name: 'Tue', arrivals: 4, departures: 3, events: 0 },
            { name: 'Wed', arrivals: 2, departures: 1, events: 2 },
          ],
          alerts: [
            { id: 'oa-1', type: 'warning', title: 'Suite 302 HVAC', description: 'Engineering inspection in progress.', time: new Date().toISOString(), department: 'Engineering' },
          ],
        },
      };
    }
    return { status: 200, body: defaultGetBody() };
  }

  if (path.startsWith('/api/executive')) {
    if (path.includes('/approvals')) {
      return {
        status: 200,
        body: {
          summary: { total: 2, critical: 1, pendingAmount: 2280 },
          items: [
            {
              id: 'ea-1', title: 'F&B Weekly Produce & Coffee Restock', source: 'operations',
              department: 'Food & Beverage', requestedBy: 'Chef Solomon',
              createdAt: new Date().toISOString(), amount: 1420, urgency: 'critical',
              status: 'pending', drillPath: '/erp/procurement',
            },
            {
              id: 'ea-2', title: 'HK Organic Amenities Replenishment', source: 'finance',
              department: 'Housekeeping', requestedBy: 'Bethlehem Girma',
              createdAt: new Date().toISOString(), amount: 860, urgency: 'medium',
              status: 'pending', drillPath: '/erp/procurement',
            },
          ],
        },
      };
    }
    return {
      status: 200,
      body: {
        propertyId: 'prop-demo-1',
        days: 30,
        generatedAt: new Date().toISOString(),
        view: null,
        kpis: [
          { id: 'total_revenue', name: 'Total Revenue', category: 'financial', source: 'Finance', value: 120600, previousValue: 105600, unit: 'currency' },
          { id: 'gop_margin', name: 'GOP Margin', category: 'financial', source: 'Finance', value: 65.2, previousValue: 62.1, unit: '%' },
          { id: 'occupancy', name: 'Occupancy Rate', category: 'rooms', source: 'Front Office', value: 78.5, previousValue: 73.2, unit: '%' },
          { id: 'adr', name: 'Average Daily Rate', category: 'rooms', source: 'Front Office', value: 164, previousValue: 156, unit: 'currency' },
          { id: 'guest_sat', name: 'Guest Satisfaction', category: 'guests', source: 'Concierge', value: 4.8, previousValue: 4.6, unit: '/5' },
          { id: 'fb_revenue', name: 'F&B Revenue', category: 'fb', source: 'F&B', value: 36400, previousValue: 31800, unit: 'currency' },
          { id: 'attendance', name: 'Staff Attendance', category: 'workforce', source: 'HR', value: 95.8, previousValue: 94.1, unit: '%' },
          { id: 'open_wos', name: 'Open Work Orders', category: 'engineering', source: 'Engineering', value: 2, previousValue: 4, unit: 'count' },
          { id: 'proc_spend', name: 'Monthly Procurement', category: 'procurement', source: 'Procurement', value: 12450, previousValue: 13200, unit: 'currency' },
          { id: 'cctv_online', name: 'CCTV Uptime', category: 'security', source: 'Security', value: 100, previousValue: 98, unit: '%' },
          { id: 'banquet_rev', name: 'Events & Spa Revenue', category: 'leisure', source: 'Banquet & Spa', value: 14200, previousValue: 11800, unit: 'currency' },
        ],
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
