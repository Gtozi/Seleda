import { useCallback, useEffect, useMemo, useState } from 'react';
import { Users, X, UserPlus, Trash2, RefreshCw, AlertTriangle, CheckCircle2, Search } from 'lucide-react';
import { asArray, toText } from '../shared/apiSafety';

interface RoleMembersModalProps {
  role: any;
  onClose: () => void;
  onUpdated: () => Promise<void> | void;
}

export default function RoleMembersModal({ role, onClose, onUpdated }: RoleMembersModalProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [members, setMembers] = useState<any[]>([]);
  const [availableUsers, setAvailableUsers] = useState<any[]>([]);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [assignMode, setAssignMode] = useState<'secondary' | 'primary_custom'>(
    role.isSystem ? 'secondary' : 'primary_custom'
  );
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadMembers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/roles/${role.id}/members`, { credentials: 'include' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(toText(json.error) || 'Failed to load role members');
        return;
      }
      setMembers(asArray(json.members));
      setAvailableUsers(asArray(json.availableUsers));
    } catch {
      setError('Network error loading role members');
    } finally {
      setLoading(false);
    }
  }, [role.id]);

  useEffect(() => {
    loadMembers();
  }, [loadMembers]);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return members;
    return members.filter((m) =>
      toText(m.name).toLowerCase().includes(q) ||
      toText(m.email).toLowerCase().includes(q) ||
      toText(m.department).toLowerCase().includes(q)
    );
  }, [members, search]);

  const handleAddMember = async () => {
    if (!selectedUserId) return;
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/admin/roles/${role.id}/members`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ userId: selectedUserId, mode: assignMode }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(toText(json.error) || 'Failed to assign user');
        return;
      }
      setSelectedUserId('');
      setSuccess('User assigned to role.');
      await loadMembers();
      await onUpdated();
    } catch {
      setError('Network error assigning user');
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveMember = async (userId: string) => {
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/admin/roles/${role.id}/members/${encodeURIComponent(userId)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(toText(json.error) || 'Failed to remove user');
        return;
      }
      setSuccess('User removed from role.');
      await loadMembers();
      await onUpdated();
    } catch {
      setError('Network error removing user');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/55 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div
        className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-2xl w-full max-w-2xl shadow-2xl max-h-[88vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-gray-100 dark:border-slate-700 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-500/15 flex items-center justify-center shrink-0">
              <Users size={16} className="text-sky-600 dark:text-sky-400" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black text-slate-900 dark:text-white truncate">
                Role Members — {role.displayName || role.name}
              </h3>
              <p className="text-[11px] text-slate-400 font-mono truncate">{role.name} · {members.length} assigned</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700">
            <X size={18} className="text-slate-500 dark:text-slate-400" />
          </button>
        </div>

        <div className="p-6 space-y-4 overflow-y-auto flex-1">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-2">
              <AlertTriangle size={14} className="shrink-0" /> {error}
            </div>
          )}
          {success && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 text-xs font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 size={14} className="shrink-0" /> {success}
            </div>
          )}

          {/* Assign user bar */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 space-y-2.5">
            <label className="block text-[10px] font-mono uppercase text-slate-400 font-black">Assign User to Role</label>
            <div className="flex flex-col sm:flex-row gap-2">
              <select
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
                className="flex-1 px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white outline-none"
              >
                <option value="">Select user ({availableUsers.length} available)...</option>
                {availableUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.email}) — {u.roleDescription || u.role}
                  </option>
                ))}
              </select>
              {!role.isSystem && (
                <select
                  value={assignMode}
                  onChange={(e) => setAssignMode(e.target.value as any)}
                  className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white outline-none"
                >
                  <option value="primary_custom">Primary Custom Role</option>
                  <option value="secondary">Additional Role</option>
                </select>
              )}
              <button
                type="button"
                disabled={!selectedUserId || saving}
                onClick={handleAddMember}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition shrink-0"
              >
                <UserPlus size={14} /> Assign
              </button>
            </div>
          </div>

          <div className="relative">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter assigned members..."
              className="w-full pl-8 pr-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white outline-none"
            />
          </div>

          {loading ? (
            <div className="py-10 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
              <RefreshCw size={14} className="animate-spin" /> Loading members...
            </div>
          ) : filteredMembers.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-xl">
              No users currently assigned to this role.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-700 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
              {filteredMembers.map((m) => {
                const sources: string[] = asArray(m.assignmentSources);
                const canRemove = sources.includes('custom_role') || sources.includes('user_roles');
                return (
                  <div key={m.id} className="px-4 py-3 flex items-center justify-between gap-3 bg-white dark:bg-slate-800">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-white truncate">{m.name}</span>
                        <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                          m.status === 'Active' ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-rose-50 text-rose-700'
                        }`}>
                          {m.status}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">{m.email}{m.department ? ` · ${m.department}` : ''}</div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {sources.map((s) => (
                        <span key={s} className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 text-[9px] font-bold">
                          {s === 'custom_role' ? 'Primary Custom' : s === 'user_roles' ? 'Multi-Role' : 'Base Role'}
                        </span>
                      ))}
                      {canRemove && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => handleRemoveMember(m.id)}
                          className="p-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-500/10 text-rose-600 transition"
                          title="Remove from role"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="px-6 py-3.5 border-t border-gray-100 dark:border-slate-700 flex justify-end bg-slate-50/50 dark:bg-slate-900/40 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
