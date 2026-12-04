/**
 * Itinerary Planner Module
 * Create personalized guest itineraries from curated day-plan templates.
 *
 * DB-integrated: itinerary templates from `guest_services`
 * (category='itinerary'), planning requests persist as guest_requests
 * (request_type='Itinerary Planning') linked to real reservations picked
 * from the service-center overview.
 */

import { conciergeFetch } from '../conciergeApi';
import { ServiceItemModal, DeleteServiceModal, ServiceItemActions, type ServiceCatalogItem } from '../ServiceCatalogModals';
import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Calendar,
  Plus,
  RefreshCw,
  CalendarPlus,
  Clock,
  CheckCircle2,
  ClipboardList,
  AlertTriangle,
  Loader2,
  Route,
  Landmark,
  Coffee,
  ShoppingBag,
  Mountain,
  MoonStar,
  Map,
  type LucideIcon,
} from 'lucide-react';
import StatCard from '../../FrontOffice/StatCard';
import { PageHeader, SectionCard, Badge } from '../../FrontOffice/ui';
import { button, layout, statusTone, type StatusTone } from '../../FrontOffice/brandTheme';
import { useERP } from '../../../context/ERPContext';

interface ItineraryPlannerModuleProps {
  onViewGuestProfile?: (guestId: string) => void;
}

interface ItineraryTemplate {
  id: string;
  name: string;
  description: string;
  category: string;
  price: number;
  available: boolean;
}

interface ItineraryRequest {
  id: string;
  request_number: string;
  guest_name: string;
  room_number: string | null;
  description: string;
  notes: string | null;
  priority: string;
  status: string;
  submitted_at: string;
  guest_id?: string | null;
}

interface OverviewGuest {
  reservationId: string;
  name: string;
  roomNumber: string;
  isVIP?: boolean;
}

const STATUS_TONE: Record<string, StatusTone> = {
  Open: 'warning',
  Assigned: 'info',
  'In Progress': 'accent',
  Completed: 'success',
  Cancelled: 'neutral',
};

const asArray = (v: any): any[] => {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') {
    for (const k of ['data', 'items', 'records', 'rows', 'results', 'services', 'requests', 'guests', 'inHouse', 'arriving', 'departing']) {
      if (Array.isArray(v[k])) return v[k];
    }
  }
  return [];
};

const asObject = (v: any): Record<string, any> =>
  v && typeof v === 'object' && !Array.isArray(v) ? v : {};

const toText = (v: any): string => (v == null ? '' : typeof v === 'object' ? '' : String(v));

const num = (v: any, fallback = 0): number => {
  if (v == null || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

const nullableText = (v: any): string | null => (v == null || v === '' ? null : toText(v) || null);

const normalizeTemplate = (raw: any, i: number): ItineraryTemplate => {
  const o = asObject(raw);
  return {
    id: toText(o.id) || `template-${i}`,
    name: toText(o.name),
    description: toText(o.description),
    category: toText(o.category),
    price: num(o.price),
    available: o.available === undefined ? true : !!o.available,
  };
};

const normalizeRequest = (raw: any, i: number): ItineraryRequest => {
  const o = asObject(raw);
  return {
    id: toText(o.id) || `request-${i}`,
    request_number: toText(o.request_number),
    guest_name: toText(o.guest_name),
    room_number: nullableText(o.room_number),
    description: toText(o.description),
    notes: nullableText(o.notes),
    priority: toText(o.priority) || 'Normal',
    status: toText(o.status) || 'Open',
    submitted_at: toText(o.submitted_at),
    guest_id: nullableText(o.guest_id),
  };
};

const normalizeOverviewGuest = (raw: any): OverviewGuest => {
  const o = asObject(raw);
  return {
    reservationId: toText(o.reservationId || o.reservation_id || o.id),
    name: toText(o.name || o.guest_name),
    roomNumber: toText(o.roomNumber || o.room_number),
    isVIP: !!o.isVIP || !!o.is_vip || undefined,
  };
};

const normalizeOverviewGuests = (raw: any): OverviewGuest[] => {
  const o = asObject(raw);
  const seen = new Set<string>();
  return [...asArray(o.inHouse), ...asArray(o.arriving), ...asArray(o.departing)]
    .map(normalizeOverviewGuest)
    .filter((g) => {
      if (!g.reservationId || seen.has(g.reservationId)) return false;
      seen.add(g.reservationId);
      return true;
    });
};

const CHIP_COLORS = [
  'bg-indigo-100 text-indigo-600 dark:bg-indigo-900/40 dark:text-indigo-300',
  'bg-violet-100 text-violet-600 dark:bg-violet-900/40 dark:text-violet-300',
  'bg-amber-100 text-amber-600 dark:bg-amber-900/40 dark:text-amber-300',
  'bg-rose-100 text-rose-600 dark:bg-rose-900/40 dark:text-rose-300',
  'bg-teal-100 text-teal-600 dark:bg-teal-900/40 dark:text-teal-300',
  'bg-sky-100 text-sky-600 dark:bg-sky-900/40 dark:text-sky-300',
];

const DIMMED_CHIP = 'bg-slate-100 text-slate-400 dark:bg-slate-700 dark:text-slate-500';

const ITINERARY_ICONS: [RegExp, LucideIcon][] = [
  [/highlights/i, Map],
  [/heritage|museum/i, Landmark],
  [/coffee/i, Coffee],
  [/shopping|souvenir/i, ShoppingBag],
  [/entoto|adventure|hike/i, Mountain],
  [/evening|cultural|night/i, MoonStar],
];

function templateIcon(name: string): LucideIcon {
  return ITINERARY_ICONS.find(([re]) => re.test(name))?.[1] ?? Route;
}

function timeAgo(iso?: string | null): string {
  if (!iso) return '—';
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

const ItineraryPlannerModule: React.FC<ItineraryPlannerModuleProps> = ({ onViewGuestProfile }) => {
  const { addNotification, formatAmount, userProfile } = useERP();
  const [templates, setTemplates] = useState<ItineraryTemplate[]>([]);
  const [requests, setRequests] = useState<ItineraryRequest[]>([]);
  const [guests, setGuests] = useState<OverviewGuest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [activeTab, setActiveTab] = useState<'catalog' | 'requests'>('catalog');
  const [catalogModal, setCatalogModal] = useState<{ open: boolean; item: ServiceCatalogItem | null }>({ open: false, item: null });
  const [deleteTarget, setDeleteTarget] = useState<ServiceCatalogItem | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [newRequest, setNewRequest] = useState({
    reservationId: '',
    templateId: '',
    date: '',
    participants: '2',
    notes: '',
  });

  const parseJson = async (response: Response) => {
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      throw new Error(`Unexpected response (${response.status})`);
    }
    const payload = await response.json();
    const errBody = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
    if (!response.ok) throw new Error(errBody.error || `Request failed (${response.status})`);
    return payload;
  };

  const fetchAll = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const [servicesRes, requestsRes, overviewRes] = await Promise.all([
        conciergeFetch('/api/concierge/services?category=itinerary&available_only=false'),
        conciergeFetch('/api/concierge/requests?request_type=Itinerary Planning&department=Concierge'),
        conciergeFetch('/api/concierge/service-center/overview'),
      ]);
      setTemplates(asArray(await parseJson(servicesRes)).filter((t) => t && typeof t === 'object').map(normalizeTemplate));
      setRequests(asArray(await parseJson(requestsRes)).filter((r) => r && typeof r === 'object').map(normalizeRequest));
      setGuests(normalizeOverviewGuests(await parseJson(overviewRes)));
    } catch (e: any) {
      setError(e?.message || 'Failed to load itinerary planner');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const stats = useMemo(() => ({
    templates: templates.length,
    available: templates.filter((t) => t.available).length,
    active: requests.filter((r) => ['Open', 'Assigned', 'In Progress'].includes(r.status)).length,
    completed: requests.filter((r) => r.status === 'Completed').length,
  }), [templates, requests]);

  const openForm = (templateId?: string) => {
    setFormError(null);
    setNewRequest((prev) => ({ ...prev, templateId: templateId ?? prev.templateId }));
    setShowForm(true);
  };

  const selectedGuest = guests.find((g) => g.reservationId === newRequest.reservationId);
  const selectedTemplate = templates.find((t) => t.id === newRequest.templateId);

  const handleCreateRequest = async () => {
    if (!selectedGuest) {
      setFormError('Please select a guest');
      return;
    }
    if (!selectedTemplate) {
      setFormError('Please select an itinerary');
      return;
    }
    if (!newRequest.date) {
      setFormError('Please pick a date');
      return;
    }
    try {
      setSubmitting(true);
      setFormError(null);
      const response = await conciergeFetch('/api/concierge/requests', {
        method: 'POST',
        json: true,
        body: JSON.stringify({
          reservation_id: selectedGuest.reservationId,
          room_number: selectedGuest.roomNumber,
          guest_name: selectedGuest.name,
          request_type: 'Itinerary Planning',
          description: `${selectedTemplate.name} · ${new Date(newRequest.date).toLocaleDateString()} · ${newRequest.participants} participant${newRequest.participants === '1' ? '' : 's'}`,
          notes: newRequest.notes.trim() || null,
          priority: 'Normal',
          assigned_department: 'Concierge',
          assigned_to: userProfile?.name || null,
        }),
      });
      await parseJson(response);
      setShowForm(false);
      setNewRequest({ reservationId: '', templateId: '', date: '', participants: '2', notes: '' });
      addNotification('Itinerary request created', 'success', 'Concierge');
      fetchAll();
    } catch (e: any) {
      setFormError(e?.message || 'Failed to create request');
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass =
    'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white';
  const labelClass = 'mb-1 block text-sm font-medium text-slate-600 dark:text-slate-300';

  return (
    <div className={layout.sectionStack}>
      <PageHeader
        title="Itinerary Planner"
        subtitle="Create personalized guest itineraries from curated day plans"
        icon={Route}
        actions={
          <div className="flex items-center gap-2">
            <button type="button" onClick={fetchAll} disabled={loading} className={button.secondary}>
              <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
              Refresh
            </button>
            <button type="button" onClick={() => openForm()} className={button.primary}>
              <Plus size={16} />
              New Itinerary
            </button>
          </div>
        }
      />

      {/* KPI row */}
      <div className={layout.kpiGrid}>
        <StatCard title="Itinerary Templates" value={stats.templates} icon={Route} tone="accent" caption={`${stats.available} available`} />
        <StatCard title="Active Requests" value={stats.active} icon={Clock} tone="warning" />
        <StatCard title="Completed" value={stats.completed} icon={CheckCircle2} tone="success" />
        <StatCard title="Total Requests" value={requests.length} icon={ClipboardList} tone="info" />
      </div>

      {error && (
        <div className="flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-900/20 dark:text-red-300">
          <AlertTriangle size={16} />
          {error}
        </div>
      )}

      {/* Request form */}
      {showForm && (
        <SectionCard title="Plan Itinerary" subtitle="Linked to a real reservation" icon={CalendarPlus} tone="accent" pad="md">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className={labelClass}>Guest</label>
              <select
                value={newRequest.reservationId}
                onChange={(e) => setNewRequest({ ...newRequest, reservationId: e.target.value })}
                className={inputClass}
                disabled={loading}
              >
                <option value="">{loading ? 'Loading guests…' : 'Select guest…'}</option>
                {guests.map((g) => (
                  <option key={g.reservationId} value={g.reservationId}>
                    {g.name} — Room {g.roomNumber}{g.isVIP ? ' (VIP)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Itinerary</label>
              <select
                value={newRequest.templateId}
                onChange={(e) => setNewRequest({ ...newRequest, templateId: e.target.value })}
                className={inputClass}
              >
                <option value="">Select itinerary…</option>
                {templates.filter((t) => t.available).map((t) => (
                  <option key={t.id} value={t.id}>{t.name} — {formatAmount(t.price)}/person</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Date</label>
              <input
                type="date"
                value={newRequest.date}
                onChange={(e) => setNewRequest({ ...newRequest, date: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Participants</label>
              <input
                type="number"
                min="1"
                max="20"
                value={newRequest.participants}
                onChange={(e) => setNewRequest({ ...newRequest, participants: e.target.value })}
                className={inputClass}
              />
            </div>
            <div className="md:col-span-2">
              <label className={labelClass}>Notes</label>
              <input
                type="text"
                value={newRequest.notes}
                onChange={(e) => setNewRequest({ ...newRequest, notes: e.target.value })}
                className={inputClass}
                placeholder="Pace, dietary needs, must-see stops, mobility concerns…"
              />
            </div>
          </div>
          {formError && (
            <div className="mt-4 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-900/20 dark:text-red-300">
              <AlertTriangle size={14} />
              {formError}
            </div>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setShowForm(false)} className={button.secondary}>
              Cancel
            </button>
            <button type="button" onClick={handleCreateRequest} disabled={submitting || loading} className={button.primary}>
              {submitting ? 'Creating…' : 'Create Itinerary'}
            </button>
          </div>
        </SectionCard>
      )}

      {/* Sub-tabs */}
      <SectionCard pad="md">
        <div className="flex bg-slate-100 dark:bg-slate-900/40 p-1 rounded-xl gap-1 flex-wrap">
          {([
            { id: 'catalog', label: 'Itinerary Templates', icon: Route, count: templates.length },
            { id: 'requests', label: 'Itinerary Requests', icon: ClipboardList, count: requests.length },
          ] as const).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-medium transition ${
                  activeTab === t.id
                    ? 'bg-white dark:bg-slate-700 text-gray-900 dark:text-white shadow-sm'
                    : 'text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
                <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                  activeTab === t.id
                    ? 'bg-[var(--color-accent-operations)]/10 text-[var(--color-accent-operations)]'
                    : 'bg-slate-200 dark:bg-slate-700 text-gray-500 dark:text-gray-400'
                }`}>
                  {t.count}
                </span>
              </button>
            );
          })}
        </div>
      </SectionCard>

      {/* Itinerary templates */}
      {activeTab === 'catalog' && (
      <SectionCard title="Itinerary Templates" subtitle={`${stats.available} of ${stats.templates} available`} icon={Route} tone="accent" pad="md"
        actions={
          <button type="button" onClick={() => setCatalogModal({ open: true, item: null })} className={button.secondary}>
            <Plus size={14} /> Add
          </button>
        }>
        {loading && templates.length === 0 ? (
          <div className="flex items-center justify-center py-12 text-slate-400">
            <Loader2 size={22} className="animate-spin" />
          </div>
        ) : templates.length === 0 ? (
          <div className="py-10 text-center">
            <Route size={40} className="mx-auto mb-3 text-slate-300 dark:text-slate-600" />
            <p className="text-sm text-slate-500 dark:text-slate-400">No itinerary templates in the catalog.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {templates.map((tpl, idx) => {
              const Icon = templateIcon(tpl.name);
              const chip = tpl.available ? CHIP_COLORS[idx % CHIP_COLORS.length] : DIMMED_CHIP;
              return (
                <div
                  key={tpl.id}
                  className={`group flex flex-col rounded-xl border p-4 transition ${
                    tpl.available
                      ? 'border-slate-200 hover:border-indigo-300 hover:shadow-lg hover:shadow-indigo-500/10 dark:border-slate-700 dark:hover:border-indigo-700'
                      : 'border-slate-200 opacity-70 dark:border-slate-700'
                  }`}
                >
                  <div className="mb-3 flex items-start gap-3">
                    <div className={`shrink-0 rounded-lg p-2.5 transition group-hover:scale-105 ${chip}`}>
                      <Icon size={20} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="font-semibold leading-snug text-slate-900 dark:text-white">{tpl.name}</h3>
                      <Badge tone={tpl.available ? 'success' : 'neutral'} className="mt-1">
                        {tpl.available ? 'Available' : 'On Request'}
                      </Badge>
                    </div>
                  </div>
                  <p className="mb-3 line-clamp-3 flex-1 text-sm text-slate-500 dark:text-slate-400">{tpl.description}</p>
                  <div className="flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-700/60">
                    <span className="text-base font-bold text-indigo-600 dark:text-indigo-400">
                      {formatAmount(Number(tpl.price))}
                      <span className="text-xs font-normal text-slate-400"> /person</span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <ServiceItemActions onEdit={() => setCatalogModal({ open: true, item: tpl })} onDelete={() => setDeleteTarget(tpl)} />
                    <button
                      type="button"
                      onClick={() => openForm(tpl.id)}
                      disabled={!tpl.available}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-indigo-900/30 dark:text-indigo-300 dark:hover:bg-indigo-900/50"
                    >
                      Plan
                    </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>
      )}

      {/* Itinerary requests */}
      {activeTab === 'requests' && (
      <SectionCard title="Itinerary Requests" subtitle={`${requests.length} request${requests.length === 1 ? '' : 's'}`} icon={ClipboardList} tone="info" pad="none">
        {loading && requests.length === 0 ? (
          <div className="flex items-center justify-center py-16 text-slate-400">
            <Loader2 size={22} className="animate-spin" />
          </div>
        ) : requests.length === 0 ? (
          <div className="py-12 text-center">
            <Calendar size={40} className="mx-auto mb-3 text-slate-300 dark:text-slate-600" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">No itinerary requests yet</p>
            <p className="mt-1 text-xs text-slate-400">Plan an itinerary for a guest above.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-900/50">
                <tr>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Guest</th>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Room</th>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Itinerary</th>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Status</th>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Requested</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">
                {requests.map((r) => (
                  <tr key={r.id} className="transition hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="px-5 py-3.5">
                      <button
                        type="button"
                        onClick={() => r.guest_id && onViewGuestProfile?.(r.guest_id)}
                        className={`text-sm font-medium ${r.guest_id ? 'text-indigo-600 hover:underline dark:text-indigo-400' : 'text-slate-700 dark:text-slate-300'}`}
                      >
                        {r.guest_name}
                      </button>
                    </td>
                    <td className="px-5 py-3.5">
                      {r.room_number ? (
                        <span className="inline-flex rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300">
                          {r.room_number}
                        </span>
                      ) : '—'}
                    </td>
                    <td className="max-w-md px-5 py-3.5">
                      <div className="truncate text-sm text-slate-700 dark:text-slate-300">{r.description}</div>
                      {r.notes && <div className="truncate text-xs text-slate-400">{r.notes}</div>}
                    </td>
                    <td className="px-5 py-3.5">
                      <span className="inline-flex items-center gap-1.5">
                        <span className={`h-1.5 w-1.5 rounded-full ${statusTone[STATUS_TONE[r.status] || 'neutral'].dot}`} />
                        <Badge tone={STATUS_TONE[r.status] || 'neutral'}>{r.status}</Badge>
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-sm text-slate-500 dark:text-slate-400">{timeAgo(r.submitted_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>
      )}
      <ServiceItemModal
        isOpen={catalogModal.open}
        onClose={() => setCatalogModal({ open: false, item: null })}
        onSaved={fetchAll}
        category="itinerary"
        itemLabel="itinerary template"
        item={catalogModal.item}
      />
      <DeleteServiceModal
        isOpen={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onDeleted={fetchAll}
        item={deleteTarget}
        itemLabel="itinerary template"
      />
    </div>
  );
};

export default ItineraryPlannerModule;
