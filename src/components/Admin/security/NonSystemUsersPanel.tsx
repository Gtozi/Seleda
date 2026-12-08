import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Users, UserCheck, UserPlus, Shield, Lock, Search, RefreshCw,
  CheckCircle2, AlertTriangle, X, KeyRound, LogOut, Unlock,
  Building2, DoorOpen, Link2, Sparkles,
} from 'lucide-react';
import StatCard from '../../FrontOffice/StatCard';
import { PageHeader, SectionCard, Badge } from '../../FrontOffice/ui';
import { button } from '../../FrontOffice/brandTheme';
import { DEPARTMENTS } from '../../Shared/PermissionChecklist';
import { asArray, asObject, toText } from '../shared/apiSafety';

type SubSection = 'employees' | 'guests' | 'external';

const ACCESS_TYPES = [
  'Contractor Access',
  'Temporary Access',
  'Guest Access',
  'Emergency Access',
  'Employee Access',
] as const;

const ZONES = [
  'All Public Areas',
  'Guest Floors',
  'Security Office',
  'Maintenance Area',
  'Server Room',
  'Loading Dock',
  'Pool Area',
  'Garden',
];

const SCHEDULES = [
  { value: '24-7', label: '24/7 Access' },
  { value: 'business', label: 'Business Hours Only' },
  { value: 'dayshift', label: 'Day Shift (6AM-6PM)' },
  { value: 'nightshift', label: 'Night Shift (6PM-6AM)' },
];

export default function NonSystemUsersPanel({ onProvisioned }: { onProvisioned?: () => Promise<void> | void }) {
  const [subSection, setSubSection] = useState<SubSection>('employees');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notification, setNotification] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const [employees, setEmployees] = useState<any[]>([]);
  const [guests, setGuests] = useState<any[]>([]);
  const [accessGrants, setAccessGrants] = useState<any[]>([]);
  const [contractors, setContractors] = useState<any[]>([]);
  const [properties, setProperties] = useState<any[]>([]);
  const [guestCapMeta, setGuestCapMeta] = useState<any[]>([]);
  const [allRoles, setAllRoles] = useState<any[]>([]);
  const [systemUsers, setSystemUsers] = useState<any[]>([]);

  // Filters
  const [search, setSearch] = useState('');
  const [empFilter, setEmpFilter] = useState<'unprovisioned' | 'all'>('unprovisioned');
  const [empDept, setEmpDept] = useState('all');
  const [guestFilter, setGuestFilter] = useState<'all' | 'active' | 'suspended' | 'sessions'>('all');
  const [grantFilter, setGrantFilter] = useState<'all' | 'Active' | 'Suspended' | 'Revoked'>('all');

  // Modals
  const [provisionTarget, setProvisionTarget] = useState<any | null>(null);
  const [provisionForm, setProvisionForm] = useState({
    email: '',
    role: 'member',
    customRoleId: '',
    department: '',
    propertyId: '',
    password: '',
    forcePasswordChange: true,
  });

  const [linkTarget, setLinkTarget] = useState<any | null>(null);
  const [linkUserId, setLinkUserId] = useState('');

  const [guestPermTarget, setGuestPermTarget] = useState<any | null>(null);
  const [guestPermForm, setGuestPermForm] = useState<{
    enabled: boolean;
    blockedReason: string;
    permissions: Record<string, boolean>;
  }>({ enabled: true, blockedReason: '', permissions: {} });

  const [showNewGrantModal, setShowNewGrantModal] = useState(false);
  const [grantForm, setGrantForm] = useState({
    userName: '',
    userRef: '',
    accessType: 'Contractor Access',
    role: '',
    propertyId: '',
    zones: [] as string[],
    schedule: 'business',
    validUntil: '',
  });

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    try {
      const [ovRes, rolesRes, usersRes] = await Promise.all([
        fetch('/api/admin/non-system-users/overview', { credentials: 'include' }),
        fetch('/api/admin/roles', { credentials: 'include' }),
        fetch('/api/admin/users', { credentials: 'include' }),
      ]);
      if (ovRes.ok) {
        const data = await ovRes.json().catch(() => ({}));
        setEmployees(asArray(data.employees));
        setGuests(asArray(data.guests));
        setAccessGrants(asArray(data.accessGrants));
        setContractors(asArray(data.contractors));
        setProperties(asArray(data.properties));
        setGuestCapMeta(asArray(data.guestCapabilityMeta));
      } else {
        const err = await ovRes.json().catch(() => ({}));
        setNotification({ type: 'error', message: toText(err.error) || 'Failed to load non-system users' });
      }
      if (rolesRes.ok) {
        const rj = await rolesRes.json().catch(() => ({}));
        setAllRoles(asArray(rj.roles));
      }
      if (usersRes.ok) {
        const uj = await usersRes.json().catch(() => ({}));
        setSystemUsers(asArray(uj.users));
      }
    } catch {
      setNotification({ type: 'error', message: 'Network error loading non-system users' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  const unprovisionedCount = useMemo(() => employees.filter((e) => !e.hasSystemAccess).length, [employees]);
  const suspendedGuestCount = useMemo(() => guests.filter((g) => !g.portalAccess?.enabled).length, [guests]);
  const activeGuestSessions = useMemo(() => guests.reduce((sum, g) => sum + (Number(g.activeSessionCount) || 0), 0), [guests]);
  const activeExternalGrants = useMemo(() => accessGrants.filter((g) => g.status === 'Active' && g.access_type !== 'Employee Access').length, [accessGrants]);

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((e) => {
      if (empFilter === 'unprovisioned' && e.hasSystemAccess) return false;
      if (empDept !== 'all' && String(e.department || '').toLowerCase() !== empDept.toLowerCase()) return false;
      if (!q) return true;
      return (
        toText(e.name).toLowerCase().includes(q) ||
        toText(e.email).toLowerCase().includes(q) ||
        toText(e.position).toLowerCase().includes(q) ||
        toText(e.department).toLowerCase().includes(q)
      );
    });
  }, [employees, empFilter, empDept, search]);

  const filteredGuests = useMemo(() => {
    const q = search.trim().toLowerCase();
    return guests.filter((g) => {
      if (guestFilter === 'active' && !g.portalAccess?.enabled) return false;
      if (guestFilter === 'suspended' && g.portalAccess?.enabled !== false) return false;
      if (guestFilter === 'sessions' && !(g.activeSessionCount > 0)) return false;
      if (!q) return true;
      return (
        toText(g.name).toLowerCase().includes(q) ||
        toText(g.email).toLowerCase().includes(q) ||
        toText(g.phone).toLowerCase().includes(q)
      );
    });
  }, [guests, guestFilter, search]);

  const filteredGrants = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accessGrants.filter((g) => {
      if (grantFilter !== 'all' && g.status !== grantFilter) return false;
      if (!q) return true;
      return (
        toText(g.user_name).toLowerCase().includes(q) ||
        toText(g.user_ref).toLowerCase().includes(q) ||
        toText(g.access_type).toLowerCase().includes(q) ||
        toText(g.role).toLowerCase().includes(q)
      );
    });
  }, [accessGrants, grantFilter, search]);

  const openProvisionModal = (emp: any) => {
    setProvisionTarget(emp);
    const deptMatch = DEPARTMENTS.find(
      (d) => d.id.toLowerCase() === toText(emp.department).toLowerCase() ||
        d.label.toLowerCase() === toText(emp.department).toLowerCase()
    );
    setProvisionForm({
      email: toText(emp.email),
      role: 'member',
      customRoleId: '',
      department: deptMatch?.id || '',
      propertyId: toText(emp.propertyId),
      password: '',
      forcePasswordChange: true,
    });
  };

  const handleProvisionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!provisionTarget) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/non-system-users/employees/${provisionTarget.id}/provision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          email: provisionForm.email,
          role: provisionForm.role.startsWith('custom_') ? 'custom' : provisionForm.role,
          customRoleId: provisionForm.customRoleId || null,
          department: provisionForm.department || undefined,
          propertyId: provisionForm.propertyId || undefined,
          password: provisionForm.password || undefined,
          forcePasswordChange: provisionForm.forcePasswordChange,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotification({ type: 'error', message: toText(json.error) || 'Failed to provision system access' });
        return;
      }
      if (json.temporaryPassword) {
        alert(`System account provisioned for ${provisionTarget.name}.\nTemporary password: ${json.temporaryPassword}`);
      }
      setNotification({ type: 'success', message: `System access granted to ${provisionTarget.name}` });
      setProvisionTarget(null);
      await fetchOverview();
      await onProvisioned?.();
    } catch {
      setNotification({ type: 'error', message: 'Network error provisioning account' });
    } finally {
      setSaving(false);
    }
  };

  const handleLinkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkTarget || !linkUserId) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/non-system-users/employees/${linkTarget.id}/link`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ userId: linkUserId }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotification({ type: 'error', message: toText(json.error) || 'Failed to link employee' });
        return;
      }
      setNotification({ type: 'success', message: `Linked ${linkTarget.name} to system account` });
      setLinkTarget(null);
      setLinkUserId('');
      await fetchOverview();
      await onProvisioned?.();
    } catch {
      setNotification({ type: 'error', message: 'Network error linking employee' });
    } finally {
      setSaving(false);
    }
  };

  const openGuestPermModal = (guest: any) => {
    setGuestPermTarget(guest);
    const pa = asObject(guest.portalAccess);
    setGuestPermForm({
      enabled: pa.enabled !== false,
      blockedReason: toText(pa.blockedReason),
      permissions: { ...asObject(pa.permissions) },
    });
  };

  const handleSaveGuestAccess = async () => {
    if (!guestPermTarget) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/non-system-users/guests/${guestPermTarget.id}/access`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(guestPermForm),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotification({ type: 'error', message: toText(json.error) || 'Failed to update guest portal permissions' });
        return;
      }
      setNotification({ type: 'success', message: `Updated guest portal permissions for ${guestPermTarget.name}` });
      setGuestPermTarget(null);
      await fetchOverview();
    } catch {
      setNotification({ type: 'error', message: 'Network error updating guest access' });
    } finally {
      setSaving(false);
    }
  };

  const handleRevokeGuestSessions = async (guest: any) => {
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/non-system-users/guests/${guest.id}/revoke-sessions`, {
        method: 'POST',
        credentials: 'include',
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setNotification({ type: 'error', message: toText(json.error) || 'Failed to revoke guest sessions' });
        return;
      }
      setNotification({ type: 'success', message: `Revoked active sessions for ${guest.name}` });
      await fetchOverview();
    } catch {
      setNotification({ type: 'error', message: 'Network error revoking sessions' });
    } finally {
      setSaving(false);
    }
  };

  const handleResetGuestPassword = async (guest: any) => {
    if (!confirm(`Reset Guest Portal password for ${guest.name}? They will need to use their Guest ID (${guest.id}) to sign in and set a new password.`)) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/non-system-users/guests/${guest.id}/reset-password`, {
        method: 'POST',
        credentials: 'include',
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setNotification({ type: 'error', message: toText(json.error) || 'Failed to reset password' });
        return;
      }
      setNotification({ type: 'success', message: `Reset portal password for ${guest.name} (bootstrap ID: ${guest.id})` });
      await fetchOverview();
    } catch {
      setNotification({ type: 'error', message: 'Network error resetting password' });
    } finally {
      setSaving(false);
    }
  };

  const handleGrantStatusChange = async (grantId: string, nextStatus: 'Active' | 'Suspended' | 'Revoked') => {
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/non-system-users/access-grants/${grantId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setNotification({ type: 'error', message: toText(json.error) || 'Failed to update access grant' });
        return;
      }
      setNotification({ type: 'success', message: `Access grant updated to ${nextStatus}` });
      await fetchOverview();
    } catch {
      setNotification({ type: 'error', message: 'Network error updating access grant' });
    } finally {
      setSaving(false);
    }
  };

  const handleCreateGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/admin/non-system-users/access-grants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(grantForm),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotification({ type: 'error', message: toText(json.error) || 'Failed to create access grant' });
        return;
      }
      setNotification({ type: 'success', message: `Created external access grant for ${grantForm.userName}` });
      setShowNewGrantModal(false);
      setGrantForm({ userName: '', userRef: '', accessType: 'Contractor Access', role: '', propertyId: '', zones: [], schedule: 'business', validUntil: '' });
      await fetchOverview();
    } catch {
      setNotification({ type: 'error', message: 'Network error creating access grant' });
    } finally {
      setSaving(false);
    }
  };

  const systemRoles = allRoles.filter((r) => r.source === 'server' || r.isSystem);
  const customRoles = allRoles.filter((r) => r.source === 'custom' && !r.isSystem);

  return (
    <div className="space-y-6 animate-fade-in pt-4">
      {notification && (
        <div className={`p-4 rounded-xl text-xs font-bold flex items-center justify-between gap-2 ${
          notification.type === 'success'
            ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-100 dark:border-emerald-500/20'
            : 'bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-100 dark:border-rose-500/20'
        }`}>
          <div className="flex items-center gap-2">
            {notification.type === 'success' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
            {notification.message}
          </div>
          <button onClick={() => setNotification(null)} className="opacity-60 hover:opacity-100"><X size={14} /></button>
        </div>
      )}

      <PageHeader
        title="Non-System Users & External Access"
        subtitle="Control permissions for HR staff without ERP logins, Guest Portal users, and contractors/external access subjects"
        icon={UserCheck}
        actions={
          <div className="flex items-center gap-2">
            <button onClick={fetchOverview} disabled={loading} className={button.secondary}>
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> Refresh
            </button>
            {subSection === 'external' && (
              <button onClick={() => setShowNewGrantModal(true)} className={button.primary}>
                <UserPlus size={15} /> Grant External Access
              </button>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard title="Staff Without Login" value={unprovisionedCount} icon={Users} tone="warning" />
        <StatCard title="Guest Portal Users" value={guests.length} icon={Shield} tone="accent" />
        <StatCard title="Active Guest Sessions" value={activeGuestSessions} icon={Lock} tone="info" />
        <StatCard title="External Access Grants" value={activeExternalGrants} icon={DoorOpen} tone="success" />
      </div>

      {/* Sub-section Switcher + Search */}
      <SectionCard pad="sm">
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
          <div className="flex gap-2 flex-wrap">
            {[
              { id: 'employees', label: `Unprovisioned Staff (${unprovisionedCount})`, icon: <Users size={13} /> },
              { id: 'guests', label: `Guest Portal Users (${guests.length})`, icon: <Shield size={13} /> },
              { id: 'external', label: `Contractors & Physical Access (${accessGrants.length})`, icon: <DoorOpen size={13} /> },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setSubSection(tab.id as SubSection)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                  subSection === tab.id
                    ? 'bg-slate-950 dark:bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {tab.icon} {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full lg:w-72">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, email, phone, or role..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-gray-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-gray-900 dark:text-white outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
        </div>
      </SectionCard>

      {/* 1. HR Employees Without System Access */}
      {subSection === 'employees' && (
        <SectionCard
          title="HR Workforce & System Access Provisioning"
          subtitle={`${filteredEmployees.length} employee${filteredEmployees.length !== 1 ? 's' : ''}`}
          icon={Users}
          tone="warning"
          pad="none"
          actions={
            <div className="flex items-center gap-2 flex-wrap">
              <select
                value={empFilter}
                onChange={(e) => setEmpFilter(e.target.value as any)}
                className="px-2.5 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-800 dark:text-white outline-none"
              >
                <option value="unprovisioned">Without System Login Only</option>
                <option value="all">All HR Employees</option>
              </select>
              <select
                value={empDept}
                onChange={(e) => setEmpDept(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-800 dark:text-white outline-none"
              >
                <option value="all">All Departments</option>
                {Array.from(new Set(employees.map((e) => e.department).filter(Boolean))).map((d: any) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-900/40 border-b border-gray-200 dark:border-slate-700 text-xs font-bold text-gray-500 uppercase tracking-wider">
                  <th className="text-left px-4 py-3">Employee</th>
                  <th className="text-left px-4 py-3">Department / Position</th>
                  <th className="text-left px-4 py-3 hidden md:table-cell">Contact</th>
                  <th className="text-left px-4 py-3">HR Status</th>
                  <th className="text-left px-4 py-3">System Access</th>
                  <th className="text-right px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-slate-700">
                {filteredEmployees.map((emp) => (
                  <tr key={emp.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30 transition">
                    <td className="px-4 py-3">
                      <div className="font-bold text-gray-900 dark:text-white text-xs">{emp.name}</div>
                      <div className="text-[11px] text-gray-400 font-mono">{emp.employeeNumber || emp.id}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-xs font-semibold text-gray-700 dark:text-gray-200">{emp.department || '—'}</div>
                      <div className="text-[11px] text-gray-400">{emp.position || 'Staff'}</div>
                    </td>
                    <td className="px-4 py-3 hidden md:table-cell text-xs text-gray-500 dark:text-gray-400">
                      <div>{emp.email || <span className="italic text-gray-400">No email</span>}</div>
                      {emp.phone && <div className="text-[11px]">{emp.phone}</div>}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={emp.status === 'Active' ? 'success' : 'neutral'}>{emp.status}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      {emp.hasSystemAccess ? (
                        <div>
                          <Badge tone="info">Provisioned</Badge>
                          <div className="text-[10px] text-gray-400 mt-0.5 font-mono">
                            {emp.linkedSystemUser?.roleDescription || emp.linkedSystemUser?.role}
                          </div>
                        </div>
                      ) : (
                        <Badge tone="warning">Non-System Staff</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {!emp.hasSystemAccess && (
                        <div className="flex justify-end gap-1.5">
                          <button
                            onClick={() => openProvisionModal(emp)}
                            className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold inline-flex items-center gap-1 transition"
                          >
                            <UserPlus size={12} /> Grant Access
                          </button>
                          <button
                            onClick={() => { setLinkTarget(emp); setLinkUserId(''); }}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-[11px] font-bold inline-flex items-center gap-1 transition"
                            title="Link to an existing system user"
                          >
                            <Link2 size={12} /> Link
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
                {filteredEmployees.length === 0 && (
                  <tr>
                    <td colSpan={6} className="text-center py-12 text-xs text-slate-400">
                      {loading ? 'Loading employees...' : 'No matching employees found.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}

      {/* 2. Guest Portal Users */}
      {subSection === 'guests' && (
        <SectionCard
          title="Guest Portal Access & Capability Controls"
          subtitle={`${filteredGuests.length} guest${filteredGuests.length !== 1 ? 's' : ''} · ${suspendedGuestCount} suspended`}
          icon={Shield}
          tone="accent"
          pad="none"
          actions={
            <select
              value={guestFilter}
              onChange={(e) => setGuestFilter(e.target.value as any)}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-800 dark:text-white outline-none"
            >
              <option value="all">All Guests</option>
              <option value="active">Portal Enabled</option>
              <option value="suspended">Portal Suspended</option>
              <option value="sessions">With Active Sessions</option>
            </select>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-900/40 border-b border-gray-200 dark:border-slate-700 text-xs font-bold text-gray-500 uppercase tracking-wider">
                  <th className="text-left px-4 py-3">Guest</th>
                  <th className="text-left px-4 py-3 hidden md:table-cell">Contact</th>
                  <th className="text-left px-4 py-3">Tier / Password</th>
                  <th className="text-left px-4 py-3">Portal Access</th>
                  <th className="text-left px-4 py-3">Capabilities</th>
                  <th className="text-right px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-slate-700">
                {filteredGuests.map((guest) => {
                  const pa = guest.portalAccess || { enabled: true, permissions: {} };
                  const perms = Object.values(pa.permissions || {});
                  const enabledCaps = perms.filter(Boolean).length;
                  return (
                    <tr key={guest.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30 transition">
                      <td className="px-4 py-3">
                        <div className="font-bold text-gray-900 dark:text-white text-xs">{guest.name}</div>
                        <div className="text-[11px] text-gray-400 font-mono">ID: {guest.id}</div>
                      </td>
                      <td className="px-4 py-3 hidden md:table-cell text-xs text-gray-500 dark:text-gray-400">
                        <div>{guest.email || '—'}</div>
                        <div className="text-[11px]">{guest.phone || ''}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <Badge tone={guest.status === 'VIP' ? 'warning' : 'neutral'}>{guest.status}</Badge>
                          <span className="text-[10px] font-mono text-gray-400">
                            {guest.hasCustomPassword ? (guest.forcePasswordChange ? 'Reset Due' : 'Password Set') : 'Bootstrap ID'}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {pa.enabled ? (
                          <Badge tone="success">Active</Badge>
                        ) : (
                          <Badge tone="danger">Suspended</Badge>
                        )}
                        {guest.activeSessionCount > 0 && (
                          <span className="ml-1.5 text-[10px] font-bold text-indigo-600 dark:text-indigo-400">
                            {guest.activeSessionCount} live
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-600 dark:text-gray-300">
                        <span className="font-bold">{enabledCaps}/{perms.length || 10}</span> allowed
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex justify-end gap-1.5">
                          <button
                            onClick={() => openGuestPermModal(guest)}
                            className="px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold inline-flex items-center gap-1 transition"
                          >
                            <Shield size={12} /> Permissions
                          </button>
                          {guest.activeSessionCount > 0 && (
                            <button
                              onClick={() => handleRevokeGuestSessions(guest)}
                              className="p-1.5 rounded-lg hover:bg-amber-50 dark:hover:bg-amber-900/20 text-amber-600 transition"
                              title="Revoke active guest sessions"
                            >
                              <LogOut size={14} />
                            </button>
                          )}
                          <button
                            onClick={() => handleResetGuestPassword(guest)}
                            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-500 transition"
                            title="Reset portal password"
                          >
                            <KeyRound size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredGuests.length === 0 && (
                  <tr>
                    <td colSpan={6} className="text-center py-12 text-xs text-slate-400">
                      {loading ? 'Loading guests...' : 'No matching guest accounts found.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}

      {/* 3. External / Contractors / Physical Access */}
      {subSection === 'external' && (
        <div className="space-y-4">
          <SectionCard
            title="Contractors, Visitors & Non-System Physical Access Grants"
            subtitle={`${filteredGrants.length} access grant${filteredGrants.length !== 1 ? 's' : ''}`}
            icon={DoorOpen}
            tone="success"
            pad="none"
            actions={
              <select
                value={grantFilter}
                onChange={(e) => setGrantFilter(e.target.value as any)}
                className="px-2.5 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-800 dark:text-white outline-none"
              >
                <option value="all">All Statuses</option>
                <option value="Active">Active</option>
                <option value="Suspended">Suspended</option>
                <option value="Revoked">Revoked</option>
              </select>
            }
          >
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-900/40 border-b border-gray-200 dark:border-slate-700 text-xs font-bold text-gray-500 uppercase tracking-wider">
                    <th className="text-left px-4 py-3">Subject</th>
                    <th className="text-left px-4 py-3">Access Type</th>
                    <th className="text-left px-4 py-3">Authorized Zones</th>
                    <th className="text-left px-4 py-3 hidden md:table-cell">Schedule</th>
                    <th className="text-left px-4 py-3">Status</th>
                    <th className="text-right px-4 py-3">Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-slate-700">
                  {filteredGrants.map((g) => (
                    <tr key={g.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30 transition">
                      <td className="px-4 py-3">
                        <div className="font-bold text-gray-900 dark:text-white text-xs">{g.user_name}</div>
                        <div className="text-[11px] text-gray-400 font-mono">{g.user_ref || g.role || g.id}</div>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={g.access_type === 'Contractor Access' ? 'warning' : g.access_type === 'Emergency Access' ? 'danger' : 'info'}>
                          {g.access_type}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {asArray(g.zones).slice(0, 3).map((z: string) => (
                            <span key={z} className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                              {z}
                            </span>
                          ))}
                          {asArray(g.zones).length > 3 && (
                            <span className="text-[10px] text-slate-400">+{asArray(g.zones).length - 3}</span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 hidden md:table-cell text-xs text-gray-500">{g.schedule}</td>
                      <td className="px-4 py-3">
                        <Badge tone={g.status === 'Active' ? 'success' : g.status === 'Suspended' ? 'warning' : 'danger'}>
                          {g.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex justify-end gap-1.5">
                          {g.status === 'Active' ? (
                            <button
                              disabled={saving}
                              onClick={() => handleGrantStatusChange(g.id, 'Suspended')}
                              className="px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-700 text-[11px] font-bold"
                            >
                              Suspend
                            </button>
                          ) : (
                            <button
                              disabled={saving}
                              onClick={() => handleGrantStatusChange(g.id, 'Active')}
                              className="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-bold inline-flex items-center gap-1"
                            >
                              <Unlock size={11} /> Activate
                            </button>
                          )}
                          {g.status !== 'Revoked' && (
                            <button
                              disabled={saving}
                              onClick={() => handleGrantStatusChange(g.id, 'Revoked')}
                              className="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold"
                            >
                              Revoke
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {filteredGrants.length === 0 && (
                    <tr>
                      <td colSpan={6} className="text-center py-10 text-xs text-slate-400">
                        No external access grants found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>

          {contractors.length > 0 && (
            <SectionCard title="Registered Transport Contractors" subtitle={`${contractors.length} external vendor${contractors.length !== 1 ? 's' : ''}`} icon={Building2} tone="info" pad="none">
              <div className="divide-y divide-gray-100 dark:divide-slate-700">
                {contractors.map((c: any) => (
                  <div key={c.id} className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <span className="font-bold text-gray-900 dark:text-white">{c.name || c.company_name}</span>
                      <span className="ml-2 text-gray-400">{c.contact_person || c.email || c.phone || ''}</span>
                    </div>
                    <Badge tone={c.status === 'Active' ? 'success' : 'neutral'}>{c.status || 'Active'}</Badge>
                  </div>
                ))}
              </div>
            </SectionCard>
          )}
        </div>
      )}

      {/* Modal: Provision System Account from HR Employee */}
      {provisionTarget && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => setProvisionTarget(null)}>
          <div className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="px-6 py-4 border-b border-gray-100 dark:border-slate-700 flex justify-between items-center">
              <div className="flex items-center gap-2">
                <Sparkles size={16} className="text-indigo-600" />
                <h3 className="text-sm font-black text-gray-900 dark:text-white">Grant System Access — {provisionTarget.name}</h3>
              </div>
              <button onClick={() => setProvisionTarget(null)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700"><X size={16} /></button>
            </div>
            <form onSubmit={handleProvisionSubmit} className="p-6 space-y-4">
              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-400 font-black mb-1.5">Login Email</label>
                <input
                  type="email"
                  required
                  value={provisionForm.email}
                  onChange={(e) => setProvisionForm({ ...provisionForm, email: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white outline-none"
                  placeholder="employee@hotel.com"
                />
              </div>
              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-400 font-black mb-1.5">Assign Role</label>
                <select
                  value={provisionForm.customRoleId ? `custom_${provisionForm.customRoleId}` : provisionForm.role}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v.startsWith('custom_')) {
                      setProvisionForm({ ...provisionForm, customRoleId: v.replace('custom_', ''), role: v });
                    } else {
                      setProvisionForm({ ...provisionForm, customRoleId: '', role: v });
                    }
                  }}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white outline-none"
                >
                  <option value="member">Member (Minimal / Custom)</option>
                  {systemRoles.map((r) => (
                    <option key={r.id} value={r.name}>{r.displayName || r.name} (System)</option>
                  ))}
                  {customRoles.map((r) => (
                    <option key={r.id} value={`custom_${r.id}`}>{r.displayName || r.name} (Custom)</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-mono uppercase text-slate-400 font-black mb-1.5">Department</label>
                  <select
                    value={provisionForm.department}
                    onChange={(e) => setProvisionForm({ ...provisionForm, department: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white outline-none"
                  >
                    <option value="">General</option>
                    {DEPARTMENTS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-mono uppercase text-slate-400 font-black mb-1.5">Property</label>
                  <select
                    value={provisionForm.propertyId}
                    onChange={(e) => setProvisionForm({ ...provisionForm, propertyId: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white outline-none"
                  >
                    <option value="">Default</option>
                    {properties.map((p) => <option key={p.id} value={p.id}>{p.property_name}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-400 font-black mb-1.5">
                  Initial Password (leave blank to auto-generate)
                </label>
                <input
                  type="password"
                  value={provisionForm.password}
                  onChange={(e) => setProvisionForm({ ...provisionForm, password: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white outline-none"
                  placeholder="Optional — auto-generates one-time password"
                />
              </div>
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setProvisionTarget(null)} className="flex-1 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300">Cancel</button>
                <button type="submit" disabled={saving} className="flex-1 py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 disabled:opacity-50">
                  {saving ? 'Provisioning...' : 'Create & Link Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Link HR Employee to Existing System Account */}
      {linkTarget && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => setLinkTarget(null)}>
          <div className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="px-6 py-4 border-b border-gray-100 dark:border-slate-700 flex justify-between items-center">
              <h3 className="text-sm font-black text-gray-900 dark:text-white">Link {linkTarget.name} to System User</h3>
              <button onClick={() => setLinkTarget(null)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700"><X size={16} /></button>
            </div>
            <form onSubmit={handleLinkSubmit} className="p-6 space-y-4">
              <select
                required
                value={linkUserId}
                onChange={(e) => setLinkUserId(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white outline-none"
              >
                <option value="">Select system user...</option>
                {systemUsers.map((u) => (
                  <option key={u.id} value={u.id}>{u.name} ({u.email}) — {u.role}</option>
                ))}
              </select>
              <div className="flex gap-2">
                <button type="button" onClick={() => setLinkTarget(null)} className="flex-1 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold">Cancel</button>
                <button type="submit" disabled={saving || !linkUserId} className="flex-1 py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-bold disabled:opacity-50">
                  {saving ? 'Linking...' : 'Link Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Guest Portal Permissions */}
      {guestPermTarget && (
        <div className="fixed inset-0 bg-black/55 flex items-center justify-center z-50 p-4" onClick={() => setGuestPermTarget(null)}>
          <div className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-2xl w-full max-w-2xl shadow-2xl max-h-[90vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="px-6 py-4 border-b border-gray-100 dark:border-slate-700 flex justify-between items-center">
              <div>
                <h3 className="text-sm font-black text-gray-900 dark:text-white">Guest Portal Permissions — {guestPermTarget.name}</h3>
                <p className="text-[11px] text-slate-400">Controls both Guest Portal logins and booking bearer links</p>
              </div>
              <button onClick={() => setGuestPermTarget(null)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700"><X size={16} /></button>
            </div>
            <div className="p-6 space-y-5 overflow-y-auto flex-1">
              <div className={`p-4 rounded-xl border flex items-center justify-between gap-4 ${
                guestPermForm.enabled
                  ? 'bg-emerald-50/70 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/20'
                  : 'bg-rose-50/70 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/20'
              }`}>
                <div>
                  <p className="text-xs font-black text-gray-900 dark:text-white">
                    Portal Access: {guestPermForm.enabled ? 'Enabled' : 'Suspended'}
                  </p>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400">
                    Suspending immediately revokes active guest sessions and blocks all Guest Portal endpoints.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setGuestPermForm((f) => ({ ...f, enabled: !f.enabled }))}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold text-white transition ${
                    guestPermForm.enabled ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  {guestPermForm.enabled ? 'Enabled (Click to Suspend)' : 'Suspended (Click to Enable)'}
                </button>
              </div>

              {!guestPermForm.enabled && (
                <div>
                  <label className="block text-[10px] font-mono uppercase text-slate-400 font-black mb-1.5">Suspension Reason (shown to guest)</label>
                  <input
                    type="text"
                    value={guestPermForm.blockedReason}
                    onChange={(e) => setGuestPermForm((f) => ({ ...f, blockedReason: e.target.value }))}
                    placeholder="e.g. Please visit Front Desk for verification"
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white outline-none"
                  />
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-[10px] font-mono uppercase text-slate-400 font-black">Granular Guest Capabilities</label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const next: Record<string, boolean> = {};
                        guestCapMeta.forEach((m) => { next[m.key] = true; });
                        setGuestPermForm((f) => ({ ...f, permissions: next }));
                      }}
                      className="text-[10px] font-bold text-indigo-600 hover:underline"
                    >
                      Enable All
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next: Record<string, boolean> = {};
                        guestCapMeta.forEach((m) => { next[m.key] = false; });
                        setGuestPermForm((f) => ({ ...f, permissions: next }));
                      }}
                      className="text-[10px] font-bold text-rose-600 hover:underline"
                    >
                      Restrict All (View Only)
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {guestCapMeta.map((cap) => {
                    const checked = guestPermForm.permissions[cap.key] !== false;
                    return (
                      <label
                        key={cap.key}
                        className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition ${
                          checked
                            ? 'bg-indigo-50/50 dark:bg-indigo-500/10 border-indigo-200 dark:border-indigo-500/30'
                            : 'bg-slate-50 dark:bg-slate-900/40 border-slate-200 dark:border-slate-700 opacity-75'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => setGuestPermForm((f) => ({
                            ...f,
                            permissions: { ...f.permissions, [cap.key]: e.target.checked },
                          }))}
                          className="mt-0.5 w-4 h-4 rounded border-slate-300 text-indigo-600"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-800 dark:text-white">{cap.label}</div>
                          <div className="text-[10px] text-slate-400">{cap.description}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
            <div className="px-6 py-4 border-t border-gray-100 dark:border-slate-700 flex justify-end gap-2 bg-slate-50/50 dark:bg-slate-900/40">
              <button type="button" onClick={() => setGuestPermTarget(null)} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold">Cancel</button>
              <button type="button" disabled={saving} onClick={handleSaveGuestAccess} className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-50">
                {saving ? 'Saving...' : 'Save Guest Permissions'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: New External / Contractor Access Grant */}
      {showNewGrantModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => setShowNewGrantModal(false)}>
          <div className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="px-6 py-4 border-b border-gray-100 dark:border-slate-700 flex justify-between items-center">
              <h3 className="text-sm font-black text-gray-900 dark:text-white">New Non-System Access Grant</h3>
              <button onClick={() => setShowNewGrantModal(false)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700"><X size={16} /></button>
            </div>
            <form onSubmit={handleCreateGrant} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-mono uppercase text-slate-400 font-black mb-1.5">Subject Name</label>
                  <input
                    type="text"
                    required
                    value={grantForm.userName}
                    onChange={(e) => setGrantForm({ ...grantForm, userName: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white outline-none"
                    placeholder="Acme HVAC Tech"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono uppercase text-slate-400 font-black mb-1.5">Access Type</label>
                  <select
                    value={grantForm.accessType}
                    onChange={(e) => setGrantForm({ ...grantForm, accessType: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white outline-none"
                  >
                    {ACCESS_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-mono uppercase text-slate-400 font-black mb-1.5">Reference / Company</label>
                  <input
                    type="text"
                    value={grantForm.userRef}
                    onChange={(e) => setGrantForm({ ...grantForm, userRef: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white outline-none"
                    placeholder="Badge / Contract ID"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono uppercase text-slate-400 font-black mb-1.5">Schedule</label>
                  <select
                    value={grantForm.schedule}
                    onChange={(e) => setGrantForm({ ...grantForm, schedule: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white outline-none"
                  >
                    {SCHEDULES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-400 font-black mb-1.5">Authorized Zones</label>
                <div className="flex flex-wrap gap-1.5">
                  {ZONES.map((z) => {
                    const active = grantForm.zones.includes(z);
                    return (
                      <button
                        key={z}
                        type="button"
                        onClick={() => setGrantForm((f) => ({
                          ...f,
                          zones: active ? f.zones.filter((x) => x !== z) : [...f.zones, z],
                        }))}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                          active
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {z}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setShowNewGrantModal(false)} className="flex-1 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold">Cancel</button>
                <button type="submit" disabled={saving} className="flex-1 py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 disabled:opacity-50">
                  {saving ? 'Granting...' : 'Create Access Grant'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
