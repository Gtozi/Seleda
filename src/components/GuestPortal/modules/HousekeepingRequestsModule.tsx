/**
 * Housekeeping Requests Module
 * Submit requests for room cleaning, extra towels, pillows, baby cot, iron, laundry, turndown service.
 *
 * DB-integrated: reads/writes the shared `guest_requests` queue
 * (assigned_department='HK') via /api/guest-portal/housekeeping/* — the same
 * rows the staff Housekeeping Guest Requests tab works from.
 */

import { useCallback, useEffect, useState } from 'react';
import {
  Bed,
  Sparkles,
  Plus,
  Clock,
  CheckCircle2,
  AlertCircle,
  Send,
  Loader2,
  Calendar
} from 'lucide-react';
import { usePublicSettings } from '../../PublicPortal/shared';
import { DEFAULT_GUEST_PORTAL_CONFIG } from '../../../config/guestPortalConfig';

interface HousekeepingRequestsModuleProps {
  reservationId?: string;
  guestId?: string;
}

interface HousekeepingRequest {
  id: string;
  request_number: string | null;
  type: string;
  description: string;
  priority: string;
  status: 'Open' | 'In Progress' | 'Completed' | 'Cancelled';
  submittedAt: string;
  scheduledAt?: string;
  completedAt?: string;
}

function authHeaders(json = false): Record<string, string> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('auth_token') : null;
  const headers: Record<string, string> = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (json) headers['Content-Type'] = 'application/json';
  return headers;
}

const STATUS_LABEL: Record<string, HousekeepingRequest['status']> = {
  Open: 'Open',
  Assigned: 'In Progress',
  'In Progress': 'In Progress',
  Completed: 'Completed',
  Cancelled: 'Cancelled',
};

// ── Response-safety helpers ──
const asArray = (v: any): any[] => {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') {
    for (const k of ['data', 'items', 'records', 'rows', 'results', 'reservations', 'requests']) {
      if (Array.isArray(v[k])) return v[k];
    }
  }
  return [];
};
const asObject = (v: any): Record<string, any> =>
  v && typeof v === 'object' && !Array.isArray(v) ? v : {};
const toText = (v: any): string => (v == null ? '' : typeof v === 'object' ? '' : String(v));
const fmtDateTime = (v: any): string => {
  const t = toText(v);
  const d = new Date(t);
  return isNaN(d.getTime()) || !t ? '—' : d.toLocaleString();
};

const HK_STATUSES = ['Open', 'In Progress', 'Completed', 'Cancelled'] as const;

const normalizeRequest = (r: any, i: number): HousekeepingRequest => {
  const o = asObject(r);
  const status = STATUS_LABEL[toText(o.status)] || 'Open';
  const priority = toText(o.priority ?? o.priority_level);
  return {
    ...o,
    id: toText(o.id ?? o.request_id) || `request-${i}`,
    request_number: o.request_number == null && o.requestNumber == null ? null : toText(o.request_number ?? o.requestNumber),
    type: toText(o.request_type ?? o.requestType ?? o.type ?? o.service_type) || 'Housekeeping',
    description: toText(o.description ?? o.request_details ?? o.details),
    priority: ['Urgent', 'High', 'Normal', 'Low'].includes(priority) ? priority : (priority || 'Normal'),
    status: (HK_STATUSES as readonly string[]).includes(status) ? status : 'Open',
    submittedAt: toText(o.submitted_at ?? o.submittedAt ?? o.created_at ?? o.createdAt),
    scheduledAt: toText(o.scheduled_for ?? o.scheduledFor ?? o.scheduled_at) || undefined,
    completedAt: toText(o.completed_at ?? o.completedAt) || undefined,
  } as HousekeepingRequest;
};

const HousekeepingRequestsModule: React.FC<HousekeepingRequestsModuleProps> = ({
  reservationId,
  guestId
}) => {
  const [requests, setRequests] = useState<HousekeepingRequest[]>([]);
  const [resolvedReservationId, setResolvedReservationId] = useState<string | undefined>(reservationId);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [noStay, setNoStay] = useState(false);

  const [showNewRequestModal, setShowNewRequestModal] = useState(false);
  const [selectedType, setSelectedType] = useState('');
  const [requestDescription, setRequestDescription] = useState('');
  const [requestDateTime, setRequestDateTime] = useState('');
  const [priority, setPriority] = useState<'Normal' | 'Urgent'>('Normal');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);

  const publicSettings = usePublicSettings();
  const hkConfig = publicSettings.guestPortalConfig?.housekeepingTypes || DEFAULT_GUEST_PORTAL_CONFIG.housekeepingTypes;
  const requestTypes = hkConfig.map(t => ({
    id: t.id,
    name: t.name,
    icon: t.iconKey === 'bed' ? <Bed size={20} /> : <Sparkles size={20} />,
  }));

  const loadRequests = useCallback(async (resvId: string) => {
    const res = await fetch(
      `/api/guest-portal/housekeeping/requests/${encodeURIComponent(resvId)}?reservationId=${encodeURIComponent(resvId)}`,
      { headers: authHeaders(), credentials: 'include' }
    );
    const payload = asObject(await res.json().catch(() => ({})));
    if (!res.ok) throw new Error(toText(payload.error) || `Failed to load requests (${res.status})`);
    setRequests(asArray(payload.requests ?? payload.data ?? payload.items).map(normalizeRequest));
  }, []);

  const loadData = useCallback(async () => {
    if (!guestId && !reservationId) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      setError(null);
      setNoStay(false);

      let resvId = reservationId;
      if (!resvId && guestId) {
        // Pick the in-house stay first, else the soonest upcoming reservation.
        const res = await fetch(`/api/guest-portal/reservations/${encodeURIComponent(guestId)}`, {
          headers: authHeaders(), credentials: 'include',
        });
        const payload = asObject(await res.json().catch(() => ({})));
        if (!res.ok) throw new Error(toText(payload.error) || `Failed to resolve stay (${res.status})`);
        const rows = asArray(payload.reservations ?? payload.data).map(asObject);
        const today = new Date().toISOString().slice(0, 10);
        const inHouse = rows.find(r => r.status === 'CheckedIn')
          || rows.filter(r => ['Reserved', 'Pending', 'Confirmed'].includes(toText(r.status))
              && toText(r.checkInDate ?? r.check_in_date) <= today && toText(r.checkOutDate ?? r.check_out_date) >= today)[0]
          || rows.filter(r => ['Reserved', 'Pending', 'Confirmed'].includes(toText(r.status)))
              .sort((a, b) => toText(a.checkInDate ?? a.check_in_date).localeCompare(toText(b.checkInDate ?? b.check_in_date)))[0];
        resvId = toText(inHouse?.id) || undefined;
      }

      if (!resvId) {
        setResolvedReservationId(undefined);
        setRequests([]);
        setNoStay(true);
        return;
      }
      setResolvedReservationId(resvId);
      await loadRequests(resvId);
    } catch (e: any) {
      setError(e?.message || 'Failed to load housekeeping requests');
    } finally {
      setLoading(false);
    }
  }, [guestId, reservationId, loadRequests]);

  useEffect(() => { loadData(); }, [loadData]);

  const getStatusColor = (status: string) => {
    const colors = {
      'Open': 'bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-900/20 dark:border-amber-700/50 dark:text-amber-400',
      'In Progress': 'bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-900/20 dark:border-blue-700/50 dark:text-blue-400',
      'Completed': 'bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-900/20 dark:border-emerald-700/50 dark:text-emerald-400',
      'Cancelled': 'bg-red-100 text-red-700 border-red-200 dark:bg-red-900/20 dark:border-red-700/50 dark:text-red-400'
    };
    return colors[status as keyof typeof colors] || colors['Open'];
  };

  const getPriorityColor = (p: string) => {
    return p === 'Urgent' || p === 'High'
      ? 'bg-red-100 text-red-700 border-red-200 dark:bg-red-900/20 dark:border-red-700/50 dark:text-red-400'
      : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-900/20 dark:border-slate-700/50 dark:text-slate-400';
  };

  const handleSubmitRequest = async () => {
    if (!selectedType || !requestDescription.trim() || !resolvedReservationId || submitting) return;
    try {
      setSubmitting(true);
      setFormError(null);
      const res = await fetch('/api/guest-portal/housekeeping/requests', {
        method: 'POST',
        headers: authHeaders(true),
        credentials: 'include',
        body: JSON.stringify({
          reservationId: resolvedReservationId,
          requestType: requestTypes.find(t => t.id === selectedType)?.name || selectedType,
          description: requestDescription.trim(),
          priority,
          scheduled_for: (() => {
            if (!requestDateTime) return undefined;
            const d = new Date(requestDateTime);
            return isNaN(d.getTime()) ? undefined : d.toISOString();
          })(),
        }),
      });
      const payload = asObject(await res.json().catch(() => ({})));
      if (!res.ok) throw new Error(toText(payload.error) || `Request failed (${res.status})`);

      setShowNewRequestModal(false);
      setSelectedType('');
      setRequestDescription('');
      setRequestDateTime('');
      setPriority('Normal');
      await loadRequests(resolvedReservationId);
    } catch (e: any) {
      setFormError(e?.message || 'Failed to submit request');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelRequest = async (requestId: string) => {
    if (!confirm('Are you sure you want to cancel this request?') || cancelling) return;
    try {
      setCancelling(requestId);
      const res = await fetch(`/api/guest-portal/housekeeping/requests/${encodeURIComponent(requestId)}/cancel`, {
        method: 'PATCH',
        headers: authHeaders(true),
        credentials: 'include',
        body: JSON.stringify({ reservationId: resolvedReservationId || undefined }),
      });
      const payload = asObject(await res.json().catch(() => ({})));
      if (!res.ok) throw new Error(toText(payload.error) || `Cancel failed (${res.status})`);
      setRequests(prev => prev.map(r =>
        r.id === requestId ? { ...r, status: 'Cancelled' as const } : r
      ));
    } catch (e: any) {
      setError(e?.message || 'Failed to cancel request');
    } finally {
      setCancelling(null);
    }
  };

  if (!guestId && !reservationId) {
    return (
      <div className="p-4 sm:p-6 space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Housekeeping Requests</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Request housekeeping services for your room
          </p>
        </div>
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-8 sm:p-12 text-center">
          <Sparkles size={40} className="mx-auto text-slate-300 dark:text-slate-600 mb-4" />
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white mb-2">Sign in to request housekeeping</h3>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Link a guest profile to submit and track housekeeping requests.
          </p>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-slate-400">
        <Loader2 size={24} className="animate-spin mr-2" /> Loading requests...
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Housekeeping Requests</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Request housekeeping services for your room
          </p>
        </div>
        <button
          onClick={() => setShowNewRequestModal(true)}
          disabled={!resolvedReservationId}
          className="flex items-center gap-2 px-4 py-2.5 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
        >
          <Plus size={16} />
          New Request
        </button>
      </div>

      {error && (
        <div className="flex items-center gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm dark:bg-red-900/20 dark:border-red-800 dark:text-red-400">
          <AlertCircle size={16} />
          {error}
        </div>
      )}

      {noStay && (
        <div className="flex items-center gap-2 p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 text-sm dark:bg-amber-900/20 dark:border-amber-800 dark:text-amber-400">
          <AlertCircle size={16} />
          No reservation is linked to your profile — housekeeping requests need an active stay.
        </div>
      )}

      {/* Request Types */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {requestTypes.map((type) => (
          <button
            key={type.id}
            onClick={() => {
              setSelectedType(type.id);
              setFormError(null);
              setShowNewRequestModal(true);
            }}
            disabled={!resolvedReservationId}
            className="p-4 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-indigo-300 dark:hover:border-indigo-600 hover:shadow-md transition text-left disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <div className="w-10 h-10 bg-indigo-100 dark:bg-indigo-900/20 rounded-lg flex items-center justify-center text-indigo-600 dark:text-indigo-400 mb-3">
              {type.icon}
            </div>
            <h3 className="font-semibold text-slate-900 dark:text-white">{type.name}</h3>
          </button>
        ))}
      </div>

      {/* My Requests */}
      <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4 sm:p-6">
        <h3 className="text-lg font-semibold text-slate-900 dark:text-white mb-4">My Requests</h3>
        <div className="space-y-3">
          {requests.map((request) => (
            <div key={request.id} className="p-4 border border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-900/20">
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <div className="flex items-center gap-3 mb-2 flex-wrap">
                    <h4 className="font-medium text-slate-900 dark:text-white">{request.type}</h4>
                    <div className={`px-2 py-1 rounded-full text-xs font-medium border ${getStatusColor(request.status)}`}>
                      {request.status}
                    </div>
                    <div className={`px-2 py-1 rounded-full text-xs font-medium border ${getPriorityColor(request.priority)}`}>
                      {request.priority}
                    </div>
                    {request.request_number && (
                      <span className="text-xs text-slate-400 font-mono">{request.request_number}</span>
                    )}
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mb-2">{request.description}</p>
                  <div className="flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400 flex-wrap">
                    <div className="flex items-center gap-1">
                      <Clock size={12} />
                      <span>Submitted: {fmtDateTime(request.submittedAt)}</span>
                    </div>
                    {request.scheduledAt && (
                      <div className="flex items-center gap-1">
                        <Calendar size={12} />
                        <span>Scheduled: {fmtDateTime(request.scheduledAt)}</span>
                      </div>
                    )}
                    {request.completedAt && (
                      <div className="flex items-center gap-1">
                        <CheckCircle2 size={12} />
                        <span>Completed: {fmtDateTime(request.completedAt)}</span>
                      </div>
                    )}
                  </div>
                </div>
                {request.status === 'Open' && (
                  <button
                    onClick={() => handleCancelRequest(request.id)}
                    disabled={cancelling === request.id}
                    className="ml-4 p-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition disabled:opacity-50"
                  >
                    {cancelling === request.id ? <Loader2 size={14} className="animate-spin" /> : '✕'}
                  </button>
                )}
              </div>
            </div>
          ))}
          {requests.length === 0 && !noStay && (
            <p className="py-4 sm:py-6 text-center text-sm text-slate-500 dark:text-slate-400">
              No requests yet — tap a service above and housekeeping will take care of it.
            </p>
          )}
        </div>
      </div>

      {/* New Request Modal */}
      {showNewRequestModal && (
        <div className="fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center z-50">
          <div className="bg-white dark:bg-slate-800 rounded-t-2xl sm:rounded-xl p-4 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 max-w-lg w-full sm:mx-4 max-h-[85dvh] overflow-y-auto">
            <h3 className="text-lg font-semibold text-slate-900 dark:text-white mb-4">New Housekeeping Request</h3>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                  Request Type
                </label>
                <select
                  value={selectedType}
                  onChange={(e) => setSelectedType(e.target.value)}
                  className="w-full px-4 py-2 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="">Select a request type...</option>
                  {requestTypes.map(type => (
                    <option key={type.id} value={type.id}>{type.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                  Description
                </label>
                <textarea
                  value={requestDescription}
                  onChange={(e) => setRequestDescription(e.target.value)}
                  placeholder="Describe your request in detail..."
                  rows={4}
                  className="w-full px-4 py-2 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                  Preferred time <span className="font-normal text-slate-400">(optional)</span>
                </label>
                <input
                  type="datetime-local"
                  value={requestDateTime}
                  onChange={(e) => setRequestDateTime(e.target.value)}
                  className="w-full px-4 py-2 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                  Priority
                </label>
                <div className="flex gap-4">
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      value="Normal"
                      checked={priority === 'Normal'}
                      onChange={() => setPriority('Normal')}
                      className="rounded border-slate-300 dark:border-slate-600"
                    />
                    <span className="text-sm text-slate-700 dark:text-slate-300">Normal</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      value="Urgent"
                      checked={priority === 'Urgent'}
                      onChange={() => setPriority('Urgent')}
                      className="rounded border-slate-300 dark:border-slate-600"
                    />
                    <span className="text-sm text-slate-700 dark:text-slate-300">Urgent</span>
                  </label>
                </div>
              </div>
              {formError && (
                <p className="text-sm text-red-600 dark:text-red-400">{formError}</p>
              )}
            </div>
            <div className="flex justify-end gap-3 mt-6">
              <button
                onClick={() => setShowNewRequestModal(false)}
                className="px-4 py-2 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-900/20 transition text-sm font-medium"
              >
                Cancel
              </button>
              <button
                onClick={handleSubmitRequest}
                disabled={!selectedType || !requestDescription.trim() || submitting}
                className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {submitting ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                Submit Request
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default HousekeepingRequestsModule;
