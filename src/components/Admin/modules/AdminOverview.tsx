import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Users, Shield, Building2, Network, ToggleRight, Cpu, KeyRound,
  CreditCard, Activity, AlertTriangle, DatabaseBackup, Clock, RefreshCw,
  LayoutDashboard, ArrowRight, BarChart3,
  type LucideIcon,
} from 'lucide-react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, PieChart, Pie, Cell,
} from 'recharts';
import StatCard from '../../FrontOffice/StatCard';
import { PageHeader, SectionCard } from '../../FrontOffice/ui';
import { button, layout } from '../../FrontOffice/brandTheme';
import { adminAuthHeaders } from '../shared/ResourceManager';
import { asObject, toText, fmtDateTime } from '../shared/apiSafety';

type Stat = { label: string; value: string; icon: LucideIcon; tone?: 'accent' | 'success' | 'warning' | 'danger' | 'info' | 'neutral' };

const AdminOverview: React.FC = () => {
  const navigate = useNavigate();
  const [data, setData] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/control/overview', { headers: adminAuthHeaders() });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(toText(asObject(json).error) || `Request failed (${res.status})`);
      setData(asObject(json));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const n = (v: number | null | undefined) => (v === null || v === undefined ? '—' : String(v));

  const groups: { title: string; route: string; stats: Stat[] }[] = data ? [
    {
      title: 'Identity & Access KPIs',
      route: '/erp/admin/user_security',
      stats: [
        { label: 'Active Users', value: n(data.activeUsers), icon: Users, tone: 'accent' },
        { label: 'Total Users', value: n(data.users), icon: Users, tone: 'neutral' },
        { label: 'Custom Roles', value: n(data.roles), icon: Shield, tone: 'info' },
        { label: 'Active Licences', value: n(data.licensesActive), icon: KeyRound, tone: 'success' },
      ],
    },
    {
      title: 'Organisation & Platform KPIs',
      route: '/erp/admin/tenant_property',
      stats: [
        { label: 'Properties', value: n(data.properties), icon: Building2, tone: 'accent' },
        { label: 'Organisations', value: n(data.organizations), icon: Network, tone: 'neutral' },
        { label: 'Active Departments', value: n(data.departments), icon: Network, tone: 'info' },
        { label: 'Feature Flags On', value: `${n(data.featureFlags?.enabled)} / ${n(data.featureFlags?.total)}`, icon: ToggleRight, tone: 'success' },
      ],
    },
    {
      title: 'Operations & Infrastructure KPIs (24h)',
      route: '/erp/admin/monitoring_health',
      stats: [
        { label: 'Devices Online', value: `${n(data.devices?.online)} / ${n(data.devices?.total)}`, icon: Cpu, tone: 'info' },
        { label: 'Payment Gateways', value: n(data.paymentGatewaysEnabled), icon: CreditCard, tone: 'warning' },
        { label: 'Audit Events (24h)', value: n(data.auditEvents24h), icon: Activity, tone: 'accent' },
        { label: 'Failed / Denied (24h)', value: n(data.failedEvents24h), icon: AlertTriangle, tone: (data.failedEvents24h ?? 0) > 0 ? 'danger' : 'success' },
      ],
    },
  ] : [];

  const resourceDistribution = useMemo(() => {
    if (!data) return [];
    return [
      { name: 'Users', count: Number(data.users) || 0 },
      { name: 'Roles', count: Number(data.roles) || 0 },
      { name: 'Properties', count: Number(data.properties) || 0 },
      { name: 'Depts', count: Number(data.departments) || 0 },
      { name: 'Flags', count: Number(data.featureFlags?.total) || 0 },
      { name: 'Devices', count: Number(data.devices?.total) || 0 },
      { name: 'Backups', count: Number(data.backups) || 0 },
      { name: 'Jobs', count: Number(data.scheduledJobs) || 0 },
    ];
  }, [data]);

  const auditBreakdown = useMemo(() => {
    if (!data) return [];
    const total = Number(data.auditEvents24h) || 0;
    const failed = Number(data.failedEvents24h) || 0;
    const ok = Math.max(0, total - failed);
    return [
      { name: 'Succeeded', value: ok, color: '#10b981' },
      { name: 'Failed / Denied', value: failed, color: '#ef4444' },
    ];
  }, [data]);

  return (
    <div className={['accent-admin', layout.sectionStack].join(' ')}>
      <PageHeader
        title="System Administration Dashboard"
        subtitle="Unified KPIs across identity, organisation, platform controls, and 24h operations"
        icon={LayoutDashboard}
        actions={
          <button onClick={load} disabled={loading} className={[button.secondary, 'flex items-center gap-2'].join(' ')}>
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
        }
      />

      {error && !loading && (
        <div className="p-4 bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-800 rounded-2xl flex items-center justify-between">
          <p className="text-sm font-semibold text-rose-700 dark:text-rose-400">{error}</p>
          <button onClick={load} className={[button.secondary, 'flex items-center gap-2'].join(' ')}>
            <RefreshCw size={14} /> Retry
          </button>
        </div>
      )}

      {loading && !data ? (
        <SectionCard title="Loading…" icon={RefreshCw} tone="accent">
          <div className="px-6 py-12 text-center text-slate-500 dark:text-slate-400">
            <RefreshCw className="w-5 h-5 animate-spin inline-block mr-2" /> Loading dashboard…
          </div>
        </SectionCard>
      ) : (
        <>
          {groups.map(g => (
            <div key={g.title}>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-medium text-gray-500 dark:text-slate-400 uppercase tracking-wider">{g.title}</h3>
                <button onClick={() => navigate(g.route)} className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1">
                  Manage <ArrowRight size={12} />
                </button>
              </div>
              <div className={layout.kpiGrid}>
                {g.stats.map(s => (
                  <StatCard key={s.label} title={s.label} value={s.value} icon={s.icon} tone={s.tone} />
                ))}
              </div>
            </div>
          ))}

          {data && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <SectionCard title="System Resources Overview" subtitle="Configured entities across the administration control plane" icon={BarChart3} tone="info">
                <ResponsiveContainer width="100%" height={260}>
                  <BarChart data={resourceDistribution}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#334155" strokeOpacity={0.25} vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fontWeight: 500 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                    <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #334155', fontSize: 12 }} />
                    <Bar dataKey="count" fill="#6366f1" radius={[8, 8, 0, 0]} name="Count" />
                  </BarChart>
                </ResponsiveContainer>
              </SectionCard>

              <SectionCard title="24h Audit & Security Health" subtitle="Audit events outcome distribution and operational status" icon={Activity} tone="success">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                  <ResponsiveContainer width="100%" height={220}>
                    <PieChart>
                      <Pie data={auditBreakdown} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={75} innerRadius={45}>
                        {auditBreakdown.map((entry, i) => <Cell key={i} fill={entry.color} />)}
                      </Pie>
                      <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #334155', fontSize: 12 }} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700">
                      <span className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                        <DatabaseBackup size={14} className="text-indigo-500" /> Backups
                      </span>
                      <span className="font-mono text-sm font-bold text-slate-900 dark:text-white">{n(data.backups)}</span>
                    </div>
                    <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700">
                      <span className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                        <Clock size={14} className="text-emerald-500" /> Scheduled Jobs
                      </span>
                      <span className="font-mono text-sm font-bold text-slate-900 dark:text-white">{n(data.scheduledJobs)}</span>
                    </div>
                    <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700">
                      <span className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                        <Activity size={14} className="text-amber-500" /> Total Events (24h)
                      </span>
                      <span className="font-mono text-sm font-bold text-slate-900 dark:text-white">{n(data.auditEvents24h)}</span>
                    </div>
                  </div>
                </div>
              </SectionCard>
            </div>
          )}

          {data && (
            <p className="text-[11px] text-slate-400">Updated {fmtDateTime(data.generatedAt)}</p>
          )}
        </>
      )}
    </div>
  );
};

export default AdminOverview;
