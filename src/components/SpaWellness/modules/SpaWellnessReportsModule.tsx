/**
 * Spa & Wellness Reports Module
 * Five report categories: Operational (5), Financial (5), Inventory (4),
 * Performance (4), Executive (5) — 23 reports total.
 *
 * DB-integrated: mimics the HK reports pattern (HKReportsModule.tsx).
 * All data is served from the `spa_reports` registry table via the
 * /api/spa-wellness/reports routes. Run / Run All actions persist status +
 * last_run back to the DB. View opens a detail modal with metadata.
 * Schedule opens a modal to edit frequency / format / status per report,
 * persisted via PATCH /api/spa-wellness/reports/:id.
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  FileText,
  Download,
  Search,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Eye,
  FileBarChart,
  Loader2,
  RefreshCw,
  Save,
  Play,
  Printer,
} from 'lucide-react';
import { useERP } from '../../../context/ERPContext';
import StatCard from '../../FrontOffice/StatCard';
import { PageHeader, SectionCard, Badge } from '../../FrontOffice/ui';
import { button, layout } from '../../FrontOffice/brandTheme';
import { ModalSystem } from '../../Shared/ModalSystem';
import {
  exportReportToPDF,
  exportReportToExcel,
  exportReportToCSV,
  printReport,
  type ReportDocument,
  type ReportSection,
} from '../../FrontDesk/reportExportUtils';

type ReportCategory = 'operational' | 'financial' | 'inventory' | 'performance' | 'executive';
type ReportStatus = 'Ready' | 'Scheduled' | 'Generating' | 'Failed';
type ReportFormat = 'PDF' | 'Excel' | 'CSV';
type Period = 'Today' | 'WTD' | 'MTD' | 'YTD' | 'Custom';

interface Report {
  id: string;
  category: ReportCategory;
  name: string;
  description: string;
  last_run: string | null;
  status: ReportStatus;
  format: ReportFormat;
  frequency: string;
  updated_at?: string;
  /** Generated output from the last run — summary KPIs + data rows. */
  last_result?: { generated_at?: string; period?: string; summary?: Record<string, any>; rows?: any[] | Record<string, any> } | null;
}

interface ReportStats {
  total: number;
  ready: number;
  scheduled: number;
  failed: number;
  byCategory: Record<string, number>;
}

const STATUS_TONE: Record<ReportStatus, 'success' | 'warning' | 'info' | 'danger'> = {
  Ready: 'success',
  Scheduled: 'info',
  Generating: 'warning',
  Failed: 'danger',
};

const FORMAT_TONE: Record<ReportFormat, 'danger' | 'success' | 'info'> = {
  PDF: 'danger',
  Excel: 'success',
  CSV: 'info',
};

const ALL_STATUSES: ReportStatus[] = ['Ready', 'Scheduled', 'Generating', 'Failed'];
const ALL_FORMATS: ReportFormat[] = ['PDF', 'Excel', 'CSV'];

const API = '/api/spa-wellness/reports';

const DEPT_TAG = 'SPA';
const taggedId = (id: string) => `${DEPT_TAG}-${id}`;

const CATEGORY_LABELS: Record<ReportCategory, string> = {
  operational: 'Operational Reports',
  financial: 'Financial Reports',
  inventory: 'Inventory Reports',
  performance: 'Performance Reports',
  executive: 'Executive Reports',
};

const CATEGORY_ORDER: ReportCategory[] = ['operational', 'financial', 'inventory', 'performance', 'executive'];

const PERIODS: Period[] = ['Today', 'WTD', 'MTD', 'YTD', 'Custom'];

function formatLastRun(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString();
}

// ── Concrete date-range resolution ────────────────────────────────────
function toISODate(d: Date): string {
  return d.toISOString().split('T')[0];
}
function startOfWeek(d: Date): Date {
  const day = d.getDay();
  const diff = (day === 0 ? -6 : 1) - day;
  const monday = new Date(d);
  monday.setDate(d.getDate() + diff);
  return monday;
}
function periodDateRange(p: Period, customFrom: string, customTo: string): { from: string; to: string } {
  const now = new Date();
  const today = toISODate(now);
  switch (p) {
    case 'Today':
      return { from: today, to: today };
    case 'WTD':
      return { from: toISODate(startOfWeek(now)), to: today };
    case 'MTD':
      return { from: toISODate(new Date(now.getFullYear(), now.getMonth(), 1)), to: today };
    case 'YTD':
      return { from: toISODate(new Date(now.getFullYear(), 0, 1)), to: today };
    case 'Custom':
    default:
      return { from: customFrom, to: customTo };
  }
}
function defaultCustomRange(): { from: string; to: string } {
  const now = new Date();
  return { from: toISODate(new Date(now.getFullYear(), now.getMonth(), 1)), to: toISODate(now) };
}
function periodLabel(p: Period, from: string, to: string): string {
  const range = periodDateRange(p, from, to);
  return p === 'Custom' ? `${range.from} → ${range.to}` : `${p} (${range.from} → ${range.to})`;
}

// ── API response hardening helpers ──────────────────────────────────────────

const asArray = (v: any): any[] => {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') {
    for (const k of ['data', 'items', 'records', 'rows', 'results', 'reports']) {
      if (Array.isArray(v[k])) return v[k];
    }
  }
  return [];
};

const asObject = (v: any): Record<string, any> =>
  v && typeof v === 'object' && !Array.isArray(v) ? v : {};

const toText = (v: any): string => (v == null ? '' : typeof v === 'object' ? '' : String(v));

const num = (v: any, fallback = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

const nullableText = (v: any): string | null => {
  const s = toText(v);
  return s || null;
};

const pickEnum = <T extends string>(v: any, allowed: readonly T[], fallback: T): T => {
  const s = toText(v);
  return (allowed as readonly string[]).includes(s) ? (s as T) : fallback;
};

const REPORT_CATEGORIES = ['operational', 'financial', 'inventory', 'performance', 'executive'] as const;
const REPORT_STATUSES = ['Ready', 'Scheduled', 'Generating', 'Failed'] as const;
const REPORT_FORMATS = ['PDF', 'Excel', 'CSV'] as const;

function normalizeReport(r: any, i: number): Report {
  const o = asObject(r);
  const lr = o.last_result;
  const lrObj = lr && typeof lr === 'object' && !Array.isArray(lr) ? asObject(lr) : null;
  const summary = lrObj?.summary;
  const rows = lrObj?.rows;
  return {
    ...o,
    id: toText(o.id) || `report-${i}`,
    category: pickEnum(o.category, REPORT_CATEGORIES, 'operational'),
    name: toText(o.name),
    description: toText(o.description),
    last_run: nullableText(o.last_run),
    status: pickEnum(o.status, REPORT_STATUSES, 'Ready'),
    format: pickEnum(o.format, REPORT_FORMATS, 'PDF'),
    frequency: toText(o.frequency),
    updated_at: nullableText(o.updated_at) || undefined,
    last_result: lrObj
      ? {
          generated_at: nullableText(lrObj.generated_at) || undefined,
          period: nullableText(lrObj.period) || undefined,
          summary: summary && typeof summary === 'object' ? summary : undefined,
          rows: rows && typeof rows === 'object' ? rows : undefined,
        }
      : null,
  };
}

function normalizeStats(s: any): ReportStats | null {
  const o = asObject(s);
  if (Object.keys(o).length === 0) return null;
  const byCategory: Record<string, number> = {};
  for (const [k, v] of Object.entries(asObject(o.byCategory))) {
    byCategory[k] = num(v, 0);
  }
  return {
    total: num(o.total, 0),
    ready: num(o.ready, 0),
    scheduled: num(o.scheduled, 0),
    failed: num(o.failed, 0),
    byCategory,
  };
}

export default function SpaWellnessReportsModule() {
  const { currentPropertyId, addNotification } = useERP();
  const [search, setSearch] = useState('');
  const [period, setPeriod] = useState<Period>('Today');
  const [customFrom, setCustomFrom] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return d.toISOString().split('T')[0];
  });
  const [customTo, setCustomTo] = useState(() => new Date().toISOString().split('T')[0]);

  const activeRange = useMemo(() => periodDateRange(period, customFrom, customTo), [period, customFrom, customTo]);
  const activeLabel = useMemo(() => periodLabel(period, customFrom, customTo), [period, customFrom, customTo]);

  const [allReports, setAllReports] = useState<Report[]>([]);
  const [stats, setStats] = useState<ReportStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [runningAll, setRunningAll] = useState(false);

  const [viewReport, setViewReport] = useState<Report | null>(null);

  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleDraft, setScheduleDraft] = useState<Record<string, { frequency: string; format: ReportFormat; status: ReportStatus }>>({});
  const [scheduleSaving, setScheduleSaving] = useState(false);

  // ── API helpers ───────────────────────────────────────────────────
  const propQuery = useCallback(
    () => (currentPropertyId ? `?propertyId=${encodeURIComponent(currentPropertyId)}` : ''),
    [currentPropertyId],
  );

  const apiGet = async (path: string) => {
    const r = await fetch(`${API}${path}${propQuery()}`, { credentials: 'include' });
    if (!r.ok) {
      const err = asObject(await r.json().catch(() => ({})));
      throw new Error(toText(err.error) || `Request failed (${r.status})`);
    }
    return r.json();
  };

  const apiPost = async (path: string) => {
    const r = await fetch(`${API}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include' });
    if (!r.ok) {
      const err = asObject(await r.json().catch(() => ({})));
      throw new Error(toText(err.error) || `Request failed (${r.status})`);
    }
    return r.json();
  };

  const apiPatch = async (path: string, body: any) => {
    const r = await fetch(`${API}${path}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify(body) });
    if (!r.ok) {
      const err = asObject(await r.json().catch(() => ({})));
      throw new Error(toText(err.error) || `Request failed (${r.status})`);
    }
    return r.json();
  };

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [reports, s] = await Promise.all([apiGet(''), apiGet('/stats')]);
      setAllReports(asArray(reports).filter((r) => r && typeof r === 'object').map(normalizeReport));
      setStats(normalizeStats(s));
    } catch (e: any) {
      addNotification(e.message || 'Failed to load spa reports', 'warning', 'Spa');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addNotification, propQuery]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  // ── Derived data ──────────────────────────────────────────────────
  const reports = useMemo(
    () =>
      allReports
        .slice()
        .sort((a, b) => a.id.localeCompare(b.id))
        .filter(
          r =>
            r.name.toLowerCase().includes(search.toLowerCase()) ||
            r.description.toLowerCase().includes(search.toLowerCase()),
        ),
    [allReports, search],
  );

  const reportsByCategory = useMemo(() => {
    const map: Record<ReportCategory, Report[]> = { operational: [], financial: [], inventory: [], performance: [], executive: [] };
    for (const r of reports) {
      if (map[r.category]) map[r.category].push(r);
    }
    return map;
  }, [reports]);

  const totalReports = stats?.total ?? allReports.length;
  const ready = stats?.ready ?? allReports.filter(r => r.status === 'Ready').length;
  const scheduled = stats?.scheduled ?? allReports.filter(r => r.status === 'Scheduled').length;
  const failed = stats?.failed ?? allReports.filter(r => r.status === 'Failed').length;

  // ── Actions ───────────────────────────────────────────────────────
  const runReport = async (r: Report) => {
    setRunningId(r.id);
    setAllReports(prev => prev.map(x => (x.id === r.id ? { ...x, status: 'Generating' } : x)));
    try {
      const updated = normalizeReport({ id: r.id, ...asObject(await apiPost(`/${encodeURIComponent(r.id)}/run`)) }, 0);
      setAllReports(prev => prev.map(x => (x.id === r.id ? { ...x, ...updated } : x)));
      setViewReport(prev => (prev?.id === r.id ? { ...prev, ...updated } : prev));
      setStats(prev =>
        prev
          ? {
              ...prev,
              ready: prev.ready + (r.status !== 'Ready' ? 1 : 0),
              scheduled: Math.max(0, prev.scheduled - (r.status === 'Scheduled' ? 1 : 0)),
              failed: Math.max(0, prev.failed - (r.status === 'Failed' ? 1 : 0)),
            }
          : prev,
      );
      addNotification(`${r.name} refreshed`, 'success', 'Spa');
    } catch (e: any) {
      setAllReports(prev => prev.map(x => (x.id === r.id ? { ...x, status: r.status } : x)));
      addNotification(e.message || `Failed to run ${r.name}`, 'warning', 'Spa');
    } finally {
      setRunningId(null);
    }
  };

  const runAll = async () => {
    setRunningAll(true);
    try {
      const result = asObject(await apiPost('/run-all'));
      await fetchAll();
      addNotification(`${num(result.refreshed, 0)} report(s) queued for refresh`, 'info', 'Spa');
    } catch (e: any) {
      addNotification(e.message || 'Failed to run all reports', 'warning', 'Spa');
    } finally {
      setRunningAll(false);
    }
  };

  // Fetch a single report (includes last_result output payload); auto-run if empty.
  const openReport = async (r: Report) => {
    setViewReport(r);
    try {
      const full = normalizeReport({ id: r.id, ...asObject(await apiGet(`/${encodeURIComponent(r.id)}`)) }, 0);
      const merged = { ...r, ...full };
      setViewReport(prev => (prev?.id === r.id ? merged : prev));
      if (!merged.last_result) {
        await runReport(merged);
      }
    } catch {
      // Keep the list-level row if the detail fetch fails.
    }
  };

  // ── Download: generate a real file (PDF / Excel / CSV) ────────────
  const buildReportDoc = (r: Report): ReportDocument => {
    const sections: ReportSection[] = [];
    const result = r.last_result;
    if (result?.summary && Object.keys(result.summary).length) {
      sections.push({
        title: `Summary — ${result.period || activeLabel}`,
        columns: ['Metric', 'Value'],
        rows: Object.entries(result.summary).map(([k, v]) => ({
          Metric: k.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase()),
          Value: typeof v === 'object' ? JSON.stringify(v) : String(v),
        })),
      });
    }
    if (result?.rows) {
      const rowList = Array.isArray(result.rows) ? result.rows : Object.entries(result.rows).map(([k, v]) => ({ group: k, items: v }));
      if (rowList.length) {
        const cols = Array.from(new Set(rowList.slice(0, 50).flatMap(row => Object.keys(row || {})))).slice(0, 8);
        sections.push({
          title: `${r.name} (${rowList.length} rows)`,
          columns: cols,
          rows: rowList.slice(0, 200).map(row =>
            Object.fromEntries(cols.map(c => {
              const v = (row as any)[c];
              return [c, v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)];
            }))
          ),
        });
      }
    }
    if (sections.length === 0) {
      sections.push({
        title: `${r.name} — ${activeLabel}`,
        columns: ['Notice'],
        rows: [{ Notice: 'No report data available for this period.' }],
      });
    }
    return {
      title: `${DEPT_TAG} ${r.name}`,
      generatedAt: result?.generated_at || new Date().toISOString(),
      sections,
    };
  };

  const downloadReport = async (r: Report) => {
    setDownloadingId(r.id);
    try {
      // Pull the freshest row so the export embeds the latest result payload.
      let full = r;
      try { full = { ...r, ...normalizeReport({ id: r.id, ...asObject(await apiGet(`/${encodeURIComponent(r.id)}`)) }, 0) }; } catch {}
      const doc = buildReportDoc(full);
      const filename = `${DEPT_TAG}-${r.id}.${r.format === 'Excel' ? 'xlsx' : r.format.toLowerCase()}`;
      if (r.format === 'PDF') {
        exportReportToPDF(doc, filename);
      } else if (r.format === 'Excel') {
        exportReportToExcel(doc, filename);
      } else {
        exportReportToCSV(doc, filename);
      }
      addNotification(`${taggedId(r.id)} · ${r.name} downloaded as ${r.format}`, 'success', 'Spa');
      runReport(r);
    } catch (e: any) {
      addNotification(e.message || `Failed to download ${r.name}`, 'warning', 'Spa');
    } finally {
      setDownloadingId(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  };

  const printReportNow = async (r: Report) => {
    setDownloadingId(r.id);
    try {
      let full = r;
      try { full = { ...r, ...normalizeReport({ id: r.id, ...asObject(await apiGet(`/${encodeURIComponent(r.id)}`)) }, 0) }; } catch {}
      printReport(buildReportDoc(full));
    } catch (e: any) {
      addNotification(e.message || `Failed to print ${r.name}`, 'warning', 'Spa');
    } finally {
      setDownloadingId(null);
    }
  };

  // ── Schedule modal ────────────────────────────────────────────────
  const openSchedule = () => {
    const draft: Record<string, { frequency: string; format: ReportFormat; status: ReportStatus }> = {};
    for (const r of allReports) {
      draft[r.id] = { frequency: r.frequency, format: r.format, status: r.status };
    }
    setScheduleDraft(draft);
    setScheduleOpen(true);
  };

  const scheduleDirty = useMemo(() => {
    return allReports.some(r => {
      const d = scheduleDraft[r.id];
      return d && (d.frequency !== r.frequency || d.format !== r.format || d.status !== r.status);
    });
  }, [allReports, scheduleDraft]);

  const saveSchedule = async () => {
    const changed = allReports.filter(r => {
      const d = scheduleDraft[r.id];
      return d && (d.frequency !== r.frequency || d.format !== r.format || d.status !== r.status);
    });
    if (changed.length === 0) {
      setScheduleOpen(false);
      return;
    }
    setScheduleSaving(true);
    let ok = 0;
    let fail = 0;
    await Promise.all(
      changed.map(async r => {
        const d = scheduleDraft[r.id];
        try {
          await apiPatch(`/${encodeURIComponent(r.id)}`, { frequency: d.frequency, format: d.format, status: d.status });
          ok++;
        } catch {
          fail++;
        }
      }),
    );
    setScheduleSaving(false);
    await fetchAll();
    setScheduleOpen(false);
    if (fail === 0) addNotification(`${ok} report(s) updated`, 'success', 'Spa');
    else addNotification(`${ok} updated, ${fail} failed`, 'warning', 'Spa');
  };

  return (
    <div className={`${layout.sectionStack} animate-fade-in`}>
      <PageHeader
        title="Reports"
        subtitle="Operational, financial, inventory, performance & executive reports."
        icon={FileText}
        actions={
          <>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-xl overflow-hidden border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800">
                {PERIODS.map(p => (
                  <button
                    key={p}
                    onClick={() => {
                      if (p === 'Custom') {
                        const range = defaultCustomRange();
                        setCustomFrom(range.from);
                        setCustomTo(range.to);
                      }
                      setPeriod(p);
                    }}
                    className={`px-3 py-1.5 text-sm font-medium transition-colors ${
                      period === p
                        ? 'bg-[var(--color-accent-spa)] text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
              {period === 'Custom' && (
                <div className="flex items-center gap-1.5 text-sm">
                  <input
                    type="date"
                    value={customFrom}
                    onChange={e => setCustomFrom(e.target.value)}
                    className="px-2 py-1.5 text-sm border border-gray-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-gray-900 dark:text-white"
                  />
                  <span className="text-slate-400">→</span>
                  <input
                    type="date"
                    value={customTo}
                    onChange={e => setCustomTo(e.target.value)}
                    className="px-2 py-1.5 text-sm border border-gray-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-gray-900 dark:text-white"
                  />
                </div>
              )}
            </div>
            <button className={button.secondary} onClick={openSchedule}>
              <Clock size={14} /> Schedule
            </button>
            <button
              onClick={runAll}
              disabled={runningAll || loading}
              className={[button.primary, 'flex items-center gap-2'].join(' ')}
            >
              {runningAll ? <Loader2 size={14} className="animate-spin" /> : <FileBarChart size={14} />}
              Run All
            </button>
          </>
        }
      />

      <div className={layout.kpiGrid}>
        <StatCard title="Total Reports" value={totalReports} icon={FileText} tone="accent" caption={activeLabel} />
        <StatCard title="Ready" value={ready} icon={CheckCircle2} tone="success" />
        <StatCard title="Scheduled" value={scheduled} icon={Clock} tone="info" />
        <StatCard title="Failed" value={failed} icon={AlertTriangle} tone="danger" />
      </div>

      {/* ── Unified toolbar: refresh + search ──── */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={fetchAll}
            disabled={loading}
            className={[button.ghost, 'flex items-center gap-2'].join(' ')}
            title="Refresh"
          >
            {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
          </button>
          <div className="relative w-full sm:w-56">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search reports..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-gray-900 dark:text-white"
            />
          </div>
        </div>
      </div>

      {/* ── Reports grouped by category ──── */}
      {loading && reports.length === 0 ? (
        <SectionCard title="Loading…" icon={FileBarChart} tone="accent">
          <div className="px-6 py-10 text-center text-slate-500">
            <Loader2 size={18} className="animate-spin inline-block mr-2" />
            Loading reports…
          </div>
        </SectionCard>
      ) : reports.length === 0 ? (
        <SectionCard title="No Reports" icon={FileBarChart} tone="accent">
          <div className="px-6 py-10 text-center text-slate-500">No reports found.</div>
        </SectionCard>
      ) : (
        CATEGORY_ORDER.map(cat => {
          const groupReports = reportsByCategory[cat];
          if (groupReports.length === 0) return null;
          return (
            <SectionCard
              key={cat}
              title={`${CATEGORY_LABELS[cat]} · ${activeLabel}`}
              icon={FileBarChart}
              tone="accent"
            >
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 dark:bg-slate-900/40 text-left text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-6 py-3 font-medium">Report ID</th>
                      <th className="px-6 py-3 font-medium">Report</th>
                      <th className="px-6 py-3 font-medium">Description</th>
                      <th className="px-6 py-3 font-medium">Last Run</th>
                      <th className="px-6 py-3 font-medium">Format</th>
                      <th className="px-6 py-3 font-medium">Frequency</th>
                      <th className="px-6 py-3 font-medium">Status</th>
                      <th className="px-6 py-3 font-medium">Period</th>
                      <th className="px-6 py-3 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 dark:divide-slate-700">
                    {groupReports.map(r => {
                      const isRunning = runningId === r.id;
                      return (
                        <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/40">
                          <td className="px-6 py-3 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5">
                              <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded-md bg-[var(--color-accent-spa)]/10 text-[var(--color-accent-spa)] border border-[var(--color-accent-spa)]/30">
                                {DEPT_TAG}
                              </span>
                              <span className="text-sm font-mono text-slate-600 dark:text-slate-400">{r.id}</span>
                            </span>
                          </td>
                          <td className="px-6 py-3 font-medium text-gray-900 dark:text-white">{r.name}</td>
                          <td className="px-6 py-3 text-slate-600 dark:text-slate-400">{r.description}</td>
                          <td className="px-6 py-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">{formatLastRun(r.last_run)}</td>
                          <td className="px-6 py-3"><Badge tone={FORMAT_TONE[r.format]}>{r.format}</Badge></td>
                          <td className="px-6 py-3 text-slate-600 dark:text-slate-400">{r.frequency}</td>
                          <td className="px-6 py-3"><Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge></td>
                          <td className="px-6 py-3 whitespace-nowrap">
                            {period === 'Custom' ? (
                              <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                                {activeRange.from} → {activeRange.to}
                              </span>
                            ) : (
                              <div className="flex flex-col gap-0.5">
                                <Badge tone={period === 'Today' ? 'info' : period === 'WTD' ? 'warning' : period === 'MTD' ? 'success' : 'accent'}>
                                  {period}
                                </Badge>
                                <span className="text-[10px] text-slate-400 font-mono">{activeRange.from} → {activeRange.to}</span>
                              </div>
                            )}
                          </td>
                          <td className="px-6 py-3 text-right">
                            <div className="inline-flex gap-2">
                              <button
                                onClick={() => runReport(r)}
                                disabled={isRunning || downloadingId === r.id}
                                className={button.ghost}
                                title="Run report"
                              >
                                {isRunning ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
                                {isRunning ? 'Running' : 'Run'}
                              </button>
                              <button
                                onClick={() => openReport(r)}
                                className={button.ghost}
                              >
                                <Eye size={14} /> View
                              </button>
                              <button
                                onClick={() => downloadReport(r)}
                                disabled={isRunning || downloadingId === r.id}
                                className={button.ghost}
                                title={`Download as ${r.format}`}
                              >
                                {downloadingId === r.id ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                                {downloadingId === r.id ? 'Downloading' : 'Download'}
                              </button>
                              <button
                                onClick={() => printReportNow(r)}
                                disabled={isRunning || downloadingId === r.id}
                                className={button.ghost}
                                title="Print report"
                              >
                                <Printer size={14} /> Print
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          );
        })
      )}

      <div className="bg-gradient-to-r from-emerald-50 to-teal-50 dark:from-emerald-900/20 dark:to-teal-900/20 rounded-xl p-6 border border-emerald-200 dark:border-emerald-800">
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2 flex items-center gap-2">
          <AlertTriangle size={18} className="text-emerald-600 dark:text-emerald-400" />
          Report Delivery
        </h3>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Reports are generated automatically and can be delivered to Spa &amp; Wellness leadership, Operations, and Executive BI inboxes. Manual re-runs are available for users with report access.
        </p>
      </div>

      {/* ── View Modal ─────────────────────────────────────────────── */}
      <ModalSystem
        isOpen={!!viewReport}
        onClose={() => setViewReport(null)}
        title={viewReport?.name || 'Report'}
        subtitle={viewReport ? `${taggedId(viewReport.id)} · ${CATEGORY_LABELS[viewReport.category]}` : ''}
        variant="info"
        size="lg"
        showFooter={true}
        cancelLabel="Close"
        footer={
          <div className="flex items-center justify-between gap-3">
            <div className="text-xs text-slate-500">
              {viewReport && `Last run: ${formatDateTime(viewReport.last_run)}`}
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => viewReport && runReport(viewReport)}
                disabled={!!runningId}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 rounded-xl font-bold text-xs uppercase tracking-widest hover:bg-slate-200 dark:hover:bg-slate-700 transition disabled:opacity-50 flex items-center gap-2"
              >
                {runningId ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                Run Now
              </button>
              <button
                onClick={() => viewReport && printReportNow(viewReport)}
                disabled={!!downloadingId}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 rounded-xl font-bold text-xs uppercase tracking-widest hover:bg-slate-200 dark:hover:bg-slate-700 transition disabled:opacity-50 flex items-center gap-2"
              >
                <Printer size={14} />
                Print
              </button>
              <button
                onClick={() => viewReport && downloadReport(viewReport)}
                disabled={!!downloadingId}
                className="px-4 py-2 bg-[var(--color-accent-spa)] hover:opacity-90 text-white rounded-xl font-bold text-xs uppercase tracking-widest transition disabled:opacity-50 flex items-center gap-2"
              >
                {downloadingId ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                Download {viewReport?.format}
              </button>
              <button
                onClick={() => setViewReport(null)}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 rounded-xl font-bold text-xs uppercase tracking-widest hover:bg-slate-200 dark:hover:bg-slate-700 transition"
              >
                Close
              </button>
            </div>
          </div>
        }
      >
        {viewReport && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="bg-slate-50 dark:bg-slate-800/60 rounded-lg p-3">
                <div className="text-xs text-slate-500 mb-1">Status</div>
                <Badge tone={STATUS_TONE[viewReport.status]}>{viewReport.status}</Badge>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800/60 rounded-lg p-3">
                <div className="text-xs text-slate-500 mb-1">Format</div>
                <Badge tone={FORMAT_TONE[viewReport.format]}>{viewReport.format}</Badge>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800/60 rounded-lg p-3">
                <div className="text-xs text-slate-500 mb-1">Frequency</div>
                <div className="text-sm font-medium text-slate-700 dark:text-slate-200">{viewReport.frequency}</div>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800/60 rounded-lg p-3">
                <div className="text-xs text-slate-500 mb-1">Category</div>
                <div className="text-sm font-medium text-slate-700 dark:text-slate-200">{CATEGORY_LABELS[viewReport.category]}</div>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800/60 rounded-lg p-3">
                <div className="text-xs text-slate-500 mb-1">Period</div>
                <div className="text-sm font-medium text-slate-700 dark:text-slate-200">{activeLabel}</div>
              </div>
            </div>

            <div>
              <div className="text-xs text-slate-500 mb-1">Description</div>
              <p className="text-sm text-slate-700 dark:text-slate-300">{viewReport.description}</p>
            </div>

            {viewReport.updated_at && (
              <div className="text-xs text-slate-400">
                Last updated: {formatDateTime(viewReport.updated_at)}
              </div>
            )}

            {/* Latest generated output */}
            {(viewReport.last_result?.summary || viewReport.last_result?.rows) ? (
              <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-4">
                <h4 className="text-sm font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-2">
                  <Eye size={16} /> Report Content {viewReport.last_result.generated_at ? `· ${formatDateTime(viewReport.last_result.generated_at)}` : ''}
                </h4>
                {viewReport.last_result.summary && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {Object.entries(viewReport.last_result.summary).map(([k, v]) => (
                      <div key={k} className="bg-slate-50 dark:bg-slate-800/60 rounded-lg p-3">
                        <div className="text-xs text-slate-500 mb-1 capitalize">{k.replace(/([A-Z])/g, ' $1')}</div>
                        <div className="text-sm font-semibold text-slate-800 dark:text-slate-100 break-words">
                          {typeof v === 'object' ? JSON.stringify(v) : String(v)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {!!viewReport.last_result.rows && (() => {
                  const rowList = Array.isArray(viewReport.last_result!.rows)
                    ? viewReport.last_result!.rows
                    : Object.entries(viewReport.last_result!.rows as Record<string, any>).map(([k, v]) => ({ group: k, items: v }));
                  if (rowList.length === 0) {
                    return <p className="text-xs text-slate-400">No rows for this period.</p>;
                  }
                  const cols = Array.from(new Set(rowList.slice(0, 50).flatMap(row => Object.keys(row || {})))).slice(0, 8);
                  return (
                    <div className="overflow-x-auto max-h-80 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700">
                      <table className="w-full text-xs">
                        <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800 text-left text-slate-500 uppercase">
                          <tr>
                            {cols.map(c => <th key={c} className="px-3 py-2 font-medium whitespace-nowrap">{c}</th>)}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                          {rowList.slice(0, 50).map((row: any, ri: number) => (
                            <tr key={ri}>
                              {cols.map(c => {
                                const v = row?.[c];
                                return (
                                  <td key={c} className="px-3 py-1.5 text-slate-700 dark:text-slate-200 whitespace-nowrap">
                                    {v == null ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v)}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {rowList.length > 50 && (
                        <p className="text-[11px] text-slate-400 px-3 py-2">Showing 50 of {rowList.length} rows — export for full detail.</p>
                      )}
                    </div>
                  );
                })()}
              </div>
            ) : (
              <div className="border-t border-slate-100 dark:border-slate-800 pt-4 text-xs text-slate-400">
                No report data captured yet — click Run Now to generate content.
              </div>
            )}
          </div>
        )}
      </ModalSystem>

      {/* ── Schedule Modal ─────────────────────────────────────────── */}
      <ModalSystem
        isOpen={scheduleOpen}
        onClose={() => setScheduleOpen(false)}
        title="Report Scheduling"
        subtitle="Edit frequency, format, and status for all Spa &amp; Wellness reports"
        variant="form"
        size="xl"
        loading={scheduleSaving}
        footer={
          <div className="flex items-center justify-between gap-3">
            <div className="text-xs text-slate-500">
              {scheduleDirty ? 'Unsaved changes' : 'No changes'}
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setScheduleOpen(false)}
                disabled={scheduleSaving}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 rounded-xl font-bold text-xs uppercase tracking-widest hover:bg-slate-200 dark:hover:bg-slate-700 transition disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                onClick={saveSchedule}
                disabled={scheduleSaving || !scheduleDirty}
                className="px-5 py-2 bg-[var(--color-accent-spa)] hover:opacity-90 text-white rounded-xl font-bold text-xs uppercase tracking-widest transition disabled:opacity-50 flex items-center gap-2"
              >
                {scheduleSaving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                Save Changes
              </button>
            </div>
          </div>
        }
      >
        <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-left text-xs uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2 font-medium">Report</th>
                <th className="px-3 py-2 font-medium">Category</th>
                <th className="px-3 py-2 font-medium">Frequency</th>
                <th className="px-3 py-2 font-medium">Format</th>
                <th className="px-3 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
              {allReports.map(r => {
                const d = scheduleDraft[r.id];
                if (!d) return null;
                const changed = d.frequency !== r.frequency || d.format !== r.format || d.status !== r.status;
                return (
                  <tr key={r.id} className={changed ? 'bg-amber-50/50 dark:bg-amber-900/10' : ''}>
                    <td className="px-3 py-2">
                      <div className="font-medium text-slate-700 dark:text-slate-200">{r.name}</div>
                      <div className="text-xs text-slate-400 font-mono">{taggedId(r.id)}</div>
                    </td>
                    <td className="px-3 py-2 text-slate-500">{CATEGORY_LABELS[r.category]}</td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        value={d.frequency}
                        onChange={e => setScheduleDraft(prev => ({ ...prev, [r.id]: { ...prev[r.id], frequency: e.target.value } }))}
                        className="w-full px-2 py-1 text-xs border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <select
                        value={d.format}
                        onChange={e => setScheduleDraft(prev => ({ ...prev, [r.id]: { ...prev[r.id], format: e.target.value as ReportFormat } }))}
                        className="px-2 py-1 text-xs border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                      >
                        {ALL_FORMATS.map(f => <option key={f} value={f}>{f}</option>)}
                      </select>
                    </td>
                    <td className="px-3 py-2">
                      <select
                        value={d.status}
                        onChange={e => setScheduleDraft(prev => ({ ...prev, [r.id]: { ...prev[r.id], status: e.target.value as ReportStatus } }))}
                        className="px-2 py-1 text-xs border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                      >
                        {ALL_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </ModalSystem>
    </div>
  );
}
