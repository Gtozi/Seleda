/**
 * Forecasting Module
 *
 * Live data from GET /api/executive/forecasting:
 * - Rooms demand/occupancy from demand_forecasts + forecast_accuracy
 * - F&B sales/labor from fb_sales_forecasts + fb_labor_forecast
 * - Housekeeping demand from ops_housekeeping_demand_forecast
 * - Labor cost from ops_labor_cost_forecast
 * - Procurement demand from proc_demand_forecasts
 * - Cash/liquidity from treasury_cash_forecasts + treasury_liquidity_forecasts
 * - Finance BI forecasts from fin_bi_forecasts
 * - Demand events, heat map, RMS accuracy from demand_events + rms_bi_*
 */

import { useEffect, useMemo, useState } from 'react';
import {
  TrendingUp,
  DollarSign,
  Bed,
  Wallet,
  Users,
  ShoppingCart,
  Zap,
  Activity,
  Download,
  RefreshCw,
  AlertTriangle,
  BarChart3,
  Database,
  Calendar,
} from 'lucide-react';
import { useERP } from '../../../../context/ERPContext';
import {
  fetchForecasting,
  FcMetric,
  FcCategory,
} from '../../../../services/executiveService';

const asArray = (v: any): any[] => {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') {
    for (const k of ['data', 'items', 'records', 'rows', 'results', 'metrics', 'accuracyBySource', 'upcomingEvents', 'cashForecast', 'deptLabor', 'procForecast', 'liquidityWeeks']) {
      if (Array.isArray(v[k])) return v[k];
    }
  }
  return [];
};

const asObject = (v: any): any => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

const FC_CATEGORIES: { id: FcCategory | 'all'; label: string; icon: any }[] = [
  { id: 'all', label: 'All Forecasts', icon: BarChart3 },
  { id: 'revenue', label: 'Revenue', icon: DollarSign },
  { id: 'occupancy', label: 'Occupancy', icon: Bed },
  { id: 'cashflow', label: 'Cash Flow', icon: Wallet },
  { id: 'payroll', label: 'Payroll', icon: Users },
  { id: 'purchase', label: 'Purchase', icon: ShoppingCart },
  { id: 'utility', label: 'Utility', icon: Zap },
  { id: 'labor', label: 'Labor', icon: Activity },
  { id: 'demand', label: 'Demand', icon: Calendar },
];

const LIQ_COLORS: Record<string, string> = {
  Surplus: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400',
  Watch: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400',
  Deficit: 'bg-rose-100 text-rose-800 dark:bg-rose-900/30 dark:text-rose-400',
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const Forecasting = () => {
  const { currentPropertyId, formatAmount } = useERP();
  const [data, setData] = useState<{
    metrics: FcMetric[];
    accuracyBySource: { source: string; accuracy: number; variance: number }[];
    upcomingEvents: { name: string; type: string; start: string; end: string; impact: number; roomNights: number; attendees: number }[];
    heatMapByType: Record<string, Record<number, number>>;
    cashForecast: { period: string; inflows: number; outflows: number; net: number; closing: number }[];
    deptLabor: { department: string; projected: number; budget: number; variancePct: number; confidence: number }[];
    procForecast: { department: string; qty: number; items: number }[];
    liquidityWeeks: { week: string; closing: number; status: string }[];
  }>({
    metrics: [], accuracyBySource: [], upcomingEvents: [], heatMapByType: {},
    cashForecast: [], deptLabor: [], procForecast: [], liquidityWeeks: [],
  });
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [days, setDays] = useState(30);
  const [selectedCategory, setSelectedCategory] = useState<FcCategory | 'all'>('all');

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchForecasting(currentPropertyId, days);
      setData({
        metrics: asArray(res?.metrics ?? res),
        accuracyBySource: asArray(res?.accuracyBySource),
        upcomingEvents: asArray(res?.upcomingEvents),
        heatMapByType: asObject(res?.heatMapByType),
        cashForecast: asArray(res?.cashForecast),
        deptLabor: asArray(res?.deptLabor),
        procForecast: asArray(res?.procForecast),
        liquidityWeeks: asArray(res?.liquidityWeeks),
      });
      setGeneratedAt(res.generatedAt);
    } catch (e: any) {
      setError(e?.message || 'Failed to load forecasting');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPropertyId, days]);

  const formatValue = (value: number | null, unit: string): string => {
    if (value === null || value === undefined) return '—';
    const n = typeof value === 'number' && isFinite(value) ? value : 0;
    switch (unit) {
      case 'currency': return formatAmount(n);
      case '%': return `${n.toFixed(1)}%`;
      case 'hrs': return `${n.toLocaleString()} hrs`;
      case 'room-nights': return `${Math.round(n).toLocaleString()} rn`;
      case 'staff-days': return `${Math.round(n).toLocaleString()} sd`;
      case 'count': return Math.round(n).toLocaleString();
      case 'units': return `${n.toLocaleString()} units`;
      default: return `${n.toLocaleString()} ${unit || ''}`.trim();
    }
  };

  const metricsArr = Array.isArray(data?.metrics) ? data.metrics : [];
  const accuracyBySourceArr = Array.isArray(data?.accuracyBySource) ? data.accuracyBySource : [];
  const upcomingEventsArr = Array.isArray(data?.upcomingEvents) ? data.upcomingEvents : [];
  const cashForecastArr = Array.isArray(data?.cashForecast) ? data.cashForecast : [];
  const deptLaborArr = Array.isArray(data?.deptLabor) ? data.deptLabor : [];
  const procForecastArr = Array.isArray(data?.procForecast) ? data.procForecast : [];
  const liquidityWeeksArr = Array.isArray(data?.liquidityWeeks) ? data.liquidityWeeks : [];
  const heatMapByType = asObject(data?.heatMapByType);

  const getAccuracyColor = (accuracy: number | null) => {
    if (accuracy === null || accuracy === undefined) return 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400';
    const a = Number(accuracy) || 0;
    if (a >= 95) return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400';
    if (a >= 90) return 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400';
    if (a >= 85) return 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400';
    return 'bg-rose-100 text-rose-800 dark:bg-rose-900/30 dark:text-rose-400';
  };

  const exportCsv = () => {
    const header = 'Metric,Category,Forecast,Actual,Accuracy %,Confidence %,Unit';
    const rows = metricsArr.map(m =>
      [m.name, m.category, m.forecast, m.actual ?? '', m.accuracy ?? '', m.confidence ?? '', m.unit]
        .map(v => `"${String(v).replace(/"/g, '""')}"`).join(','));
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `forecasting-${days}d.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredMetrics = selectedCategory === 'all'
    ? metricsArr
    : metricsArr.filter(m => m.category === selectedCategory);

  const categoriesWithData = useMemo(
    () => new Set(metricsArr.filter(m => (Number(m.forecast) || 0) !== 0 || m.actual != null).map(m => m.category || '')),
    [metricsArr],
  );

  const accSummary = useMemo(() => {
    const accs = metricsArr.map(m => m.accuracy).filter((a): a is number => a !== null && a !== undefined);
    return {
      excellent: accs.filter(a => a >= 95).length,
      good: accs.filter(a => a >= 90 && a < 95).length,
      fair: accs.filter(a => a >= 85 && a < 90).length,
      poor: accs.filter(a => a < 85).length,
      total: accs.length,
    };
  }, [metricsArr]);

  const heatTypes = Object.keys(heatMapByType);
  const maxIntensity = Math.max(
    ...heatTypes.flatMap(t => Object.values(asObject(heatMapByType[t]))),
    1,
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
            Forecasting
          </h2>
          <p className="text-gray-600 dark:text-gray-400 mt-1">
            Demand, revenue, labor, and cash forecasts across all departments
            {generatedAt && (
              <span className="ml-2 text-xs text-gray-400 dark:text-gray-500">
                · Updated {new Date(generatedAt).toLocaleString()}
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
          >
            <option value={7}>Context: 7 days</option>
            <option value={30}>Context: 30 days</option>
            <option value={90}>Context: 90 days</option>
            <option value={365}>Context: 1 year</option>
          </select>
          <button
            onClick={load}
            disabled={loading}
            className="flex items-center gap-2 px-4 py-2 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            onClick={exportCsv}
            disabled={metricsArr.length === 0}
            className="flex items-center gap-2 px-4 py-2 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>Export</span>
          </button>
        </div>
      </div>

      {/* Loading / Error */}
      {loading && metricsArr.length === 0 && (
        <div className="flex items-center justify-center py-20">
          <RefreshCw className="w-6 h-6 animate-spin text-indigo-500" />
          <span className="ml-3 text-gray-500 dark:text-gray-400">Loading forecasts…</span>
        </div>
      )}

      {error && (
        <div className="bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-800 rounded-lg p-4 flex items-center gap-3">
          <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400" />
          <div>
            <p className="text-sm font-medium text-rose-800 dark:text-rose-300">{error}</p>
            <p className="text-xs text-rose-600 dark:text-rose-400">Check your connection and try refreshing.</p>
          </div>
        </div>
      )}

      {metricsArr.length > 0 && (
        <>
          {/* Forecast Types */}
          <div className="grid grid-cols-3 md:grid-cols-5 lg:grid-cols-9 gap-3">
            {FC_CATEGORIES.map(type => {
              const Icon = type.icon;
              const empty = type.id !== 'all' && !categoriesWithData.has(type.id as FcCategory);
              return (
                <button
                  key={type.id}
                  onClick={() => setSelectedCategory(type.id)}
                  className={`p-3 rounded-lg border transition-all ${
                    selectedCategory === type.id
                      ? 'bg-indigo-50 dark:bg-indigo-900/20 border-indigo-500 dark:border-indigo-400'
                      : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 hover:border-indigo-300 dark:hover:border-indigo-600'
                  } ${empty ? 'opacity-50' : ''}`}
                >
                  <Icon className="w-5 h-5 mx-auto mb-1 text-indigo-600" />
                  <p className="text-xs font-medium text-gray-900 dark:text-white text-center">{type.label}</p>
                </button>
              );
            })}
          </div>

          {/* Forecast Metrics */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredMetrics.map(metric => (
              <div
                key={metric.id}
                className="bg-white dark:bg-gray-800 rounded-lg p-5 border border-gray-200 dark:border-gray-700 hover:shadow-lg transition-shadow"
              >
                <div className="flex items-start justify-between mb-3">
                  <div className="flex-1">
                    <h3 className="font-semibold text-gray-900 dark:text-white">{metric.name}</h3>
                    <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 capitalize">{metric.category}</p>
                  </div>
                  {metric.accuracy !== null && metric.accuracy !== undefined && (
                    <div className={`flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium ${getAccuracyColor(metric.accuracy)}`}>
                      <TrendingUp className="w-4 h-4" />
                      <span>{Number(metric.accuracy) || 0}%</span>
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="flex items-end justify-between">
                    <div>
                      <p className="text-2xl font-bold text-gray-900 dark:text-white">
                        {formatValue(metric.forecast, metric.unit)}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">Forecast</p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-medium text-gray-700 dark:text-gray-300">
                        {formatValue(metric.actual, metric.unit)}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">Actual</p>
                    </div>
                  </div>

                  {metric.accuracy !== null && metric.accuracy !== undefined && (
                    <>
                      <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2">
                        <div
                          className="bg-indigo-500 h-2 rounded-full"
                          style={{ width: `${Math.min(Number(metric.accuracy) || 0, 100)}%` }}
                        />
                      </div>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        Forecast accuracy{metric.confidence !== null && metric.confidence !== undefined ? ` · ${Number(metric.confidence) || 0}% confidence` : ''}
                      </p>
                    </>
                  )}
                  {(metric.accuracy === null || metric.accuracy === undefined) && metric.confidence !== null && metric.confidence !== undefined && (
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      {Number(metric.confidence) || 0}% model confidence
                    </p>
                  )}
                </div>
              </div>
            ))}
            {filteredMetrics.length === 0 && (
              <div className="col-span-full text-center py-12 text-gray-500 dark:text-gray-400">
                <Database className="w-8 h-8 mx-auto mb-2 opacity-50" />
                <p>No forecasts in this category yet.</p>
              </div>
            )}
          </div>

          {/* Accuracy Summary */}
          <div className="bg-white dark:bg-gray-800 rounded-lg p-6 border border-gray-200 dark:border-gray-700">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
              Forecast Accuracy Summary
            </h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {[
                { label: 'Excellent (95%+)', count: accSummary.excellent, color: 'bg-emerald-500' },
                { label: 'Good (90-94%)', count: accSummary.good, color: 'bg-blue-500' },
                { label: 'Fair (85-89%)', count: accSummary.fair, color: 'bg-amber-500' },
                { label: 'Poor (<85%)', count: accSummary.poor, color: 'bg-rose-500' },
              ].map(s => (
                <div key={s.label} className="p-4 bg-gray-50 dark:bg-gray-700 rounded-lg text-center">
                  <div className={`w-3 h-3 rounded-full ${s.color} mx-auto mb-2`} />
                  <p className="text-sm font-medium text-gray-900 dark:text-white">{s.label}</p>
                  <p className="text-2xl font-bold text-gray-900 dark:text-white mt-1">{s.count}</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    of {accSummary.total} tracked forecasts
                  </p>
                </div>
              ))}
            </div>
            {accuracyBySourceArr.length > 0 && (
              <div className="flex flex-wrap gap-2 mt-4">
                {accuracyBySourceArr.map((a, ai) => (
                  <span key={a.source || ai} className={`px-3 py-1 rounded-full text-xs font-medium ${getAccuracyColor(a.accuracy)}`}>
                    {a.source}: {Number(a.accuracy) || 0}%
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Upcoming Demand Events */}
            <div className="bg-white dark:bg-gray-800 rounded-lg p-6 border border-gray-200 dark:border-gray-700">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
                Upcoming Demand Events
              </h3>
              {upcomingEventsArr.length === 0 ? (
                <p className="text-sm text-gray-500 dark:text-gray-400 text-center py-6">
                  No active demand events scheduled.
                </p>
              ) : (
                <div className="space-y-3">
                  {upcomingEventsArr.map((e, ei) => (
                    <div key={e.name || ei} className="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-700 rounded-lg">
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-gray-900 dark:text-white truncate">{e.name}</p>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                          {e.type} · {new Date(e.start).toLocaleDateString()} → {new Date(e.end).toLocaleDateString()}
                          {(Number(e.attendees) || 0) > 0 ? ` · ${(Number(e.attendees) || 0).toLocaleString()} attendees` : ''}
                        </p>
                      </div>
                      <div className="text-right ml-3">
                        <p className="text-sm font-bold text-indigo-600 dark:text-indigo-400">+{Number(e.roomNights) || 0} rn</p>
                        <p className="text-xs text-gray-500 dark:text-gray-400">impact {Number(e.impact) || 0}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Cash Forecast */}
            <div className="bg-white dark:bg-gray-800 rounded-lg p-6 border border-gray-200 dark:border-gray-700">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
                Cash Flow Forecast
              </h3>
              {cashForecastArr.length === 0 && liquidityWeeksArr.length === 0 ? (
                <p className="text-sm text-gray-500 dark:text-gray-400 text-center py-6">
                  No treasury forecasts recorded.
                </p>
              ) : (
                <>
                  <div className="space-y-3">
                    {cashForecastArr.map((c, ci) => (
                      <div key={c.period || ci} className="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-700 rounded-lg">
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-gray-900 dark:text-white truncate">{c.period}</p>
                          <p className="text-xs text-gray-500 dark:text-gray-400">
                            in {formatAmount(c.inflows)} · out {formatAmount(c.outflows)}
                          </p>
                        </div>
                        <div className="text-right ml-3">
                          <p className={`text-sm font-bold ${(Number(c.net) || 0) >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                            {(Number(c.net) || 0) >= 0 ? '+' : ''}{formatAmount(Number(c.net) || 0)}
                          </p>
                          <p className="text-xs text-gray-500 dark:text-gray-400">close {formatAmount(Number(c.closing) || 0)}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                  {liquidityWeeksArr.length > 0 && (
                    <div className="flex flex-wrap gap-2 mt-4">
                      {liquidityWeeksArr.map((l, li) => (
                        <span key={l.week || li} className={`px-3 py-1 rounded-full text-xs font-medium ${LIQ_COLORS[l.status] || LIQ_COLORS.Watch}`}>
                          {l.week}: {formatAmount(Number(l.closing) || 0)} ({l.status})
                        </span>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Department Labor Forecast */}
            <div className="bg-white dark:bg-gray-800 rounded-lg p-6 border border-gray-200 dark:border-gray-700">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
                Labor Cost Forecast by Department
              </h3>
              {deptLaborArr.length === 0 ? (
                <p className="text-sm text-gray-500 dark:text-gray-400 text-center py-6">
                  No labor forecasts generated.
                </p>
              ) : (
                <div className="space-y-3">
                  {deptLaborArr.map((l, li) => {
                    const variancePct = Number(l.variancePct) || 0;
                    const confidence = Number(l.confidence) || 0;
                    return (
                    <div key={l.department || li} className="p-3 bg-gray-50 dark:bg-gray-700 rounded-lg">
                      <div className="flex items-center justify-between">
                        <p className="font-medium text-gray-900 dark:text-white">{l.department}</p>
                        <span className={`text-xs font-medium ${variancePct > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                          {variancePct >= 0 ? '+' : ''}{variancePct}% vs budget
                        </span>
                      </div>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                        Projected {formatAmount(Number(l.projected) || 0)} · Budget {formatAmount(Number(l.budget) || 0)}
                        {confidence > 0 ? ` · ${Math.round(confidence * (confidence <= 1 ? 100 : 1))}% conf` : ''}
                      </p>
                    </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Procurement Forecast + Heat Map */}
            <div className="space-y-6">
              <div className="bg-white dark:bg-gray-800 rounded-lg p-6 border border-gray-200 dark:border-gray-700">
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
                  Procurement Demand by Department
                </h3>
                {procForecastArr.length === 0 ? (
                  <p className="text-sm text-gray-500 dark:text-gray-400 text-center py-6">
                    No procurement demand forecasts.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {procForecastArr.map((p, pi) => (
                      <div key={p.department || pi} className="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-700 rounded-lg">
                        <p className="font-medium text-gray-900 dark:text-white truncate">{p.department}</p>
                        <p className="text-sm text-gray-500 dark:text-gray-400 ml-3">
                          {(Number(p.qty) || 0).toLocaleString()} units · {Number(p.items) || 0} lines
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {heatTypes.length > 0 && (
                <div className="bg-white dark:bg-gray-800 rounded-lg p-6 border border-gray-200 dark:border-gray-700">
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
                    Demand Heat Map by Room Type
                  </h3>
                  <div className="space-y-4">
                    {heatTypes.map(t => (
                      <div key={t}>
                        <p className="text-sm font-medium text-gray-900 dark:text-white mb-2">{t}</p>
                        <div className="grid grid-cols-12 gap-1">
                          {MONTHS.map((m, i) => {
                            const v = Number(asObject(heatMapByType[t])[i + 1]) || 0;
                            const pct = v / maxIntensity;
                            return (
                              <div key={m} className="text-center" title={`${m}: ${v}`}>
                                <div
                                  className="h-6 rounded"
                                  style={{
                                    backgroundColor: pct > 0.66 ? '#e11d48' : pct > 0.33 ? '#f59e0b' : v > 0 ? '#10b981' : '#374151',
                                    opacity: v > 0 ? 0.4 + pct * 0.6 : 0.15,
                                  }}
                                />
                                <p className="text-[9px] text-gray-500 dark:text-gray-400 mt-0.5">{m}</p>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {!loading && !error && metricsArr.length === 0 && (
        <div className="text-center py-16 text-gray-500 dark:text-gray-400">
          <Database className="w-10 h-10 mx-auto mb-3 opacity-50" />
          <p className="font-medium">No forecast data available.</p>
          <p className="text-sm mt-1">Forecasts appear once demand, labor, and treasury forecasts are generated.</p>
        </div>
      )}
    </div>
  );
};

export default Forecasting;
