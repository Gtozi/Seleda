import { useEffect, useMemo, useState } from 'react';
import {
  Shield, X, CheckCircle2, AlertTriangle, Key, Layers, Lock,
  Building2, Search, Plus, Trash2, LogOut, Ban, Check, RefreshCw,
} from 'lucide-react';
import {
  DEPARTMENTS,
  ModuleAccessSelector,
  useModuleRegistry,
  getModuleLabel,
  formatPermissionCode,
} from '../../Shared/PermissionChecklist';
import { asArray, asObject, toText } from '../shared/apiSafety';

interface UserPermissionsModalProps {
  user: any;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

type ModalTab = 'effective' | 'overrides' | 'modules' | 'roles';

export default function UserPermissionsModal({ user, onClose, onSaved }: UserPermissionsModalProps) {
  const { registry } = useModuleRegistry();
  const [activeTab, setActiveTab] = useState<ModalTab>('effective');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [effectiveData, setEffectiveData] = useState<any>(null);
  const [allPermissions, setAllPermissions] = useState<any[]>([]);
  const [allRoles, setAllRoles] = useState<any[]>([]);

  // Editable override states
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const [allowedTabs, setAllowedTabs] = useState<string[]>([]);
  const [moduleAccess, setModuleAccess] = useState<Record<string, any>>({});
  const [propertyId, setPropertyId] = useState<string>('');
  const [propertyAccess, setPropertyAccess] = useState<'Single' | 'Multiple' | 'Corporate'>('Single');
  const [allowAllDepartments, setAllowAllDepartments] = useState<boolean>(false);
  const [allowedDepartments, setAllowedDepartments] = useState<string[]>([]);

  // Search & role-assign state
  const [permSearch, setPermSearch] = useState('');
  const [overrideFilter, setOverrideFilter] = useState<'all' | 'overridden'>('all');
  const [selectedNewRoleId, setSelectedNewRoleId] = useState('');

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [effRes, permsRes, rolesRes] = await Promise.all([
        fetch(`/api/admin/users/${user.id}/effective-permissions`, { credentials: 'include' }),
        fetch('/api/admin/permissions', { credentials: 'include' }),
        fetch('/api/admin/roles', { credentials: 'include' }),
      ]);
      const effJson = await effRes.json().catch(() => ({}));
      if (!effRes.ok) {
        setError(toText(effJson.error) || 'Failed to load user permissions');
        setLoading(false);
        return;
      }
      setEffectiveData(effJson);

      const u = asObject(effJson.user);
      setOverrides({ ...asObject(effJson.overrides) });
      setAllowedTabs(asArray(u.allowedTabs).map(toText).filter(Boolean));
      setModuleAccess({ ...asObject(u.moduleAccess) });
      setPropertyId(toText(u.propertyId));
      const dr = asObject(u.dataRestrictions);
      setPropertyAccess((['Single', 'Multiple', 'Corporate'].includes(dr.propertyAccess) ? dr.propertyAccess : 'Single') as any);
      setAllowAllDepartments(Boolean(dr.allowAllDepartments));
      setAllowedDepartments(asArray(dr.allowedDepartments).map(toText).filter(Boolean));

      if (permsRes.ok) {
        const pj = await permsRes.json().catch(() => ({}));
        setAllPermissions(asArray(pj.permissions));
      }
      if (rolesRes.ok) {
        const rj = await rolesRes.json().catch(() => ({}));
        setAllRoles(asArray(rj.roles));
      }
    } catch {
      setError('Network error while loading permissions');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [user.id]);

  const permissionSources: Record<string, { allowed: boolean; source: string }> = useMemo(
    () => asObject(effectiveData?.permissionSources),
    [effectiveData]
  );

  const filteredPermissions = useMemo(() => {
    const q = permSearch.trim().toLowerCase();
    return allPermissions.filter((p) => {
      if (overrideFilter === 'overridden' && overrides[p.code] === undefined) return false;
      if (!q) return true;
      return (
        toText(p.code).toLowerCase().includes(q) ||
        toText(p.module).toLowerCase().includes(q) ||
        toText(p.description).toLowerCase().includes(q)
      );
    });
  }, [allPermissions, permSearch, overrideFilter, overrides]);

  const permissionsByModule = useMemo(() => {
    const grouped: Record<string, any[]> = {};
    for (const p of filteredPermissions) {
      const mod = toText(p.module) || 'other';
      if (!grouped[mod]) grouped[mod] = [];
      grouped[mod].push(p);
    }
    return grouped;
  }, [filteredPermissions]);

  const setOverrideState = (code: string, state: 'inherit' | 'allow' | 'deny') => {
    setOverrides((prev) => {
      const next = { ...prev };
      if (state === 'inherit') {
        delete next[code];
      } else {
        next[code] = state === 'allow';
      }
      return next;
    });
  };

  const toggleAllowedTab = (tabId: string) => {
    setAllowedTabs((prev) =>
      prev.includes(tabId) ? prev.filter((t) => t !== tabId) : [...prev, tabId]
    );
  };

  const handleModuleAccessChange = (moduleId: string, key: 'read' | 'edit', value: boolean) => {
    setModuleAccess((prev) => {
      const current = prev[moduleId];
      const base = typeof current === 'boolean' ? { read: current, edit: false } : (current || { read: false, edit: false });
      return {
        ...prev,
        [moduleId]: { ...base, [key]: value },
      };
    });
  };

  const toggleAllowedDept = (deptId: string) => {
    setAllowedDepartments((prev) =>
      prev.includes(deptId) ? prev.filter((d) => d !== deptId) : [...prev, deptId]
    );
  };

  const handleSavePermissions = async () => {
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/admin/users/${user.id}/permissions`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          allowedTabs,
          allowedSettings: overrides,
          permissionMatrix: overrides,
          moduleAccess,
          propertyId: propertyId || null,
          dataRestrictions: {
            propertyAccess,
            allowAllDepartments,
            allowedDepartments,
          },
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(toText(json.error) || 'Failed to save permissions');
        return;
      }
      setSuccess('User permissions and access scope updated.');
      await loadData();
      await onSaved();
    } catch {
      setError('Network error while saving permissions');
    } finally {
      setSaving(false);
    }
  };

  const handleAssignRole = async () => {
    if (!selectedNewRoleId) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/users/${user.id}/roles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ roleId: selectedNewRoleId, propertyId: propertyId || null }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(toText(json.error) || 'Failed to assign role');
        return;
      }
      setSelectedNewRoleId('');
      setSuccess('Additional role assigned.');
      await loadData();
      await onSaved();
    } catch {
      setError('Network error while assigning role');
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveRole = async (roleId: string) => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/users/${user.id}/roles/${encodeURIComponent(roleId)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(toText(json.error) || 'Failed to remove role');
        return;
      }
      setSuccess('Role assignment removed.');
      await loadData();
      await onSaved();
    } catch {
      setError('Network error while removing role');
    } finally {
      setSaving(false);
    }
  };

  const handleRevokeAllSessions = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/users/${user.id}/revoke-sessions`, {
        method: 'POST',
        credentials: 'include',
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setError(toText(json.error) || 'Failed to revoke sessions');
        return;
      }
      setSuccess('All active sessions revoked.');
      await loadData();
    } catch {
      setError('Network error while revoking sessions');
    } finally {
      setSaving(false);
    }
  };

  const effectiveEntries = Object.entries(permissionSources);
  const allowedCount = effectiveEntries.filter(([, v]) => v.allowed).length;
  const deniedCount = effectiveEntries.filter(([, v]) => !v.allowed).length;
  const overrideCount = Object.keys(overrides).length;
  const assignedRoles = asArray(effectiveData?.assignedRoles);
  const activeSessions = asArray(effectiveData?.activeSessions);
  const properties = asArray(effectiveData?.properties);

  return (
    <div className="fixed inset-0 bg-black/55 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div
        className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-2xl w-full max-w-4xl shadow-2xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-100 dark:border-slate-700 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 flex items-center justify-center shrink-0">
              <Shield size={18} className="text-indigo-600 dark:text-indigo-400" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-black text-slate-900 dark:text-white truncate">
                Permissions &amp; Access Control — {user.name}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {user.email} · Base Role: <span className="font-mono font-bold">{user.role}</span>
                {effectiveData?.customRole && (
                  <> · Custom Role: <span className="font-bold text-indigo-600 dark:text-indigo-400">{effectiveData.customRole.displayName}</span></>
                )}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition">
            <X size={18} className="text-slate-500 dark:text-slate-400" />
          </button>
        </div>

        {/* Sub-tabs */}
        <div className="px-6 pt-3 pb-0 border-b border-gray-100 dark:border-slate-700 flex gap-2 overflow-x-auto shrink-0">
          {[
            { id: 'effective', label: `Effective Access (${allowedCount})`, icon: <Shield size={13} /> },
            { id: 'overrides', label: `Permission Overrides (${overrideCount})`, icon: <Lock size={13} /> },
            { id: 'modules', label: 'Portals, Modules & Scope', icon: <Layers size={13} /> },
            { id: 'roles', label: `Multi-Role (${assignedRoles.length})`, icon: <Key size={13} /> },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id as ModalTab)}
              className={`px-3 py-2 text-xs font-bold border-b-2 transition flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === t.id
                  ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {t.icon} {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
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

          {loading ? (
            <div className="py-16 text-center text-sm text-slate-400 flex items-center justify-center gap-2">
              <RefreshCw size={16} className="animate-spin" /> Loading effective permissions...
            </div>
          ) : (
            <>
              {activeTab === 'effective' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700">
                      <p className="text-[10px] font-bold uppercase text-slate-400">Allowed Perms</p>
                      <p className="text-xl font-black text-emerald-600 dark:text-emerald-400 mt-1">{allowedCount}</p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700">
                      <p className="text-[10px] font-bold uppercase text-slate-400">Explicit Denies</p>
                      <p className="text-xl font-black text-rose-600 dark:text-rose-400 mt-1">{deniedCount}</p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700">
                      <p className="text-[10px] font-bold uppercase text-slate-400">Portal Access</p>
                      <p className="text-xl font-black text-indigo-600 dark:text-indigo-400 mt-1">{asArray(effectiveData?.user?.allowedTabs).length} tabs</p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700">
                      <p className="text-[10px] font-bold uppercase text-slate-400">Active Sessions</p>
                      <p className="text-xl font-black text-slate-800 dark:text-white mt-1">{activeSessions.length}</p>
                    </div>
                  </div>

                  <div>
                    <h4 className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                      Accessible Department Portals
                    </h4>
                    <div className="flex flex-wrap gap-1.5">
                      {asArray(effectiveData?.user?.allowedTabs).map((tabId: string) => {
                        const dept = DEPARTMENTS.find((d) => d.id === tabId || (tabId === 'f&b' && d.id === 'fnb') || (tabId === 'maintenance' && d.id === 'engineering'));
                        return (
                          <span key={tabId} className="px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-xs font-bold border border-indigo-100 dark:border-indigo-500/20">
                            {dept ? `${dept.icon} ${dept.label}` : tabId}
                          </span>
                        );
                      })}
                      {asArray(effectiveData?.user?.allowedTabs).length === 0 && (
                        <span className="text-xs text-slate-400 italic">No department portals assigned</span>
                      )}
                    </div>
                  </div>

                  <div>
                    <h4 className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                      Permission Attribution
                    </h4>
                    {effectiveEntries.length === 0 ? (
                      <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-700 text-xs text-slate-500">
                        {['admin', 'system_admin', 'executive', 'general_manager', 'gm', 'owner'].includes(String(user.role || '').toLowerCase())
                          ? 'Full-access administrative role — holds all system permissions unless explicitly denied in Overrides.'
                          : 'No explicit RBAC permission codes resolved yet. Assign a role or add overrides in the next tabs.'}
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-64 overflow-y-auto pr-1">
                        {effectiveEntries.map(([code, info]) => (
                          <div
                            key={code}
                            className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs ${
                              info.allowed
                                ? 'bg-emerald-50/50 dark:bg-emerald-500/10 border-emerald-200/70 dark:border-emerald-500/20'
                                : 'bg-rose-50/60 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/20'
                            }`}
                          >
                            <span className="font-mono font-bold text-slate-800 dark:text-slate-200 truncate">{code}</span>
                            <span className={`px-2 py-0.5 rounded text-[9px] font-bold shrink-0 ${
                              info.source === 'user_deny'
                                ? 'bg-rose-600 text-white'
                                : info.source === 'user_allow'
                                  ? 'bg-indigo-600 text-white'
                                  : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                            }`}>
                              {info.source}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between p-4 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700">
                    <div>
                      <p className="text-xs font-bold text-slate-800 dark:text-white">Active Login Sessions ({activeSessions.length})</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Revoke all sessions immediately after tightening sensitive permissions.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={saving || activeSessions.length === 0}
                      onClick={handleRevokeAllSessions}
                      className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 transition"
                    >
                      <LogOut size={13} /> Revoke Sessions
                    </button>
                  </div>
                </div>
              )}

              {activeTab === 'overrides' && (
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
                    <div className="relative flex-1">
                      <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={permSearch}
                        onChange={(e) => setPermSearch(e.target.value)}
                        placeholder="Search permissions by code, module, or description..."
                        className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white outline-none focus:border-indigo-400"
                      />
                    </div>
                    <div className="flex gap-2">
                      {(['all', 'overridden'] as const).map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setOverrideFilter(f)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                            overrideFilter === f
                              ? 'bg-slate-900 dark:bg-indigo-600 text-white'
                              : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {f === 'all' ? 'All Permissions' : `Overrides (${overrideCount})`}
                        </button>
                      ))}
                      {overrideCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setOverrides({})}
                          className="px-3 py-1.5 rounded-lg text-xs font-bold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                        >
                          Reset All
                        </button>
                      )}
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Set per-user exceptions without altering shared roles: <strong>Inherit</strong> follows role grants, <strong>Allow</strong> grants explicitly, and <strong>Deny</strong> blocks even if a role grants it.
                  </p>

                  <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
                    {Object.entries(permissionsByModule).map(([mod, perms]) => (
                      <div key={mod} className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
                        <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
                          <span className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200">
                            {getModuleLabel(mod, registry)}
                          </span>
                          <span className="text-[10px] text-slate-400">{perms.length} permissions</span>
                        </div>
                        <div className="divide-y divide-slate-100 dark:divide-slate-700/60">
                          {perms.map((p) => {
                            const val = overrides[p.code];
                            const state: 'inherit' | 'allow' | 'deny' =
                              val === true ? 'allow' : val === false ? 'deny' : 'inherit';
                            const parsed = formatPermissionCode(p.code);
                            const inherited = permissionSources[p.code];
                            return (
                              <div key={p.code} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span className="text-xs font-bold text-slate-800 dark:text-white">{parsed.label}</span>
                                    <span className="text-[10px] font-mono text-slate-400">{p.code}</span>
                                    {inherited && state === 'inherit' && (
                                      <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[9px] font-bold">
                                        via role
                                      </span>
                                    )}
                                  </div>
                                  {p.description && (
                                    <p className="text-[10px] text-slate-400 truncate">{p.description}</p>
                                  )}
                                </div>
                                <div className="flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => setOverrideState(p.code, 'inherit')}
                                    className={`px-2 py-1 text-[10px] font-bold transition ${
                                      state === 'inherit'
                                        ? 'bg-slate-800 dark:bg-slate-600 text-white'
                                        : 'bg-white dark:bg-slate-800 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-700'
                                    }`}
                                  >
                                    Inherit
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setOverrideState(p.code, 'allow')}
                                    className={`px-2 py-1 text-[10px] font-bold flex items-center gap-0.5 transition ${
                                      state === 'allow'
                                        ? 'bg-emerald-600 text-white'
                                        : 'bg-white dark:bg-slate-800 text-slate-500 hover:bg-emerald-50 dark:hover:bg-emerald-900/20'
                                    }`}
                                  >
                                    <Check size={10} /> Allow
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setOverrideState(p.code, 'deny')}
                                    className={`px-2 py-1 text-[10px] font-bold flex items-center gap-0.5 transition ${
                                      state === 'deny'
                                        ? 'bg-rose-600 text-white'
                                        : 'bg-white dark:bg-slate-800 text-slate-500 hover:bg-rose-50 dark:hover:bg-rose-900/20'
                                    }`}
                                  >
                                    <Ban size={10} /> Deny
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activeTab === 'modules' && (
                <div className="space-y-5">
                  <div>
                    <h4 className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                      Explicit Portal Tab Access (Cross-Department Grants)
                    </h4>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                      {DEPARTMENTS.map((dept) => {
                        const tabId = dept.id === 'fnb' ? 'f&b' : dept.id === 'engineering' ? 'maintenance' : dept.id;
                        const active = allowedTabs.includes(tabId) || allowedTabs.includes(dept.id);
                        return (
                          <button
                            key={dept.id}
                            type="button"
                            onClick={() => toggleAllowedTab(tabId)}
                            className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold transition text-left ${
                              active
                                ? 'bg-indigo-50 dark:bg-indigo-500/15 border-indigo-300 dark:border-indigo-500/40 text-indigo-700 dark:text-indigo-300'
                                : 'bg-slate-50 dark:bg-slate-900/40 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            <span>{dept.icon}</span>
                            <span className="truncate">{dept.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <h4 className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                      Module Read / Edit Overrides
                    </h4>
                    <ModuleAccessSelector
                      moduleAccess={moduleAccess}
                      onChange={handleModuleAccessChange}
                      department={user.department || undefined}
                      registry={registry}
                    />
                  </div>

                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 space-y-4">
                    <h4 className="text-xs font-black uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                      <Building2 size={14} /> Data &amp; Property Boundaries
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1.5">Primary Assigned Property</label>
                        <select
                          value={propertyId}
                          onChange={(e) => setPropertyId(e.target.value)}
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white outline-none"
                        >
                          <option value="">All / Unassigned</option>
                          {properties.map((p: any) => (
                            <option key={p.id} value={p.id}>{p.property_name}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1.5">Property Access Scope</label>
                        <select
                          value={propertyAccess}
                          onChange={(e) => setPropertyAccess(e.target.value as any)}
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white outline-none"
                        >
                          <option value="Single">Single Property</option>
                          <option value="Multiple">Multiple Properties</option>
                          <option value="Corporate">Corporate / Enterprise-Wide</option>
                        </select>
                      </div>
                    </div>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allowAllDepartments}
                        onChange={(e) => setAllowAllDepartments(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 text-indigo-600"
                      />
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Allow cross-department data access</span>
                    </label>
                    {!allowAllDepartments && (
                      <div>
                        <p className="text-[10px] font-bold uppercase text-slate-400 mb-1.5">Allowed Data Departments</p>
                        <div className="flex flex-wrap gap-1.5">
                          {DEPARTMENTS.map((d) => {
                            const selected = allowedDepartments.includes(d.id);
                            return (
                              <button
                                key={d.id}
                                type="button"
                                onClick={() => toggleAllowedDept(d.id)}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                                  selected
                                    ? 'bg-indigo-600 text-white border-indigo-600'
                                    : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {d.icon} {d.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'roles' && (
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <select
                      value={selectedNewRoleId}
                      onChange={(e) => setSelectedNewRoleId(e.target.value)}
                      className="flex-1 px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white outline-none"
                    >
                      <option value="">Select an additional role to assign...</option>
                      {allRoles
                        .filter((r) => !assignedRoles.some((ar: any) => ar.roleId === r.id))
                        .map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.displayName || r.name} ({r.isSystem ? 'System' : 'Custom'}{r.department ? ` · ${r.department}` : ''})
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      disabled={!selectedNewRoleId || saving}
                      onClick={handleAssignRole}
                      className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 transition"
                    >
                      <Plus size={14} /> Assign Role
                    </button>
                  </div>

                  <div className="space-y-2">
                    {assignedRoles.length === 0 ? (
                      <div className="p-6 text-center rounded-xl border border-dashed border-slate-200 dark:border-slate-700 text-xs text-slate-400">
                        No secondary roles assigned in <code className="font-mono">user_roles</code>. Assign additional roles above to combine permissions across departments.
                      </div>
                    ) : (
                      assignedRoles.map((ar: any) => (
                        <div
                          key={ar.roleId}
                          className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-slate-900 dark:text-white">{ar.displayName}</span>
                              <span className="text-[10px] font-mono text-slate-400">{ar.name}</span>
                              <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                                ar.isSystem ? 'bg-amber-100 text-amber-700' : 'bg-violet-100 text-violet-700'
                              }`}>
                                {ar.isSystem ? 'System' : 'Custom'}
                              </span>
                            </div>
                            {ar.department && (
                              <p className="text-[10px] text-slate-400 mt-0.5">Department: {ar.department}</p>
                            )}
                          </div>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleRemoveRole(ar.roleId)}
                            className="p-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-500/10 text-rose-600 transition"
                            title="Remove role assignment"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-gray-100 dark:border-slate-700 flex items-center justify-between gap-3 shrink-0 bg-slate-50/50 dark:bg-slate-900/40">
          <span className="text-[11px] text-slate-400">
            Changes take effect immediately and are recorded in Audit Logs.
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition"
            >
              Close
            </button>
            {(activeTab === 'overrides' || activeTab === 'modules') && (
              <button
                type="button"
                disabled={saving || loading}
                onClick={handleSavePermissions}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold shadow-sm transition"
              >
                {saving ? 'Saving...' : 'Save Permissions'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
