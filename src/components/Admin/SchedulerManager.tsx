import React, { useState, useEffect, useCallback } from 'react';
import {
  RefreshCw, Play, Clock, CheckCircle2, XCircle, Settings2,
  Calendar, Zap, AlertCircle, History, Timer, ListChecks, AlertTriangle, Plus, Trash2,
} from 'lucide-react';
import StatCard from '../FrontOffice/StatCard';
import { PageHeader, SectionCard, Badge } from '../FrontOffice/ui';
import { button } from '../FrontOffice/brandTheme';
import { ModalSystem } from '../Shared/ModalSystem';
import { adminAuthHeaders } from './shared/ResourceManager';
import { asArray, asObject, toText, nullableText, bool, fmtDateTime } from './shared/apiSafety';

interface ScheduledJob {
  id: string;
  name: string;
  type: string;
  schedule_cron: string;
  config: any;
  enabled: boolean;
  last_run: string | null;
  next_run: string | null;
  created_at?: string;
}

interface JobRun {
  id: string;
  job_id: string;
  status: string;
  started_at: string | null;
  completed_at: string | null;
  result: any;
  error: string | null;
  created_at: string;
}

interface SchedulerStats {
  total: number;
  active: number;
  disabled: number;
  runs24h: number;
  failed24h: number;
}

const TYPE_TONES: Record<string, 'info' | 'accent' | 'success' | 'warning' | 'danger' | 'neutral'> = {
  night_audit: 'accent',
  allotment_release: 'warning',
  report_email: 'info',
  backup: 'success',
};

const runTone = (s?: string) =>
  s === 'success' || s === 'completed' ? 'success' as const
  : s === 'failed' ? 'danger' as const
  : s === 'running' ? 'info' as const
  : 'warning' as const;

const JOB_RUN_STATUSES = ['success', 'completed', 'failed', 'running', 'pending', 'partial'] as const;

const normalizeJob = (j: any, i: number): ScheduledJob => {
  const o = asObject(j);
  return {
    ...o,
    id: toText(o.id) || `job-${i}`,
    name: toText(o.name),
    type: toText(o.type) || 'night_audit',
    schedule_cron: toText(o.schedule_cron ?? o.scheduleCron ?? o.cron),
    config: o.config ?? {},
    enabled: bool(o.enabled, true),
    last_run: nullableText(o.last_run ?? o.lastRun),
    next_run: nullableText(o.next_run ?? o.nextRun),
    created_at: nullableText(o.created_at ?? o.createdAt) ?? undefined,
  } as ScheduledJob;
};

const normalizeJobRun = (r: any, i: number): JobRun => {
  const o = asObject(r);
  const status = toText(o.status).toLowerCase();
  return {
    ...o,
    id: toText(o.id) || `run-${i}`,
    job_id: toText(o.job_id ?? o.jobId),
    status: (JOB_RUN_STATUSES as readonly string[]).includes(status) ? status : 'pending',
    started_at: nullableText(o.started_at ?? o.startedAt),
    completed_at: nullableText(o.completed_at ?? o.completedAt),
    result: o.result ?? null,
    error: nullableText(o.error),
    created_at: toText(o.created_at ?? o.createdAt),
  } as JobRun;
};

const JOB_TYPES = [
  'night_audit',
  'allotment_release',
  'procurement_auto_trigger',
  'report_email',
  'backup',
  'channel_sync',
  'finance_dashboard_snapshot',
  'inspection_schedule',
  'spa_reminders',
  'spa_maintenance',
  'concierge_wakeup_dispatch',
  'concierge_daily_digest',
  'exec_reporting_snapshot',
  'exec_report_dispatch',
  'exec_alert_eval',
];

const SchedulerManager: React.FC<{ embedded?: boolean }> = ({ embedded }) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [jobs, setJobs] = useState<ScheduledJob[]>([]);
  const [stats, setStats] = useState<SchedulerStats | null>(null);
  const [runs, setRuns] = useState<Record<string, JobRun[]>>({});
  const [expandedJob, setExpandedJob] = useState<string | null>(null);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editJob, setEditJob] = useState<ScheduledJob | null>(null);
  const [editForm, setEditForm] = useState({ name: '', scheduleCron: '', enabled: true });
  const [createForm, setCreateForm] = useState({ name: '', type: 'night_audit', scheduleCron: '0 2 * * *', enabled: true });
  const [busy, setBusy] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const res = await fetch('/api/admin/scheduler/jobs', { headers: adminAuthHeaders() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Failed to load jobs');
      setJobs(asArray(data?.jobs ?? data).map(normalizeJob));
      const s = asObject(data?.stats);
      setStats({
        total: typeof s.total === 'number' ? s.total : asArray(data?.jobs ?? data).length,
        active: typeof s.active === 'number' ? s.active : 0,
        disabled: typeof s.disabled === 'number' ? s.disabled : 0,
        runs24h: typeof s.runs24h === 'number' ? s.runs24h : 0,
        failed24h: typeof s.failed24h === 'number' ? s.failed24h : 0,
      });
    } catch (err: any) { setError(err.message || 'Failed to load jobs'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  const loadRuns = async (jobId: string) => {
    try {
      const res = await fetch(`/api/admin/scheduler/jobs/${jobId}/runs`, { headers: adminAuthHeaders() });
      const data = await res.json().catch(() => ({}));
      setRuns(prev => ({ ...prev, [jobId]: asArray(data?.runs ?? data).map(normalizeJobRun) }));
    } catch (err: any) { setError(err.message); }
  };

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try { await fn(); await loadData(); }
    catch (err: any) { setError(err.message); }
    finally { setBusy(null); }
  };

  const handleToggle = (job: ScheduledJob) => run(`toggle-${job.id}`, async () => {
    await fetch(`/api/admin/scheduler/jobs/${job.id}`, {
      method: 'PATCH', headers: adminAuthHeaders(), body: JSON.stringify({ enabled: !job.enabled }),
    });
  });

  const handleTrigger = (job: ScheduledJob) => run(`trigger-${job.id}`, async () => {
    const res = await fetch(`/api/admin/scheduler/jobs/${job.id}/trigger`, { method: 'POST', headers: adminAuthHeaders() });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error || 'Trigger failed');
    if (expandedJob === job.id) loadRuns(job.id);
  });

  const handleEditSave = () => run('edit-save', async () => {
    if (!editJob) return;
    const res = await fetch(`/api/admin/scheduler/jobs/${editJob.id}`, {
      method: 'PATCH', headers: adminAuthHeaders(), body: JSON.stringify(editForm),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error || 'Save failed');
    setShowEditModal(false);
  });

  const handleCreate = () => run('create-save', async () => {
    const res = await fetch('/api/admin/scheduler/jobs', {
      method: 'POST', headers: adminAuthHeaders(), body: JSON.stringify(createForm),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error || 'Create failed');
    setShowCreateModal(false);
    setCreateForm({ name: '', type: 'night_audit', scheduleCron: '0 2 * * *', enabled: true });
  });

  const handleDelete = (job: ScheduledJob) => {
    if (!confirm(`Delete scheduled job "${job.name}"?`)) return;
    run(`del-${job.id}`, async () => {
      const res = await fetch(`/api/admin/scheduler/jobs/${job.id}`, { method: 'DELETE', headers: adminAuthHeaders() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Delete failed');
    });
  };

  const cards = [
    { title: 'Total Jobs', value: stats?.total ?? jobs.length, icon: ListChecks, tone: 'accent' as const },
    { title: 'Active', value: stats?.active ?? '—', icon: CheckCircle2, tone: 'success' as const },
    { title: 'Disabled', value: stats?.disabled ?? '—', icon: XCircle, tone: 'neutral' as const },
    { title: 'Runs (24h)', value: stats?.runs24h ?? '—', icon: Timer, tone: 'info' as const },
    { title: 'Failed (24h)', value: stats?.failed24h ?? '—', icon: AlertTriangle, tone: 'danger' as const },
  ];

  const schedulerActions = (
    <div className="flex items-center gap-2">
      <button onClick={loadData} disabled={loading} className={button.secondary}>
        <RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> Refresh
      </button>
      <button onClick={() => setShowCreateModal(true)} className={button.primary}>
        <Plus size={16} /> New Job
      </button>
    </div>
  );

  return (
    <div className="space-y-6 animate-fade-in">
      {embedded ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-gray-500 dark:text-gray-400">Live cron job runner — night audit, allotment release, reports, and backups</p>
          <div className="shrink-0">{schedulerActions}</div>
        </div>
      ) : (
        <PageHeader
          title="Scheduler & Job Engine"
          subtitle="Live cron job runner — night audit, allotment release, reports, and backups"
          icon={Calendar}
          actions={schedulerActions}
        />
      )}

      {error && (
        <div className="p-4 rounded-xl text-sm font-bold flex items-center gap-2 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-100 dark:border-rose-500/20">
          <AlertTriangle size={16} /> {error}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
        {cards.map(c => <StatCard key={c.title} title={c.title} value={c.value} icon={c.icon} tone={c.tone} />)}
      </div>

      <SectionCard
        title="Scheduled Jobs"
        subtitle={`${jobs.length} jobs · node-cron engine`}
        icon={Zap}
        tone="info"
        pad="none"
      >
        {jobs.length === 0 ? (
          <div className="p-8 text-center text-sm text-gray-400">{loading ? 'Loading jobs…' : 'No scheduled jobs.'}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 border-b border-gray-200 dark:border-slate-700">
                  <th className="px-5 py-3">Job</th>
                  <th className="px-5 py-3">Type</th>
                  <th className="px-5 py-3">Schedule</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3">Last Run</th>
                  <th className="px-5 py-3">Next Run</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-slate-700">
                {jobs.map(j => (
                  <React.Fragment key={j.id}>
                    <tr className={`hover:bg-slate-50 dark:hover:bg-slate-700/30 ${expandedJob === j.id ? 'bg-slate-50 dark:bg-slate-800/40' : ''}`}>
                      <td className="px-5 py-3">
                        <button onClick={() => { if (expandedJob === j.id) setExpandedJob(null); else { setExpandedJob(j.id); loadRuns(j.id); } }}
                          className="text-left">
                          <span className="text-sm font-bold text-gray-900 dark:text-white hover:text-indigo-600 dark:hover:text-indigo-400">{j.name}</span>
                          <span className="block text-[10px] font-mono text-gray-400">{j.id.slice(0, 8)}</span>
                        </button>
                      </td>
                      <td className="px-5 py-3"><Badge tone={TYPE_TONES[j.type] || 'neutral'}>{j.type?.replace(/_/g, ' ') || 'job'}</Badge></td>
                      <td className="px-5 py-3"><code className="text-xs font-mono font-bold text-indigo-600 dark:text-indigo-400">{j.schedule_cron}</code></td>
                      <td className="px-5 py-3">
                        <button onClick={() => handleToggle(j)}
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-widest transition ${j.enabled ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'bg-slate-100 dark:bg-slate-700 text-slate-400'}`}>
                          {j.enabled ? 'Active' : 'Disabled'}
                        </button>
                      </td>
                      <td className="px-5 py-3 text-xs text-gray-500 dark:text-gray-400">{j.last_run ? fmtDateTime(j.last_run) : 'Never'}</td>
                      <td className="px-5 py-3 text-xs text-gray-500 dark:text-gray-400">{j.next_run ? fmtDateTime(j.next_run) : '—'}</td>
                      <td className="px-5 py-3">
                        <div className="flex justify-end gap-1">
                          <button onClick={() => handleTrigger(j)} disabled={busy === `trigger-${j.id}`}
                            className={`${button.ghost} disabled:opacity-40`} title="Run now">
                            {busy === `trigger-${j.id}` ? <RefreshCw size={14} className="animate-spin" /> : <Play size={14} />}
                          </button>
                          <button onClick={() => { setEditJob(j); setEditForm({ name: j.name, scheduleCron: j.schedule_cron, enabled: j.enabled }); setShowEditModal(true); }}
                            className={button.ghost} title="Edit">
                            <Settings2 size={14} />
                          </button>
                          <button onClick={() => { if (expandedJob === j.id) setExpandedJob(null); else { setExpandedJob(j.id); loadRuns(j.id); } }}
                            className={button.ghost} title="Run history">
                            <History size={14} />
                          </button>
                          <button onClick={() => handleDelete(j)} disabled={busy === `del-${j.id}`}
                            className={`${button.ghost} hover:text-rose-600 disabled:opacity-40`} title="Delete">
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                    {expandedJob === j.id && (
                      <tr>
                        <td colSpan={7} className="px-5 py-4 bg-slate-50/60 dark:bg-slate-800/30">
                          <RunHistory runs={runs[j.id] || []} loading={!runs[j.id]} />
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      {/* Edit Modal */}
      <ModalSystem isOpen={showEditModal} onClose={() => setShowEditModal(false)} title="Edit Scheduled Job" subtitle="Modify schedule and settings" variant="form" size="md" showFooter={false}>
        <div className="p-6 space-y-4">
          <div>
            <label className="text-[10px] uppercase font-bold tracking-widest text-slate-400 block mb-2">Job Name</label>
            <input value={editForm.name} onChange={e => setEditForm({ ...editForm, name: e.target.value })} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500" />
          </div>
          <div>
            <label className="text-[10px] uppercase font-bold tracking-widest text-slate-400 block mb-2">Cron Schedule</label>
            <input value={editForm.scheduleCron} onChange={e => setEditForm({ ...editForm, scheduleCron: e.target.value })} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-mono font-bold outline-none focus:ring-2 focus:ring-indigo-500" placeholder="0 2 * * *" />
            <p className="text-[9px] font-bold text-slate-400 mt-1">Format: minute hour day month weekday (e.g., "0 2 * * *" = daily at 2 AM)</p>
          </div>
          <div>
            <label className="text-[10px] uppercase font-bold tracking-widest text-slate-400 block mb-2">Enabled</label>
            <select value={String(editForm.enabled)} onChange={e => setEditForm({ ...editForm, enabled: e.target.value === 'true' })} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500">
              <option value="true">Active</option><option value="false">Disabled</option>
            </select>
          </div>
        </div>
        <div className="p-6 border-t border-slate-100 dark:border-slate-800 flex justify-end gap-3 bg-slate-50 dark:bg-slate-950">
          <button onClick={() => setShowEditModal(false)} className={button.secondary}>Cancel</button>
          <button onClick={handleEditSave} disabled={busy === 'edit-save'} className={button.primary}>
            {busy === 'edit-save' ? 'Saving…' : 'Save'}
          </button>
        </div>
      </ModalSystem>

      {/* Create Modal */}
      <ModalSystem isOpen={showCreateModal} onClose={() => setShowCreateModal(false)} title="Create Scheduled Job" subtitle="Register a new recurring cron task" variant="form" size="md" showFooter={false}>
        <div className="p-6 space-y-4">
          <div>
            <label className="text-[10px] uppercase font-bold tracking-widest text-slate-400 block mb-2">Job Name</label>
            <input value={createForm.name} onChange={e => setCreateForm({ ...createForm, name: e.target.value })} placeholder="e.g. Nightly Backup" className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500" />
          </div>
          <div>
            <label className="text-[10px] uppercase font-bold tracking-widest text-slate-400 block mb-2">Job Type</label>
            <select value={createForm.type} onChange={e => setCreateForm({ ...createForm, type: e.target.value })} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500">
              {JOB_TYPES.map(t => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)}
            </select>
          </div>
          <div>
            <label className="text-[10px] uppercase font-bold tracking-widest text-slate-400 block mb-2">Cron Schedule</label>
            <input value={createForm.scheduleCron} onChange={e => setCreateForm({ ...createForm, scheduleCron: e.target.value })} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-mono font-bold outline-none focus:ring-2 focus:ring-indigo-500" placeholder="0 2 * * *" />
            <p className="text-[9px] font-bold text-slate-400 mt-1">Format: minute hour day month weekday (e.g., "0 2 * * *" = daily at 2 AM)</p>
          </div>
          <div>
            <label className="text-[10px] uppercase font-bold tracking-widest text-slate-400 block mb-2">Enabled</label>
            <select value={String(createForm.enabled)} onChange={e => setCreateForm({ ...createForm, enabled: e.target.value === 'true' })} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500">
              <option value="true">Active</option><option value="false">Disabled</option>
            </select>
          </div>
        </div>
        <div className="p-6 border-t border-slate-100 dark:border-slate-800 flex justify-end gap-3 bg-slate-50 dark:bg-slate-950">
          <button onClick={() => setShowCreateModal(false)} className={button.secondary}>Cancel</button>
          <button onClick={handleCreate} disabled={!createForm.name.trim() || !createForm.scheduleCron.trim() || busy === 'create-save'} className={button.primary}>
            {busy === 'create-save' ? 'Creating…' : 'Create Job'}
          </button>
        </div>
      </ModalSystem>
    </div>
  );
};

function RunHistory({ runs, loading }: { runs: JobRun[]; loading: boolean }) {
  if (loading) return <div className="py-4 text-center text-xs text-gray-400">Loading run history…</div>;
  if (runs.length === 0) return <div className="py-4 text-center text-xs text-gray-400">No runs recorded.</div>;
  return (
    <div className="space-y-2">
      <div className="text-[10px] font-black uppercase tracking-widest text-gray-400 flex items-center gap-1.5">
        <Clock size={11} /> Recent Runs ({runs.length})
      </div>
      <div className="divide-y divide-gray-100 dark:divide-slate-700">
        {runs.slice(0, 10).map(run => (
          <div key={run.id} className="flex items-start justify-between gap-3 py-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Badge tone={runTone(run.status)}>{run.status}</Badge>
                <span className="text-[10px] font-bold text-gray-400">{fmtDateTime(run.created_at)}</span>
              </div>
              {run.error && <p className="text-[10px] font-bold text-rose-600 dark:text-rose-400 mt-1 flex items-center gap-1"><AlertCircle size={9} /> {run.error}</p>}
              {run.result != null && <p className="text-[10px] font-bold text-gray-500 dark:text-gray-400 mt-1 truncate max-w-xl">{typeof run.result === 'string' ? run.result : JSON.stringify(run.result)}</p>}
            </div>
            <span className="text-[9px] font-bold text-gray-400 shrink-0">
              {(() => {
                const s = run.started_at ? new Date(run.started_at).getTime() : NaN;
                const e = run.completed_at ? new Date(run.completed_at).getTime() : NaN;
                return run.started_at && run.completed_at && !isNaN(s) && !isNaN(e) && e >= s
                  ? `${Math.round((e - s) / 1000)}s`
                  : '—';
              })()}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default SchedulerManager;
