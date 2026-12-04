/**
 * Housekeeping Intelligence Module
 *
 * Live data from GET /api/executive/hk-intelligence:
 * - Productivity/turnaround from housekeeping_task_mgmt (durations, due dates)
 * - Quality from room_inspections + hk_staff_productivity + maintenance issues
 * - Linen from hk_linen_stock + hk_linen_log (issue/return/damaged/lost)
 * - Laundry volume from hk_laundry_jobs
 * - Room status board from rooms, staff leaderboard from completed tasks
 */

import { useEffect, useMemo, useState } from 'react';
import {
  Sparkles,
  TrendingUp,
  TrendingDown,
  Clock,
  Star,
  Download,
  RefreshCw,
  AlertTriangle,
  Shirt,
  Trash2,
  Home,
  Database,
  Minus,
  BedDouble,
  ClipboardList,
} from 'lucide-react';
import { useERP } from '../../../../context/ERPContext';
import {
  fetchHkIntelligence,
  HkMetric,
  HkCategory,
} from '../../../../services/executiveService';

const asArray = (v: any): any[] => {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') {
    for (const k of ['data', 'items', 'records', 'rows', 'results', 'metrics', 'roomStatus', 'staffLeaderboard', 'taskTypes']) {
      if (Array.isArray(v[k])) return v[k];
    }
  }
  return [];
};

const HK_CATEGORIES: { id: HkCategory | 'all'; label: string; icon: any }[] = [
  { id: 'all', label: 'All Analytics', icon: Sparkles },
  { id: 'productivity', label: 'Productivity', icon: Sparkles },
  { id: 'turnaround', label: 'Turnaround', icon: Clock },
  { id: 'quality', label: 'Quality', icon: Star },
  { id: 'linen', label: 'Linen', icon: Shirt },
  { id: 'costs', label: 'Laundry', icon: Trash2 },
  { id: 'status', label: 'Room Status', icon: Home },
];

const ROOM_STATUS_COLORS: Record<string, string> = {
  'Clean': 'bg-emerald-500',
  'Inspected': 'bg-blue-500',
  'Dirty': 'bg-amber-500',
  'Occupied': 'bg-indigo-500',
  'Out of Service': 'bg-rose-500',
};

const HousekeepingIntelligence = () => {
  const { currentPropertyId, formatAmount } = useERP();
  const [data, setData] = useState<{
    metrics: HkMetric[];
    roomStatus: { status: string; count: number }[];
    staffLeaderboard: { name: string; tasksCompleted: number; roomsPerDay: number; avgMinutes: number }[];
    taskTypes: { type: string; total: number; completed: number; completionPct: number }[];
  }>({ metrics: [], roomStatus: [], staffLeaderboard: [], taskTypes: [] });
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [days, setDays] = useState(30);
  const [selectedCategory, setSelectedCategory] = useState<HkCategory | 'all'>('all');

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchHkIntelligence(currentPropertyId, days);
      setData({
        metrics: asArray(res?.metrics ?? res),
        roomStatus: asArray(res?.roomStatus),
        staffLeaderboard: asArray(res?.staffLeaderboard),
        taskTypes: asArray(res?.taskTypes),
      });
      setGeneratedAt(res.generatedAt);
    } catch (e: any) {
      setError(e?.message || 'Failed to load housekeeping intelligence');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPropertyId, days]);

  const formatValue = (value: number, unit: string): string => {
    const n = typeof value === 'number' && isFinite(value) ? value : 0;
    switch (unit) {
      case 'currency': return formatAmount(n);
      case '%': return `${n.toLocaleString()}%`;
      case 'min': return `${n.toFixed(1)} min`;
      case '/100': return `${n.toFixed(1)}/100`;
      case '/5': return `${n.toFixed(1)}/5`;
      case 'x': return `${n.toFixed(2)}x`;
      case 'count': return Math.round(n).toLocaleString();
      default: return `${n.toLocaleString()} ${unit || ''}`.trim();
    }
  };

  const metricsArr = Array.isArray(data?.metrics) ? data.metrics : [];
  const roomStatusArr = Array.isArray(data?.roomStatus) ? data.roomStatus : [];
  const staffLeaderboardArr = Array.isArray(data?.staffLeaderboard) ? data.staffLeaderboard : [];
  const taskTypesArr = Array.isArray(data?.taskTypes) ? data.taskTypes : [];

  const exportCsv = () => {
    const header = 'Metric,Category,Current,Previous,Target,Unit,Trend %,Status';
    const rows = metricsArr.map(m =>
      [m.name, m.category, m.value, m.previousValue ?? '', m.target, m.unit, m.trend ?? '', m.status]
        .map(v => `"${String(v).replace(/"/g, '""')}"`).join(','));
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `housekeeping-intelligence-${days}d.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredMetrics = selectedCategory === 'all'
    ? metricsArr
    : metricsArr.filter(m => m.category === selectedCategory);

  const categoriesWithData = useMemo(
    () => new Set(metricsArr.map(m => m.category || '')),
    [metricsArr],
  );

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'on-track': return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400';
      case 'at-risk': return 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400';
      case 'off-track': return 'bg-rose-100 text-rose-800 dark:bg-rose-900/30 dark:text-rose-400';
      default: return 'bg-gray-100 text-gray-800 dark:bg-gray-900/30 dark:text-gray-400';
    }
  };

  const trendColor = (trend: number | null, lowerIsBetter: boolean) => {
    if (trend === null || trend === undefined) return 'text-gray-500 dark:text-gray-400';
    const good = lowerIsBetter ? trend <= 0 : trend >= 0;
    return good ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400';
  };

  const scoreLabel = (tasks: number) =>
    tasks >= 10 ? 'Excellent' : tasks >= 5 ? 'Good' : 'Active';

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
            Housekeeping Intelligence
          </h2>
          <p className="text-gray-600 dark:text-gray-400 mt-1">
            Productivity, room turnaround, and quality analytics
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
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
            <option value={365}>Last year</option>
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
          <span className="ml-3 text-gray-500 dark:text-gray-400">Loading housekeeping metrics…</span>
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
          {/* Categories */}
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-4">
            {HK_CATEGORIES.map(cat => {
              const Icon = cat.icon;
              const empty = cat.id !== 'all' && !categoriesWithData.has(cat.id as HkCategory);
              return (
                <button
                  key={cat.id}
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`p-4 rounded-lg border transition-all ${
                    selectedCategory === cat.id
                      ? 'bg-indigo-50 dark:bg-indigo-900/20 border-indigo-500 dark:border-indigo-400'
                      : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 hover:border-indigo-300 dark:hover:border-indigo-600'
                  } ${empty ? 'opacity-50' : ''}`}
                >
                  <Icon className="w-6 h-6 mx-auto mb-2 text-indigo-600" />
                  <p className="text-sm font-medium text-gray-900 dark:text-white text-center">{cat.label}</p>
                </button>
              );
            })}
          </div>

          {/* Metrics Grid */}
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
                  {metric.target !== 0 && (
                    <div className={`flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium ${getStatusColor(metric.status)}`}>
                      <span className="capitalize">{(metric.status || '').replace('-', ' ')}</span>
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="flex items-end justify-between">
                    <div>
                      <p className="text-2xl font-bold text-gray-900 dark:text-white">
                        {formatValue(metric.value, metric.unit)}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">Current</p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-medium text-gray-700 dark:text-gray-300">
                        {metric.target !== 0 ? formatValue(metric.target, metric.unit) : '—'}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">Target</p>
                    </div>
                  </div>

                  {metric.target !== 0 && (
                    <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2">
                      <div
                        className={`h-2 rounded-full transition-all ${
                          metric.status === 'on-track' ? 'bg-emerald-500' : metric.status === 'at-risk' ? 'bg-amber-500' : 'bg-rose-500'
                        }`}
                        style={{ width: `${Math.min(Math.abs((Number(metric.value) || 0) / (Number(metric.target) || 1)) * 100, 100)}%` }}
                      />
                    </div>
                  )}

                  <div className={`flex items-center gap-1 text-xs ${trendColor(metric.trend, metric.lowerIsBetter)}`}>
                    {metric.trend === null || metric.trend === undefined ? (
                      <>
                        <Minus className="w-3 h-3" />
                        <span>No prior baseline</span>
                      </>
                    ) : (
                      <>
                        {(Number(metric.trend) || 0) >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                        <span>{(Number(metric.trend) || 0) >= 0 ? '+' : ''}{Number(metric.trend) || 0}% vs previous period</span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ))}
            {filteredMetrics.length === 0 && (
              <div className="col-span-full text-center py-12 text-gray-500 dark:text-gray-400">
                <Database className="w-8 h-8 mx-auto mb-2 opacity-50" />
                <p>No metrics recorded in this category for the selected period.</p>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Room Status Overview */}
            <div className="bg-white dark:bg-gray-800 rounded-lg p-6 border border-gray-200 dark:border-gray-700">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
                <BedDouble className="w-5 h-5 text-indigo-600" />
                Room Status Overview
              </h3>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                {roomStatusArr.map(room => (
                  <div key={room.status || 'status'} className="p-4 bg-gray-50 dark:bg-gray-700 rounded-lg text-center">
                    <div className={`w-3 h-3 rounded-full ${ROOM_STATUS_COLORS[room.status] || 'bg-gray-500'} mx-auto mb-2`} />
                    <p className="text-sm font-medium text-gray-900 dark:text-white">{room.status}</p>
                    <p className="text-2xl font-bold text-gray-900 dark:text-white mt-1">{Number(room.count) || 0}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400">rooms</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Task Type Breakdown */}
            <div className="bg-white dark:bg-gray-800 rounded-lg p-6 border border-gray-200 dark:border-gray-700">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
                <ClipboardList className="w-5 h-5 text-indigo-600" />
                Task Type Completion
              </h3>
              {taskTypesArr.length === 0 ? (
                <p className="text-sm text-gray-500 dark:text-gray-400 text-center py-6">
                  No housekeeping tasks in this period.
                </p>
              ) : (
                <div className="space-y-3">
                  {taskTypesArr.map(t => {
                    const tCompleted = Number(t.completed) || 0;
                    const tTotal = Number(t.total) || 0;
                    const tCompletionPct = Number(t.completionPct) || 0;
                    return (
                    <div key={t.type || 'type'} className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium text-gray-900 dark:text-white">{t.type}</span>
                        <span className="text-xs text-gray-500 dark:text-gray-400">
                          {tCompleted}/{tTotal} · {tCompletionPct}%
                        </span>
                      </div>
                      <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2">
                        <div
                          className={`h-2 rounded-full ${tCompletionPct >= 80 ? 'bg-emerald-500' : tCompletionPct >= 50 ? 'bg-amber-500' : 'bg-rose-500'}`}
                          style={{ width: `${tCompletionPct}%` }}
                        />
                      </div>
                    </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Staff Productivity */}
          <div className="bg-white dark:bg-gray-800 rounded-lg p-6 border border-gray-200 dark:border-gray-700">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
              Staff Productivity
            </h3>
            {staffLeaderboardArr.length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400 text-center py-6">
                No completed tasks with an assignee in this period.
              </p>
            ) : (
              <div className="space-y-4">
                {staffLeaderboardArr.map(staff => (
                  <div key={staff.name || 'staff'} className="flex items-center justify-between p-4 bg-gray-50 dark:bg-gray-700 rounded-lg">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 bg-indigo-100 dark:bg-indigo-900/30 rounded-full flex items-center justify-center">
                        <span className="text-sm font-medium text-indigo-600 dark:text-indigo-400">
                          {(staff.name || '').split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()}
                        </span>
                      </div>
                      <div>
                        <p className="font-medium text-gray-900 dark:text-white">{staff.name}</p>
                        <p className="text-sm text-gray-500 dark:text-gray-400">
                          {Number(staff.tasksCompleted) || 0} tasks · {Number(staff.roomsPerDay) || 0}/day
                          {(Number(staff.avgMinutes) || 0) > 0 ? ` · ${(Number(staff.avgMinutes) || 0).toFixed(1)} min avg` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className={`px-3 py-1 rounded-full text-xs font-medium ${
                        scoreLabel(staff.tasksCompleted) === 'Excellent'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400'
                          : scoreLabel(staff.tasksCompleted) === 'Good'
                            ? 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400'
                            : 'bg-gray-100 text-gray-800 dark:bg-gray-600 dark:text-gray-300'
                      }`}>
                        {scoreLabel(staff.tasksCompleted)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};

export default HousekeepingIntelligence;
