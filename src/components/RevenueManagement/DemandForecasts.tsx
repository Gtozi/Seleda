/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Demand Forecasts — DB-integrated.
 *
 * Fetches from /api/rms-portal/forecasts (Supabase-direct, same pattern
 * as /api/hk-portal/*). Period and room-type filters are passed as query
 * params; the backend scopes the response.
 *
 * UI uses the shared Front Office primitives (PageHeader, SectionCard,
 * Badge, StatCard) so the module matches the Housekeeping / F&B portals.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  TrendingUp,
  Calendar,
  Activity,
  Target,
  DollarSign,
  Bed,
  AlertTriangle,
  CheckCircle2,
  Download,
  Loader2,
  ServerCrash,
  type LucideIcon,
} from 'lucide-react';
import StatCard from '../FrontOffice/StatCard';
import { PageHeader, SectionCard, Badge } from '../FrontOffice/ui';
import { useERP } from '../../context/ERPContext';
import { button, type StatusTone } from '../FrontOffice/brandTheme';
import { rmsGet } from '../../services/rmsService';
import SubTabBar from './SubTabBar';

// ── Types ────────────────────────────────────────────────────────────────
interface ForecastRow {
  id: string;
  forecast_date: string;
  room_type: string;
  occupancy: number;
  adr: number;
  revpar: number;
  demand: 'high' | 'medium' | 'low';
  confidence: number;
}

interface DemandFactor {
  id: string;
  factor: string;
  impact: 'positive' | 'neutral' | 'negative';
  confidence: number;
  description: string | null;
}

interface AccuracySnapshot {
  id: string;
  period: '7d' | '30d' | '90d';
  accuracy: number;
  variance_pct: number;
  snapshot_date: string;
}

// ── API normalization helpers (malformed/null-safe) ──
const ARR_KEYS = ['data', 'items', 'records', 'rows', 'results', 'list', 'payload', 'forecasts', 'forecast', 'factors', 'accuracy', 'demandFactors', 'channels', 'rates', 'competitors', 'segments', 'restrictions', 'recommendations', 'scenarios', 'pickup', 'pace'];
const asArray = (v: any): any[] => {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') for (const k of ARR_KEYS) if (Array.isArray(v[k])) return v[k];
  return [];
};
const asObject = (v: any): Record<string, any> => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const toText = (v: any): string => (v == null ? '' : typeof v === 'object' ? '' : String(v));
const nullableText = (v: any): string | null => { const t = toText(v).trim(); return t === '' ? null : t; };
const num = (v: any): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const enumVal = (v: any, allowed: readonly string[], dflt: string): string => { const t = toText(v); return (allowed as readonly string[]).includes(t) ? t : dflt; };
const fmtDate = (v: any): string => { if (v == null || v === '') return '—'; const d = new Date(v); if (Number.isNaN(d.getTime())) return toText(v) || '—'; return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }); };

const DEMAND_LEVELS = ['high', 'medium', 'low'] as const;
const IMPACTS = ['positive', 'neutral', 'negative'] as const;
const ACCURACY_PERIODS = ['7d', '30d', '90d'] as const;

const normalizeForecast = (f: any, i: number): ForecastRow => {
  const o = asObject(f);
  return {
    ...o,
    id: toText(o.id) || `forecast-${i}`,
    forecast_date: toText(o.forecast_date ?? o.date ?? o.forecastDate),
    room_type: toText(o.room_type ?? o.roomType),
    occupancy: num(o.occupancy),
    adr: num(o.adr),
    revpar: num(o.revpar),
    demand: enumVal(o.demand, DEMAND_LEVELS, 'medium') as ForecastRow['demand'],
    confidence: num(o.confidence),
  } as ForecastRow;
};
const normalizeFactor = (f: any, i: number): DemandFactor => {
  const o = asObject(f);
  return {
    ...o,
    id: toText(o.id) || `factor-${i}`,
    factor: toText(o.factor ?? o.name ?? o.title),
    impact: enumVal(o.impact, IMPACTS, 'neutral') as DemandFactor['impact'],
    confidence: num(o.confidence),
    description: nullableText(o.description),
  } as DemandFactor;
};
const normalizeAccuracy = (a: any, i: number): AccuracySnapshot => {
  const o = asObject(a);
  return {
    ...o,
    id: toText(o.id) || `accuracy-${i}`,
    period: enumVal(o.period, ACCURACY_PERIODS, '30d') as AccuracySnapshot['period'],
    accuracy: num(o.accuracy),
    variance_pct: num(o.variance_pct ?? o.variance),
    snapshot_date: toText(o.snapshot_date ?? o.date),
  } as AccuracySnapshot;
};

// ── Helpers ─────────────────────────────────────────────────────────────
const DEMAND_TONE: Record<string, StatusTone> = {
  high: 'success',
  medium: 'warning',
  low: 'danger',
};
const IMPACT_TONE: Record<string, StatusTone> = {
  positive: 'success',
  neutral: 'neutral',
  negative: 'danger',
};
const PERIOD_LABEL: Record<string, string> = {
  '7d': 'Last 7 Days',
  '30d': 'Last 30 Days',
  '90d': 'Last 90 Days',
};

// ── Component ───────────────────────────────────────────────────────────
const DemandForecasts = () => {
  const { currentPropertyId } = useERP();
  const [forecasts, setForecasts] = useState<ForecastRow[]>([]);
  const [factors, setFactors] = useState<DemandFactor[]>([]);
  const [accuracy, setAccuracy] = useState<AccuracySnapshot[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [period, setPeriod] = useState<'7' | '30' | '90' | '365'>('30');
  const [roomType, setRoomType] = useState<string>('all');
  const [exporting, setExporting] = useState(false);
  const [activeSubTab, setActiveSubTab] = useState<'forecast' | 'factors' | 'accuracy'>('forecast');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const json = await rmsGet('/api/rms-portal/forecasts', {
        propertyId: currentPropertyId,
        query: { days: period, roomType: roomType === 'all' ? null : roomType },
      });
      setForecasts(asArray(json?.data ?? json?.forecasts ?? json).map(normalizeForecast));
      setFactors(asArray(json?.factors ?? json?.demandFactors ?? json).map(normalizeFactor));
      setAccuracy(asArray(json?.accuracy ?? json).map(normalizeAccuracy));
    } catch (e: any) {
      setError(e.message || 'Failed to load forecasts');
    } finally {
      setLoading(false);
    }
  }, [period, roomType, currentPropertyId]);

  useEffect(() => { load(); }, [load]);

  const metrics = useMemo(() => {
    if (forecasts.length === 0) {
      return { avgOccupancy: 0, avgADR: 0, avgRevPAR: 0, avgConfidence: 0, highDemandDays: 0 };
    }
    const avg = (key: keyof ForecastRow) =>
      Math.round(forecasts.reduce((sum, f) => sum + num(f[key]), 0) / forecasts.length);
    return {
      avgOccupancy: avg('occupancy'),
      avgADR: avg('adr'),
      avgRevPAR: avg('revpar'),
      avgConfidence: avg('confidence'),
      highDemandDays: forecasts.filter(f => f.demand === 'high').length,
    };
  }, [forecasts]);

  const roomTypes = useMemo(() => {
    const set = new Set<string>(['all']);
    forecasts.forEach(f => set.add(f.room_type));
    return Array.from(set);
  }, [forecasts]);

  const handleExport = async () => {
    setExporting(true);
    try {
      const headers = ['Date', 'Room Type', 'Occupancy %', 'ADR', 'RevPAR', 'Demand', 'Confidence %'];
      const rows = forecasts.map(f => [
        f.forecast_date,
        f.room_type,
        f.occupancy,
        f.adr,
        f.revpar,
        f.demand,
        f.confidence,
      ]);
      const csv = [headers, ...rows].map(r => r.join(',')).join('\n');
      const blob = new Blob([csv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `demand-forecasts-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  // ── Render ───────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="p-6">
        <div className="flex items-center justify-center py-20 text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin mr-2" />
          Loading forecasts…
        </div>
      </div>
    );
  }

  if (error && forecasts.length === 0) {
    return (
      <div className="p-6">
        <div className="flex flex-col items-center justify-center py-20 text-rose-600 dark:text-rose-400">
          <ServerCrash className="w-10 h-10 mb-3" />
          <p className="font-medium">{error}</p>
          <button onClick={load} className="mt-4 text-sm text-blue-600 hover:underline">
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      <PageHeader
        title="Demand Forecasts"
        subtitle="AI-powered demand predictions and revenue forecasting"
        actions={
          <>
            <select
              value={roomType}
              onChange={(e) => setRoomType(e.target.value)}
              className="px-3 py-2 bg-white dark:bg-slate-700 border border-slate-300 dark:border-slate-600 rounded-lg text-sm text-slate-900 dark:text-white"
            >
              {roomTypes.map(t => (
                <option key={t} value={t}>{t === 'all' ? 'All Room Types' : t}</option>
              ))}
            </select>
            <select
              value={period}
              onChange={(e) => setPeriod(e.target.value as any)}
              className="px-3 py-2 bg-white dark:bg-slate-700 border border-slate-300 dark:border-slate-600 rounded-lg text-sm text-slate-900 dark:text-white"
            >
              <option value="7">Next 7 days</option>
              <option value="30">Next 30 days</option>
              <option value="90">Next 90 days</option>
              <option value="365">Next 365 days</option>
            </select>
            <button onClick={handleExport} disabled={exporting} className={button.secondary}>
              <Download className="w-4 h-4" />
              {exporting ? 'Exporting…' : 'Export'}
            </button>
          </>
        }
      />

      {error && (
        <div className="text-sm text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-800 rounded-lg px-4 py-2">
          {error}
        </div>
      )}

      {/* Forecast Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
        <StatCard title="Avg Occupancy"   value={`${metrics.avgOccupancy}%`}   icon={Bed}        tone="info" />
        <StatCard title="Avg ADR"         value={`$${metrics.avgADR}`}         icon={DollarSign} tone="success" />
        <StatCard title="Avg RevPAR"      value={`$${metrics.avgRevPAR}`}      icon={Target}     tone="accent" />
        <StatCard title="Confidence"      value={`${metrics.avgConfidence}%`} icon={Activity}   tone="warning" />
        <StatCard title="High Demand Days" value={metrics.highDemandDays}      icon={TrendingUp} tone="danger" />
      </div>

      <SubTabBar
        tabs={[
          { id: 'forecast', label: 'Demand Forecast', icon: TrendingUp, count: forecasts.length },
          { id: 'factors', label: 'Demand Factors', icon: Activity, count: factors.length },
          { id: 'accuracy', label: 'Forecast Accuracy', icon: CheckCircle2, count: accuracy.length },
        ]}
        activeTab={activeSubTab}
        onChange={setActiveSubTab}
      />

      {/* Forecast Chart / Table */}
      {activeSubTab === 'forecast' && (
      <SectionCard title="Demand Forecast" icon={TrendingUp} pad="md">
        <div className="space-y-3">
          {forecasts.map((f) => (
            <ForecastRowItem key={f.id} forecast={f} />
          ))}
          {forecasts.length === 0 && (
            <p className="text-sm text-slate-500 text-center py-4">No forecast data for the selected filters</p>
          )}
        </div>
      </SectionCard>
      )}

      {/* Demand Factors */}
      {activeSubTab === 'factors' && (
      <SectionCard title="Demand Factors" icon={Activity} pad="md">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {factors.map((factor) => (
            <DemandFactorCard key={factor.id} factor={factor} />
          ))}
          {factors.length === 0 && (
            <p className="text-sm text-slate-500 col-span-full text-center py-4">No demand factors recorded</p>
          )}
        </div>
      </SectionCard>
      )}

      {/* Forecast Accuracy */}
      {activeSubTab === 'accuracy' && (
      <SectionCard title="Forecast Accuracy" icon={CheckCircle2} pad="md">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {accuracy.map((a) => (
            <AccuracyCard key={a.id} snapshot={a} />
          ))}
          {accuracy.length === 0 && (
            <p className="text-sm text-slate-500 col-span-full text-center py-4">No accuracy snapshots available</p>
          )}
        </div>
      </SectionCard>
      )}
    </div>
  );
};

// ── ForecastRowItem ─────────────────────────────────────────────────────
const ForecastRowItem = ({ forecast: f }: { forecast: ForecastRow }) => (
  <div className="flex items-center justify-between p-4 bg-slate-50 dark:bg-slate-700/50 rounded-lg border border-slate-200 dark:border-slate-600">
    <div className="flex items-center gap-4">
      <Calendar className="w-5 h-5 text-slate-600 dark:text-slate-400" />
      <div>
        <p className="font-medium text-slate-900 dark:text-white">
          {fmtDate(f.forecast_date)}
        </p>
        <Badge tone={DEMAND_TONE[f.demand] || 'neutral'}>{f.demand} demand</Badge>
      </div>
    </div>
    <div className="flex items-center gap-6">
      <Metric label="Occupancy" value={`${f.occupancy}%`} />
      <Metric label="ADR" value={`$${f.adr}`} />
      <Metric label="RevPAR" value={`$${f.revpar}`} />
      <Metric label="Confidence" value={`${f.confidence}%`} accent />
    </div>
  </div>
);

const Metric = ({ label, value, accent }: { label: string; value: string; accent?: boolean }) => (
  <div className="text-center">
    <p className="text-xs text-slate-600 dark:text-slate-400">{label}</p>
    <p className={`font-semibold ${accent ? 'text-blue-600 dark:text-blue-400' : 'text-slate-900 dark:text-white'}`}>
      {value}
    </p>
  </div>
);

// ── DemandFactorCard ────────────────────────────────────────────────────
const DemandFactorCard = ({ factor: f }: { factor: DemandFactor }) => (
  <div className="p-4 bg-slate-50 dark:bg-slate-700/50 rounded-lg border border-slate-200 dark:border-slate-600">
    <div className="flex items-center justify-between mb-2">
      <h4 className="font-medium text-slate-900 dark:text-white">{f.factor}</h4>
      <Badge tone={IMPACT_TONE[f.impact] || 'neutral'}>{f.impact}</Badge>
    </div>
    <p className="text-sm text-slate-600 dark:text-slate-400 mb-2">{f.description || '—'}</p>
    <div className="flex items-center justify-between text-xs">
      <span className="text-slate-600 dark:text-slate-400">Confidence</span>
      <span className="font-medium text-slate-900 dark:text-white">{f.confidence}%</span>
    </div>
  </div>
);

// ── AccuracyCard ────────────────────────────────────────────────────────
const ACCURACY_ICON: Record<string, LucideIcon> = {
  '7d': CheckCircle2,
  '30d': Activity,
  '90d': AlertTriangle,
};

const AccuracyCard = ({ snapshot: a }: { snapshot: AccuracySnapshot }) => {
  const Icon = ACCURACY_ICON[a.period] || Activity;
  return (
    <div className="p-4 bg-slate-50 dark:bg-slate-700/50 rounded-lg border border-slate-200 dark:border-slate-600">
      <div className="flex items-center justify-between mb-2">
        <h4 className="font-medium text-slate-900 dark:text-white">{PERIOD_LABEL[a.period] || a.period}</h4>
        <Icon className={`w-5 h-5 ${a.period === '7d' ? 'text-green-500' : a.period === '30d' ? 'text-blue-500' : 'text-amber-500'}`} />
      </div>
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm text-slate-600 dark:text-slate-400">Accuracy</span>
        <span className="text-lg font-bold text-slate-900 dark:text-white">{a.accuracy}%</span>
      </div>
      <div className="h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
        <div className="h-full bg-blue-600 rounded-full transition-all" style={{ width: `${a.accuracy}%` }} />
      </div>
      <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">Variance: ±{a.variance_pct}%</p>
    </div>
  );
};

export default DemandForecasts;
