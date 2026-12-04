/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * RecurringSeriesTab — DB-integrated recurring reservation series management
 * backed by `/api/reservation-series`.
 */

import { useState, useEffect, useCallback, FormEvent } from 'react';
import { Users, Plus, Trash2, Calendar, RefreshCw, Eye, X, Repeat } from 'lucide-react';

interface SeriesRecord {
  id: string;
  series_name: string;
  guest_name: string;
  guest_email?: string;
  guest_phone?: string;
  room_type: string;
  adults: number;
  children: number;
  rate: number;
  frequency: 'daily' | 'weekly' | 'monthly';
  interval_days: number;
  check_in_offset: number;
  start_date: string;
  end_date: string;
  is_active: boolean;
  created_at: string;
}

// ── Response normalization helpers ────────────────────────────────────
const asArray = (v: any): any[] => {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') {
    for (const k of ['data', 'items', 'records', 'rows', 'results', 'series', 'reservations']) {
      if (Array.isArray(v[k])) return v[k];
    }
  }
  return [];
};

const asObject = (v: any): Record<string, any> =>
  v && typeof v === 'object' && !Array.isArray(v) ? v : {};

const toText = (v: any): string => (v == null ? '' : typeof v === 'object' ? '' : String(v));

const nullableText = (v: any): string | null => toText(v) || null;

const num = (v: any, fallback = 0): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
};

const pickEnum = <T extends string>(v: any, valid: readonly T[], fallback: T): T => {
  const s = toText(v);
  return (valid as readonly string[]).includes(s) ? (s as T) : fallback;
};

const normalizeSeries = (r: any, i: number): SeriesRecord => {
  const o = asObject(r);
  return {
    ...o,
    id: toText(o.id ?? o.series_id) || `series-${i}`,
    series_name: toText(o.series_name ?? o.name ?? o.title),
    guest_name: toText(o.guest_name ?? o.guestName ?? o.name ?? o.contact_name),
    guest_email: nullableText(o.guest_email ?? o.guestEmail ?? o.email) ?? undefined,
    guest_phone: nullableText(o.guest_phone ?? o.guestPhone ?? o.phone) ?? undefined,
    room_type: toText(o.room_type ?? o.roomType ?? o.room) || 'Standard',
    adults: num(o.adults, 1),
    children: num(o.children, 0),
    rate: num(o.rate ?? o.nightly_rate ?? o.price, 0),
    frequency: pickEnum(o.frequency, ['daily', 'weekly', 'monthly'] as const, 'weekly'),
    interval_days: num(o.interval_days ?? o.intervalDays, 1),
    check_in_offset: num(o.check_in_offset ?? o.checkInOffset ?? o.nights, 1),
    start_date: toText(o.start_date ?? o.startDate ?? o.starts_on),
    end_date: toText(o.end_date ?? o.endDate ?? o.ends_on),
    is_active: o.is_active ?? o.isActive ?? o.active ?? true,
    created_at: toText(o.created_at ?? o.createdAt),
  } as SeriesRecord;
};

interface SeriesReservation {
  id: string;
  check_in_date: string;
  check_out_date: string;
  status: string;
  room_number: string;
}

const normalizeSeriesReservation = (r: any, i: number): SeriesReservation => {
  const o = asObject(r);
  return {
    ...o,
    id: toText(o.id ?? o.reservation_id) || `res-${i}`,
    check_in_date: toText(o.check_in_date ?? o.checkInDate ?? o.check_in ?? o.arrival),
    check_out_date: toText(o.check_out_date ?? o.checkOutDate ?? o.check_out ?? o.departure),
    status: toText(o.status) || 'Reserved',
    room_number: toText(o.room_number ?? o.roomNumber ?? o.room),
  } as SeriesReservation;
};

const roomTypeName = (rt: any): string =>
  rt && typeof rt === 'object' ? toText(rt.name ?? rt.room_type ?? rt.type) : toText(rt);

export default function RecurringSeriesTab({
  roomTypes = [],
  currentPropertyId = null,
  onRefresh = () => {},
}: {
  roomTypes?: any[];
  currentPropertyId?: string | null;
  onRefresh?: () => void;
}) {
  const [seriesList, setSeriesList] = useState<SeriesRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [selectedSeries, setSelectedSeries] = useState<{ series: SeriesRecord; reservations: any[] } | null>(null);

  const defaultRoomType = roomTypeName(roomTypes[0]) || 'Standard';
  const [form, setForm] = useState({
    series_name: '',
    guest_name: '',
    guest_email: '',
    guest_phone: '',
    room_type: defaultRoomType,
    adults: 1,
    children: 0,
    rate: 150,
    frequency: 'weekly' as 'daily' | 'weekly' | 'monthly',
    interval_days: 1,
    check_in_offset: 1,
    start_date: new Date().toISOString().split('T')[0],
    end_date: new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
    notes: '',
  });

  const authHeaders = () => {
    const token = localStorage.getItem('auth_token');
    return {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
  };

  const fetchSeries = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/reservation-series', { headers: authHeaders() });
      if (!res.ok) throw new Error('Failed to load recurring series');
      const json = asObject(await res.json().catch(() => ({})));
      const rows = asArray(json.series ?? json.data ?? json).map(normalizeSeries);
      setSeriesList(
        currentPropertyId
          ? rows.filter((r: any) => !r.property_id || r.property_id === currentPropertyId)
          : rows
      );
    } catch (err: any) {
      setError(err.message || 'Failed to load recurring series');
    } finally {
      setLoading(false);
    }
  }, [currentPropertyId]);

  useEffect(() => {
    fetchSeries();
  }, [fetchSeries]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/reservation-series', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          ...form,
          property_id: currentPropertyId || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(asObject(json).error || 'Failed to create recurring series');
      setShowCreate(false);
      setForm((f) => ({ ...f, series_name: '', guest_name: '', guest_email: '', guest_phone: '', notes: '' }));
      await fetchSeries();
      onRefresh();
    } catch (err: any) {
      setError(err.message || 'Failed to create recurring series');
    } finally {
      setSaving(false);
    }
  };

  const handleViewDetails = async (id: string) => {
    try {
      const res = await fetch(`/api/reservation-series/${id}`, { headers: authHeaders() });
      if (!res.ok) throw new Error('Failed to load series details');
      const json = asObject(await res.json().catch(() => ({})));
      setSelectedSeries({
        series: normalizeSeries(json.series ?? json.data ?? json, 0),
        reservations: asArray(json.reservations ?? json.data ?? json).map(normalizeSeriesReservation),
      });
    } catch (err: any) {
      setError(err.message || 'Failed to load series details');
    }
  };

  const handleCancelSeries = async (id: string, name: string) => {
    if (!confirm(`Cancel recurring series "${name}" and all future reservations?`)) return;
    try {
      const res = await fetch(`/api/reservation-series/${id}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error || 'Failed to cancel series');
      }
      await fetchSeries();
      onRefresh();
    } catch (err: any) {
      setError(err.message || 'Failed to cancel series');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Repeat className="w-5 h-5 text-indigo-600" />
            Recurring Reservation Series
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Manage repeating corporate, crew, and long-stay booking schedules
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={fetchSeries}
            className="p-2 text-slate-500 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
            title="Refresh"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          <button
            onClick={() => setShowCreate(true)}
            className="flex items-center gap-1.5 px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-medium"
          >
            <Plus className="w-4 h-4" />
            New Series
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-800 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="bg-white dark:bg-slate-800 rounded-2xl p-8 border border-gray-200 dark:border-slate-700 text-center text-sm text-slate-500">
          Loading recurring series...
        </div>
      ) : seriesList.length === 0 ? (
        <div className="bg-white dark:bg-slate-800 rounded-2xl p-8 border border-gray-200 dark:border-slate-700 text-center">
          <Users className="w-10 h-10 mx-auto mb-3 text-slate-300 dark:text-slate-600" />
          <p className="text-sm text-slate-500 dark:text-slate-400 mb-3">
            No active recurring reservation series found.
          </p>
          <button
            onClick={() => setShowCreate(true)}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-medium inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            Create First Series
          </button>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-gray-200 dark:border-slate-700 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-900/50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left">Series</th>
                  <th className="px-4 py-3 text-left">Guest</th>
                  <th className="px-4 py-3 text-left">Room Type</th>
                  <th className="px-4 py-3 text-left">Pattern</th>
                  <th className="px-4 py-3 text-left">Date Range</th>
                  <th className="px-4 py-3 text-right">Rate</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                {seriesList.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30">
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">{s.series_name}</td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{s.guest_name}</td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{s.room_type}</td>
                    <td className="px-4 py-3 capitalize text-slate-600 dark:text-slate-300">
                      Every {s.interval_days > 1 ? `${s.interval_days} ` : ''}{s.frequency} ({s.check_in_offset}n)
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300 font-mono text-xs">
                      {s.start_date} → {s.end_date}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-900 dark:text-white">
                      {Number(s.rate || 0).toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          onClick={() => handleViewDetails(s.id)}
                          className="p-1.5 text-slate-500 hover:text-indigo-600 rounded-lg"
                          title="View Occurrences"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleCancelSeries(s.id, s.series_name)}
                          className="p-1.5 text-slate-500 hover:text-rose-600 rounded-lg"
                          title="Cancel Series"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {showCreate && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-lg font-bold text-slate-900 dark:text-white">Create Recurring Series</h4>
              <button onClick={() => setShowCreate(false)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Series Name *</label>
                  <input
                    required
                    value={form.series_name}
                    onChange={(e) => setForm({ ...form, series_name: e.target.value })}
                    placeholder="e.g., Weekly Crew Stay"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Guest Name *</label>
                  <input
                    required
                    value={form.guest_name}
                    onChange={(e) => setForm({ ...form, guest_name: e.target.value })}
                    placeholder="Guest or Contact Name"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Room Type *</label>
                  <select
                    value={form.room_type}
                    onChange={(e) => setForm({ ...form, room_type: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  >
                    {(roomTypes.length ? roomTypes : [{ name: 'Standard' }, { name: 'Deluxe' }, { name: 'Suite' }]).map((rt: any) => {
                      const rtName = roomTypeName(rt);
                      return <option key={toText(rt?.id ?? rt?.name) || rtName} value={rtName}>{rtName}</option>;
                    })}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Nightly Rate</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.rate}
                    onChange={(e) => setForm({ ...form, rate: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Frequency</label>
                  <select
                    value={form.frequency}
                    onChange={(e) => setForm({ ...form, frequency: e.target.value as any })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  >
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Nights per Stay</label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={form.check_in_offset}
                    onChange={(e) => setForm({ ...form, check_in_offset: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Start Date *</label>
                  <input
                    type="date"
                    required
                    value={form.start_date}
                    onChange={(e) => setForm({ ...form, start_date: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">End Date *</label>
                  <input
                    type="date"
                    required
                    value={form.end_date}
                    onChange={(e) => setForm({ ...form, end_date: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-50">
                  {saving ? 'Generating...' : 'Create Series'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {selectedSeries && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Calendar className="w-4 h-4 text-indigo-600" />
                {selectedSeries.series.series_name}
              </h4>
              <button onClick={() => setSelectedSeries(null)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-700 text-sm">
              {selectedSeries.reservations.length === 0 ? (
                <p className="py-4 text-center text-slate-500">No child reservations generated.</p>
              ) : (
                selectedSeries.reservations.map((r: any) => (
                  <div key={r.id} className="py-2 flex items-center justify-between">
                    <span className="font-mono text-xs text-slate-700 dark:text-slate-300">
                      {r.check_in_date} → {r.check_out_date}
                    </span>
                    <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                      {r.status} {r.room_number ? `· Rm ${r.room_number}` : ''}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
