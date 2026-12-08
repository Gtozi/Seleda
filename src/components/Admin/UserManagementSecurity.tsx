/**
 * User Management & Security (Identity & Access Control)
 * 1. Role-Based Access Control (RBAC)
 * 2. User Profiles
 * 3. Audit Logs
 * 4. Security Settings
 */

import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Shield, Users, Key, FileSearch, Lock, Smartphone,
  Save, CheckCircle2, AlertTriangle, Search,
  Globe, ChevronRight, Activity,
  ShieldAlert, Download, Plus, Edit2, Trash2, X,
  UserCircle2, Clock, Mail, UserCheck, UserX, RefreshCw, KeyRound,
  Copy, LayoutGrid, Table2, BookOpen, UserPlus,
} from 'lucide-react';
import StatCard from '../FrontOffice/StatCard';
import { PageHeader, SectionCard, Badge } from '../FrontOffice/ui';
import { button } from '../FrontOffice/brandTheme';
import {
  GENERIC_MODULE_ACCESS,
  DEPARTMENTS,
  ModuleAccessSelector,
  useModuleRegistry,
  getDynamicDepartmentModuleAccess,
  filterPermissionsByDepartment,
  getModuleLabel,
  formatPermissionCode,
} from '../Shared/PermissionChecklist';
import { useERP } from '../../context/ERPContext';
import { SystemAuditLog } from '../../types/erp';
import PasswordResetRequests from './PasswordResetRequests';
import { AdminSubTabBar } from './shared/AdminSubTabBar';
import { IdentityProvidersModule } from './modules/ControlModules';
import UserPermissionsModal from './security/UserPermissionsModal';
import NonSystemUsersPanel from './security/NonSystemUsersPanel';
import RoleMembersModal from './security/RoleMembersModal';
import {
  inferRoleDepartment,
  getDepartmentLabel,
  InteractiveRoleMatrix,
  PermissionsCatalogView,
  ROLE_TEMPLATES,
} from './security/RbacViews';
import { asArray, asObject, toText, nullableText } from './shared/apiSafety';

type SecurityTab = 'rbac' | 'users' | 'non_system' | 'audit' | 'security_settings' | 'password_resets' | 'identity';

const TAB_META: { id: SecurityTab; label: string; icon: React.ReactNode }[] = [
  { id: 'users', label: 'User Profiles', icon: <Users size={14} /> },
  { id: 'non_system', label: 'Non-System Users', icon: <UserCheck size={14} /> },
  { id: 'rbac', label: 'Role & Permissions', icon: <Key size={14} /> },
  { id: 'audit', label: 'Audit Logs', icon: <FileSearch size={14} /> },
  { id: 'security_settings', label: 'Security Settings', icon: <Shield size={14} /> },
  { id: 'password_resets', label: 'Password Resets', icon: <KeyRound size={14} /> },
  { id: 'identity', label: 'Identity & SSO', icon: <Lock size={14} /> },
];

function deriveSeverity(action: any): string {
  const a = toText(action).toLowerCase();
  if (a.includes('fail') || a.includes('denied') || a.includes('lock') || a.includes('unauthorized')) return 'Critical';
  if (a.includes('delete') || a.includes('void') || a.includes('override')) return 'High';
  if (a.includes('update') || a.includes('config') || a.includes('role') || a.includes('change')) return 'Medium';
  return 'Low';
}

function resolveSecurityTab(activeModule?: string, initialTab: SecurityTab = 'users'): SecurityTab {
  if (activeModule === 'identity_authentication') return 'identity';
  if (activeModule === 'audit_logs' || activeModule === 'audit_center') return 'audit';
  if (activeModule === 'role_permissions' || activeModule === 'role_permission') return 'rbac';
  if (activeModule === 'security_center') return 'security_settings';
  return initialTab;
}

const VALID_TABS: ReadonlySet<SecurityTab> = new Set(['users', 'non_system', 'rbac', 'audit', 'security_settings', 'password_resets', 'identity']);

export default function UserManagementSecurity({ initialTab = 'users', activeModule }: { initialTab?: SecurityTab; activeModule?: string } = {}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const urlTab = searchParams.get('tab') as SecurityTab | null;
  const [activeTab, setActiveTab] = useState<SecurityTab>(() =>
    urlTab && VALID_TABS.has(urlTab) ? urlTab : resolveSecurityTab(activeModule, initialTab)
  );

  React.useEffect(() => {
    if (urlTab && VALID_TABS.has(urlTab)) {
      setActiveTab(urlTab);
    } else if (activeModule) {
      setActiveTab(resolveSecurityTab(activeModule, initialTab));
    }
  }, [urlTab, activeModule, initialTab]);

  const handleTabChange = (tab: SecurityTab) => {
    setActiveTab(tab);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('tab', tab);
      return next;
    }, { replace: true });
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title="User Management & Security"
        subtitle="Manage user accounts, role permissions, audit logs, security policies, and password resets"
        icon={Shield}
      />
      <div>
        <AdminSubTabBar tabs={TAB_META} activeTab={activeTab} onChange={handleTabChange} />
      </div>

      <div>
        {activeTab === 'users' && <UserProfilesModule />}
        {activeTab === 'non_system' && <NonSystemUsersPanel />}
        {activeTab === 'rbac' && <RBACModule />}
        {activeTab === 'audit' && <AuditLogsModule />}
        {activeTab === 'security_settings' && <SecuritySettingsModule />}
        {activeTab === 'password_resets' && <PasswordResetRequests />}
        {activeTab === 'identity' && <IdentityProvidersModule embedded />}
      </div>
    </div>
  );
}

// ---------- USER PROFILES ----------
const AVATAR_GRADIENTS = [
  'from-indigo-500 to-purple-500', 'from-rose-500 to-pink-500', 'from-amber-500 to-orange-500',
  'from-emerald-500 to-teal-500', 'from-sky-500 to-blue-500', 'from-violet-500 to-fuchsia-500',
];

function getAvatarGradient(name: string) {
  const idx = name.charCodeAt(0) % AVATAR_GRADIENTS.length;
  return AVATAR_GRADIENTS[idx];
}

function getDeptInfo(deptId: string) {
  return DEPARTMENTS.find(d => d.id === deptId);
}

function normalizeAdminUser(u: any, i: number): any {
  const o = asObject(u);
  return {
    ...o,
    id: toText(o.id) || `user-${i}`,
    name: toText(o.name ?? o.full_name ?? o.fullName) || 'Unknown User',
    email: toText(o.email),
    role: toText(o.role) || 'member',
    roleDescription: nullableText(o.roleDescription ?? o.role_description),
    department: nullableText(o.department),
    status: toText(o.status) || 'Active',
    avatarInitials: nullableText(o.avatarInitials ?? o.avatar_initials),
    mobileNumber: nullableText(o.mobileNumber ?? o.mobile_number ?? o.phone),
    lastLogin: nullableText(o.lastLogin ?? o.last_login),
    customRoleId: nullableText(o.customRoleId ?? o.custom_role_id),
    linkedEmployeeId: nullableText(o.linkedEmployeeId ?? o.linked_employee_id),
    allowedSettings: asObject(o.allowedSettings ?? o.allowed_settings),
    permissionMatrix: asObject(o.permissionMatrix ?? o.permission_matrix),
  };
}

function normalizeRbacRole(r: any, i: number): any {
  const o = asObject(r);
  const perms = o.permissions;
  return {
    ...o,
    id: toText(o.id) || `role-${i}`,
    name: toText(o.name) || `role-${i}`,
    displayName: nullableText(o.displayName ?? o.display_name),
    roleLabel: nullableText(o.roleLabel ?? o.role_label),
    description: toText(o.description),
    department: nullableText(o.department),
    source: toText(o.source) || (o.is_system_role || o.isSystem ? 'server' : 'custom'),
    isSystem: Boolean(o.isSystem ?? o.is_system_role ?? o.is_system),
    isSuperuser: Boolean(o.isSuperuser ?? o.is_superuser),
    isReadOnly: Boolean(o.isReadOnly ?? o.is_read_only),
    isActive: o.isActive !== undefined ? Boolean(o.isActive) : o.is_active !== false,
    userCount: typeof o.userCount === 'number' ? o.userCount : (typeof o.user_count === 'number' ? o.user_count : 0),
    moduleAccess: asObject(o.moduleAccess ?? o.module_access),
    rbacPermissionCodes: asArray(o.rbacPermissionCodes ?? o.rbacPermissions),
    permissions: Array.isArray(perms) ? perms : asObject(perms),
  };
}

function normalizePermission(p: any, i: number): any {
  const o = asObject(p);
  return {
    ...o,
    id: toText(o.id) || `perm-${i}`,
    code: toText(o.code),
    module: toText(o.module),
    description: toText(o.description),
  };
}

function normalizeAuditLog(l: any, i: number): any {
  const o = asObject(l);
  return {
    id: toText(o.id) || `log-${i}`,
    timestamp: toText(o.timestamp ?? o.created_at),
    userId: toText(o.userId ?? o.user_id),
    userName: toText(o.userName ?? o.user_name ?? o.actor_name ?? o.user_email) || 'Unknown',
    action: toText(o.action),
    module: toText(o.module) || 'System',
    details: o.details ?? '',
    ipAddress: toText(o.ipAddress ?? o.ip_address),
  };
}

function UserProfilesModule() {
  const { systemUsers, deleteSystemUser } = useERP();
  const [users, setUsers] = useState<any[]>(() => asArray(systemUsers).map((u: any, i: number) => normalizeAdminUser(u, i)));
  const [searchTerm, setSearchTerm] = useState('');
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'Active' | 'Pending' | 'Inactive'>('all');
  const [showAddUserModal, setShowAddUserModal] = useState(false);
  const [showEditUserModal, setShowEditUserModal] = useState(false);
  const [editingUser, setEditingUser] = useState<any>(null);
  const [permissionsUser, setPermissionsUser] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [notification, setNotification] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  React.useEffect(() => {
    setUsers(asArray(systemUsers).map((u: any, i: number) => normalizeAdminUser(u, i)));
  }, [systemUsers]);

  const refreshUsers = async () => {
    try {
      const res = await fetch('/api/admin/users', { credentials: 'include' });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        setUsers(asArray(asObject(data).users).map((u: any, i: number) => normalizeAdminUser(u, i)));
      }
    } catch (e) {
      console.error('Failed to refresh users:', e);
    }
  };

  const filteredUsers = users.filter(u => {
    const matchesSearch = u.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      u.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (u.department && u.department.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (u.roleDescription && u.roleDescription.toLowerCase().includes(searchTerm.toLowerCase()));
    const matchesDept = deptFilter === 'all' || u.department === deptFilter;
    const matchesStatus = statusFilter === 'all'
      ? true
      : statusFilter === 'Inactive'
        ? (u.status === 'Inactive' || u.status === 'Suspended' || u.status === 'Locked')
        : u.status === statusFilter;
    return matchesSearch && matchesDept && matchesStatus;
  });

  const activeCount = users.filter(u => u.status === 'Active').length;
  const pendingCount = users.filter(u => u.status === 'Pending').length;
  const inactiveCount = users.filter(u => u.status === 'Inactive' || u.status === 'Suspended' || u.status === 'Locked').length;

  const handleAddUser = async (userData: any) => {
    setLoading(true);
    try {
      // Normalize role: strip custom_ prefix, keep system role as base
      let systemRole = userData.role || 'member';
      if (systemRole.startsWith('custom_')) systemRole = 'custom';
      const username = userData.phone || (userData.email ? userData.email.split('@')[0] : '');
      const response = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          full_name: userData.name,
          email: userData.email,
          password: userData.password,
          role: systemRole,
          custom_role_id: userData.customRoleId || null,
          username: username.length >= 3 ? username : undefined,
          mobile_number: userData.phone ? String(userData.phone).trim() : null,
          department: userData.department || undefined,
          force_password_change: Boolean(userData.forcePasswordChange),
          is_active: true,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok) {
        if (result.temporaryPassword) {
          alert(`User created. Temporary password: ${result.temporaryPassword}\nThey will be required to set a new password on first login.`);
        }
        setNotification({ type: 'success', message: 'User created successfully' });
        setShowAddUserModal(false);
        await refreshUsers();
      } else {
        setNotification({ type: 'error', message: toText(result.error) || 'Failed to create user' });
      }
    } catch (error) {
      setNotification({ type: 'error', message: 'Network error occurred' });
    } finally {
      setLoading(false);
    }
  };

  const handleEditUser = (user: any) => {
    setEditingUser(user);
    setShowEditUserModal(true);
  };

  const handleUpdateUser = async (userData: any) => {
    setLoading(true);
    try {
      // When a custom role is selected, formData.role is "custom_<id>" —
      // keep the user's existing system role as the base and set custom_role_id separately
      let systemRole = userData.role || 'guest';
      const hasCustomRole = userData.customRoleId && String(userData.customRoleId).length > 0;
      if (systemRole.startsWith('custom_')) {
        systemRole = 'custom';
      }
      const payload: any = {
        full_name: userData.name,
        email: userData.email,
        role: systemRole,
        custom_role_id: hasCustomRole ? userData.customRoleId : null,
        mobile_number: userData.phone ? String(userData.phone).trim() : null,
        is_active: userData.status !== 'Inactive' && userData.status !== 'Locked' && userData.status !== 'Suspended',
        status: userData.status || 'Active',
      };
      if (userData.department) payload.department = userData.department;
      const username = userData.phone || (userData.email ? userData.email.split('@')[0] : '');
      if (username && username.length >= 3) payload.username = username;
      const response = await fetch(`/api/admin/users/${editingUser.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok) {
        if (userData.customRoleId) {
          try {
            await fetch(`/api/admin/users/${editingUser.id}/roles`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'include',
              body: JSON.stringify({ roleId: userData.customRoleId }),
            });
          } catch (e) { console.error('Role assignment failed:', e); }
        }
        setNotification({ type: 'success', message: 'User updated successfully' });
        setShowEditUserModal(false);
        setEditingUser(null);
        await refreshUsers();
      } else {
        setNotification({ type: 'error', message: toText(result.error) || 'Failed to update user' });
      }
    } catch (error) {
      setNotification({ type: 'error', message: 'Network error occurred' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in pt-4">
      {notification && (
        <div className={`p-4 rounded-xl text-xs font-bold flex items-center gap-2 ${
          notification.type === 'success' ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-100 dark:border-emerald-500/20' : 'bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-100 dark:border-rose-500/20'
        }`}>
          {notification.type === 'success' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
          {notification.message}
        </div>
      )}

      <PageHeader
        title="User Profiles"
        subtitle="Manage system users across all departments"
        icon={Users}
        actions={
          <button onClick={() => setShowAddUserModal(true)} className={button.primary}>
            <Plus size={16} /> Add User
          </button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard title="Total Users" value={users.length} icon={UserCircle2} tone="accent" />
        <StatCard title="Active" value={activeCount} icon={UserCheck} tone="success" />
        <StatCard title="Pending" value={pendingCount} icon={Clock} tone="warning" />
        <StatCard title="Inactive / Locked" value={inactiveCount} icon={UserX} tone="danger" />
      </div>

      <SectionCard pad="md">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div className="relative w-full max-w-xs">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search by name, email, role, or department..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-gray-900 dark:text-white outline-none focus:ring-1 focus:ring-[var(--color-accent-operations)]"
            />
          </div>
          <div className="flex gap-1.5 flex-wrap">
            {([
              { id: 'all', label: 'All Statuses' },
              { id: 'Active', label: 'Active' },
              { id: 'Pending', label: 'Pending' },
              { id: 'Inactive', label: 'Inactive / Locked' },
            ] as const).map(s => (
              <button
                key={s.id}
                onClick={() => setStatusFilter(s.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  statusFilter === s.id
                    ? 'bg-slate-950 dark:bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </SectionCard>

      <SectionCard title="Filter by Department" pad="sm">
        <div className="flex gap-2 flex-wrap">
          <button
            onClick={() => setDeptFilter('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
              deptFilter === 'all' ? 'bg-slate-950 dark:bg-slate-700 text-white' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            All Departments
          </button>
          {DEPARTMENTS.map((dept) => {
            const count = users.filter(u => u.department === dept.id).length;
            return (
              <button
                key={dept.id}
                onClick={() => setDeptFilter(dept.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition flex items-center gap-1.5 ${
                  deptFilter === dept.id ? 'bg-slate-950 dark:bg-slate-700 text-white' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span>{dept.icon}</span> {dept.label}
                <span className={`px-1.5 py-0.5 rounded-full text-[10px] ${deptFilter === dept.id ? 'bg-white/20' : 'bg-slate-100 dark:bg-slate-700 text-slate-500'}`}>{count}</span>
              </button>
            );
          })}
        </div>
      </SectionCard>

      <SectionCard title="Users" subtitle={`${filteredUsers.length} of ${users.length}`} icon={Users} tone="accent" pad="none">
        <div className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-2xl card-shadow overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-900/40 border-b border-gray-200 dark:border-slate-700 text-xs font-bold text-gray-500 uppercase tracking-wider">
                  <th className="text-left px-4 py-3">User</th>
                  <th className="text-left px-4 py-3 hidden md:table-cell">Contact</th>
                  <th className="text-left px-4 py-3">Department</th>
                  <th className="text-left px-4 py-3">Role</th>
                  <th className="text-left px-4 py-3">Status</th>
                  <th className="text-left px-4 py-3 hidden lg:table-cell">Last Login</th>
                  <th className="text-left px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-slate-700">
                {filteredUsers.map(user => {
              const deptInfo = getDeptInfo(user.department || '');
              return (
                <tr key={user.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30 transition">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className={`w-9 h-9 rounded-xl bg-gradient-to-br ${getAvatarGradient(user.name)} flex items-center justify-center text-xs font-black text-white shadow-sm`}>
                        {user.avatarInitials || user.name.charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <div className="text-sm font-bold text-gray-900 dark:text-white">{user.name}</div>
                        <div className="text-xs text-gray-500 font-mono">{user.roleDescription || user.role}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 hidden md:table-cell">
                    <div className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-400">
                      <Mail size={12} className="text-gray-400" />
                      {user.email}
                    </div>
                    {user.mobileNumber && (
                      <div className="flex items-center gap-1.5 text-xs text-gray-500 mt-0.5">
                        <Smartphone size={10} className="text-gray-400" />
                        {user.mobileNumber}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {deptInfo ? (
                      <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-900/40 border border-slate-100 dark:border-slate-700 text-xs font-bold text-gray-600 dark:text-gray-300">
                        <span>{deptInfo.icon}</span> {deptInfo.label}
                      </span>
                    ) : (
                      <span className="text-xs text-gray-400 italic">General</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-col items-start gap-1">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/10 border border-indigo-100 dark:border-indigo-500/20 text-xs font-bold text-indigo-600 dark:text-indigo-400 capitalize">
                        <Key size={10} /> {user.roleDescription || user.role || 'member'}
                      </span>
                      <div className="flex gap-1 flex-wrap">
                        {user.customRoleId && (
                          <span className="px-1.5 py-0.5 rounded bg-violet-50 dark:bg-violet-500/15 text-violet-700 dark:text-violet-300 text-[9px] font-bold">
                            Custom Role
                          </span>
                        )}
                        {(Object.keys(user.allowedSettings || {}).length + Object.keys(user.permissionMatrix || {}).length) > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[9px] font-bold">
                            Overrides
                          </span>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {user.status === 'Active' ? <Badge tone="success">Active</Badge> :
                     user.status === 'Pending' ? <Badge tone="warning">Pending</Badge> :
                     <Badge tone="danger">{user.status || 'Inactive'}</Badge>}
                  </td>
                  <td className="px-4 py-3 hidden lg:table-cell">
                    {user.lastLogin ? (
                      <span className="text-xs text-gray-500 dark:text-gray-400 font-mono">{user.lastLogin}</span>
                    ) : (
                      <span className="text-xs text-gray-400 italic">Never</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex gap-1.5 justify-end">
                      <button
                        onClick={() => setPermissionsUser(user)}
                        className="px-2 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 hover:bg-indigo-100 dark:hover:bg-indigo-500/25 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold inline-flex items-center gap-1 transition"
                        title="Manage permissions, overrides & data scope"
                      >
                        <Shield size={12} /> Permissions
                      </button>
                      <button
                        onClick={() => handleEditUser(user)}
                        className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 text-gray-500 transition"
                        title="Edit user"
                      >
                        <Edit2 size={14} />
                      </button>
                      <button
                        onClick={async () => {
                          if (confirm(`Are you sure you want to delete ${user.name}?`)) {
                            await deleteSystemUser(user.id);
                            await refreshUsers();
                          }
                        }}
                        className="p-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-900/20 text-rose-500 transition"
                        title="Delete user"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {filteredUsers.length === 0 && (
              <tr>
                <td colSpan={7} className="text-center py-12">
                  <div className="flex flex-col items-center gap-2">
                    <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
                      <Users size={20} className="text-slate-300 dark:text-slate-600" />
                    </div>
                    <p className="text-sm text-gray-500 dark:text-gray-400 font-medium">No users found</p>
                    <p className="text-xs text-gray-400">Try adjusting your search or filters</p>
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      </div>
      </SectionCard>

      {showAddUserModal && (
        <AddUserModal
          onClose={() => setShowAddUserModal(false)}
          onAddUser={handleAddUser}
          loading={loading}
        />
      )}

      {showEditUserModal && editingUser && (
        <EditUserModal
          user={editingUser}
          onClose={() => {
            setShowEditUserModal(false);
            setEditingUser(null);
          }}
          onUpdateUser={handleUpdateUser}
          loading={loading}
        />
      )}

      {permissionsUser && (
        <UserPermissionsModal
          user={permissionsUser}
          onClose={() => setPermissionsUser(null)}
          onSaved={refreshUsers}
        />
      )}
    </div>
  );
}

// ---------- RBAC MODULE ----------
function RBACModule() {
  const [allRoles, setAllRoles] = useState<any[]>([]);
  const [allPermissions, setAllPermissions] = useState<any[]>([]);
  const [showAddRoleModal, setShowAddRoleModal] = useState(false);
  const [addRoleDept, setAddRoleDept] = useState<string>('');
  const [cloneSource, setCloneSource] = useState<any>(null);
  const [editingRole, setEditingRole] = useState<any>(null);
  const [membersRole, setMembersRole] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [togglingMatrixKey, setTogglingMatrixKey] = useState<string | null>(null);
  const [notification, setNotification] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [selectedDepartment, setSelectedDepartment] = useState<string>('all');
  const [roleFilter, setRoleFilter] = useState<'all' | 'system' | 'custom'>('all');
  const [roleSearch, setRoleSearch] = useState('');
  const [viewMode, setViewMode] = useState<'cards' | 'matrix' | 'catalog'>('cards');
  const { registry } = useModuleRegistry();

  const fetchRoles = async () => {
    try {
      const response = await fetch('/api/admin/roles', {
        credentials: 'include'
      });
      
      const contentType = response.headers.get('content-type');
      if (!contentType || !contentType.includes('application/json')) {
        console.error('Failed to fetch roles: Received non-JSON response');
        return;
      }
      
      const result = await response.json().catch(() => ({}));
      if (response.ok) {
        setAllRoles(asArray(asObject(result).roles).map((r: any, i: number) => normalizeRbacRole(r, i)));
      } else {
        console.error('Failed to fetch roles:', result.error, 'Status:', response.status);
      }
    } catch (error) {
      console.error('Failed to fetch roles:', error);
    }
  };

  const fetchPermissions = async () => {
    try {
      const response = await fetch('/api/admin/permissions', {
        credentials: 'include'
      });
      if (response.ok) {
        const result = await response.json().catch(() => ({}));
        setAllPermissions(asArray(asObject(result).permissions).map((p: any, i: number) => normalizePermission(p, i)));
      }
    } catch (error) {
      console.error('Failed to fetch permissions:', error);
    }
  };

  React.useEffect(() => {
    fetchRoles();
    fetchPermissions();
  }, []);

  const handleUpdateRole = async (roleId: string, roleData: any): Promise<string | null> => {
    setLoading(true);
    try {
      const response = await fetch(`/api/admin/roles/${roleId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(roleData),
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok) {
        setNotification({ type: 'success', message: 'Role updated successfully' });
        setEditingRole(null);
        fetchRoles();
        return null;
      } else {
        const msg = toText(result.error) || 'Failed to update role';
        setNotification({ type: 'error', message: msg });
        return msg;
      }
    } catch (error) {
      const msg = 'Network error occurred';
      setNotification({ type: 'error', message: msg });
      return msg;
    } finally {
      setLoading(false);
    }
  };

  const handleAddRole = async (roleData: any): Promise<string | null> => {
    setLoading(true);
    try {
      const response = await fetch('/api/admin/roles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(roleData),
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok) {
        setNotification({ type: 'success', message: 'Role created successfully' });
        setShowAddRoleModal(false);
        setAddRoleDept('');
        setCloneSource(null);
        fetchRoles();
        return null;
      } else {
        const msg = toText(result.error) || 'Failed to create role';
        setNotification({ type: 'error', message: msg });
        return msg;
      }
    } catch (error) {
      const msg = 'Network error occurred';
      setNotification({ type: 'error', message: msg });
      return msg;
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteRole = async (roleId: string) => {
    if (!confirm('Are you sure you want to delete this role?')) return;
    
    try {
      const response = await fetch(`/api/admin/roles/${roleId}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (response.ok) {
        setNotification({ type: 'success', message: 'Role deleted successfully' });
        fetchRoles();
      } else {
        const result = await response.json().catch(() => ({}));
        setNotification({ type: 'error', message: toText(asObject(result).error) || 'Failed to delete role' });
      }
    } catch (error) {
      setNotification({ type: 'error', message: 'Network error occurred' });
    }
  };

  const handleCloneRole = (role: any) => {
    setEditingRole(null);
    setCloneSource(role);
    setAddRoleDept(inferRoleDepartment(role));
    setShowAddRoleModal(true);
  };

  const handleToggleMatrixPermission = async (role: any, permCode: string) => {
    if (role.isReadOnly || role.isSuperuser) return;
    const currentCodes: string[] = asArray(role.rbacPermissionCodes).map(String);
    const exists = currentCodes.includes(permCode);
    const nextCodes = exists
      ? currentCodes.filter((c) => c !== permCode)
      : [...currentCodes, permCode];
    const cellKey = `${role.id}::${permCode}`;
    setTogglingMatrixKey(cellKey);
    try {
      const response = await fetch(`/api/admin/roles/${role.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ rbacPermissionCodes: nextCodes }),
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok) {
        setNotification({
          type: 'success',
          message: `${exists ? 'Revoked' : 'Granted'} "${permCode}" on ${role.displayName || role.name}`,
        });
        await fetchRoles();
      } else {
        setNotification({
          type: 'error',
          message: toText(asObject(result).error) || 'Failed to update permission',
        });
      }
    } catch {
      setNotification({ type: 'error', message: 'Network error occurred while updating permission' });
    } finally {
      setTogglingMatrixKey(null);
    }
  };

  // Filter roles by type, inferred/explicit department, and search query
  const filteredRoles = useMemo(() => {
    let roles = allRoles;
    if (roleFilter === 'system') roles = roles.filter(r => r.source === 'server');
    else if (roleFilter === 'custom') roles = roles.filter(r => r.source === 'custom');
    if (selectedDepartment !== 'all') {
      roles = roles.filter(r => inferRoleDepartment(r) === selectedDepartment);
    }
    const q = roleSearch.trim().toLowerCase();
    if (q) {
      roles = roles.filter(r =>
        String(r.displayName || '').toLowerCase().includes(q) ||
        String(r.name || '').toLowerCase().includes(q) ||
        String(r.description || '').toLowerCase().includes(q) ||
        String(r.roleLabel || '').toLowerCase().includes(q) ||
        inferRoleDepartment(r).toLowerCase().includes(q) ||
        asArray(r.rbacPermissionCodes).some((c: any) => String(c).toLowerCase().includes(q))
      );
    }
    return roles;
  }, [allRoles, roleFilter, selectedDepartment, roleSearch]);

  // Group filtered roles by inferred/explicit department
  const rolesByDepartment = useMemo(() => {
    const grouped: Record<string, any[]> = {};
    for (const role of filteredRoles) {
      const dept = inferRoleDepartment(role) || 'ungrouped';
      if (!grouped[dept]) grouped[dept] = [];
      grouped[dept].push(role);
    }
    return grouped;
  }, [filteredRoles]);

  const filteredDepartments = selectedDepartment === 'all'
    ? DEPARTMENTS
    : DEPARTMENTS.filter(d => d.id === selectedDepartment);

  const systemRoleCount = allRoles.filter(r => r.source === 'server').length;
  const customRoleCount = allRoles.filter(r => r.source === 'custom').length;

  return (
    <div className="space-y-6 animate-fade-in pt-4">
      {notification && (
        <div className={`p-4 rounded-xl text-xs font-bold flex items-center gap-2 ${
          notification.type === 'success' ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-100 dark:border-emerald-500/20' : 'bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-100 dark:border-rose-500/20'
        }`}>
          {notification.type === 'success' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
          {notification.message}
        </div>
      )}

      <PageHeader
        title="Role & Permissions"
        subtitle="Manage system roles and permissions across all departments"
        icon={Key}
        actions={
          <button
            onClick={() => {
              setCloneSource(null);
              setAddRoleDept(selectedDepartment !== 'all' ? selectedDepartment : '');
              setShowAddRoleModal(true);
            }}
            className={button.primary}
          >
            <Plus size={16} /> Add Role
          </button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard title="Total Roles" value={allRoles.length} icon={Key} tone="accent" />
        <StatCard title="System Roles" value={systemRoleCount} icon={Shield} tone="warning" />
        <StatCard title="Custom Roles" value={customRoleCount} icon={Edit2} tone="info" />
        <StatCard title="Permissions" value={allPermissions.length} icon={Lock} tone="success" />
      </div>

      <SectionCard title="Filter & View Roles" pad="sm">
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
          <div className="flex gap-2 flex-wrap items-center">
            {(['all', 'system', 'custom'] as const).map(f => (
              <button
                key={f}
                onClick={() => setRoleFilter(f)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition ${
                  roleFilter === f ? 'bg-slate-950 dark:bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {f}
              </button>
            ))}
            <div className="flex rounded-lg border border-gray-200 dark:border-slate-700 overflow-hidden ml-2">
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                className={`px-2.5 py-1.5 text-xs font-bold flex items-center gap-1 transition ${
                  viewMode === 'cards' ? 'bg-slate-900 dark:bg-slate-700 text-white' : 'bg-white dark:bg-slate-800 text-slate-500'
                }`}
              >
                <LayoutGrid size={13} /> Cards
              </button>
              <button
                type="button"
                onClick={() => setViewMode('matrix')}
                className={`px-2.5 py-1.5 text-xs font-bold flex items-center gap-1 transition ${
                  viewMode === 'matrix' ? 'bg-slate-900 dark:bg-slate-700 text-white' : 'bg-white dark:bg-slate-800 text-slate-500'
                }`}
              >
                <Table2 size={13} /> Matrix
              </button>
              <button
                type="button"
                onClick={() => setViewMode('catalog')}
                className={`px-2.5 py-1.5 text-xs font-bold flex items-center gap-1 transition ${
                  viewMode === 'catalog' ? 'bg-slate-900 dark:bg-slate-700 text-white' : 'bg-white dark:bg-slate-800 text-slate-500'
                }`}
              >
                <BookOpen size={13} /> Catalog
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
            <div className="relative flex-1 sm:w-56">
              <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={roleSearch}
                onChange={(e) => setRoleSearch(e.target.value)}
                placeholder="Search roles or permissions..."
                className="w-full pl-8 pr-3 py-2 text-xs border border-gray-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-gray-900 dark:text-white outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>
            <select
              value={selectedDepartment}
              onChange={e => setSelectedDepartment(e.target.value)}
              className="px-3 py-2 text-xs border border-gray-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-gray-900 dark:text-white outline-none focus:ring-1 focus:ring-[var(--color-accent-operations)]"
            >
              <option value="all">All Departments</option>
              {DEPARTMENTS.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
            </select>
          </div>
        </div>
      </SectionCard>

      {viewMode === 'matrix' ? (
        <InteractiveRoleMatrix
          roles={filteredRoles}
          allPermissions={allPermissions}
          togglingKey={togglingMatrixKey}
          onTogglePermission={handleToggleMatrixPermission}
          onSelectRole={(r) => setEditingRole(r)}
          registry={registry}
        />
      ) : viewMode === 'catalog' ? (
        <PermissionsCatalogView
          allPermissions={allPermissions}
          roles={allRoles}
          onSelectRole={(r) => setEditingRole(r)}
          registry={registry}
        />
      ) : (() => {
        const knownDeptIds = new Set(DEPARTMENTS.map((d) => d.id));
        const otherRoles = filteredRoles.filter((r) => !knownDeptIds.has(inferRoleDepartment(r)));
        const hasOther = otherRoles.length > 0 && selectedDepartment === 'all';
        return (
          <>
            {hasOther && (
              <SectionCard
                title="Other & Global Roles"
                subtitle={`${otherRoles.length} role${otherRoles.length !== 1 ? 's' : ''}`}
                icon={Shield}
                tone="warning"
                pad="none"
              >
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {otherRoles.map((role) => (
                    <RoleCard
                      key={role.id}
                      role={role}
                      onDelete={handleDeleteRole}
                      onEdit={(r: any) => setEditingRole(r)}
                      onClone={handleCloneRole}
                      onMembers={(r: any) => setMembersRole(r)}
                      registry={registry}
                    />
                  ))}
                </div>
              </SectionCard>
            )}
            {filteredDepartments.map((dept) => {
              const roles = rolesByDepartment[dept.id] || [];
              if (roles.length === 0 && (selectedDepartment === 'all' && roleSearch.trim())) return null;
              return (
                <SectionCard key={dept.id} title={dept.label} subtitle={`${roles.length} role${roles.length !== 1 ? 's' : ''}`} icon={Shield} tone="accent" pad="none">
                  {roles.length === 0 ? (
                    <div className="bg-slate-50 dark:bg-slate-900/40 border border-dashed border-gray-200 dark:border-slate-700 rounded-2xl p-6 text-center">
                      <p className="text-sm text-gray-500 dark:text-gray-400">No roles defined for {dept.label} yet.</p>
                      <button
                        onClick={() => {
                          setCloneSource(null);
                          setAddRoleDept(dept.id);
                          setShowAddRoleModal(true);
                        }}
                        className="mt-2 text-xs font-bold text-[var(--color-accent-operations)] hover:underline"
                      >
                        + Create the first role
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {roles.map((role) => (
                        <RoleCard
                          key={role.id}
                          role={role}
                          onDelete={handleDeleteRole}
                          onEdit={(r: any) => setEditingRole(r)}
                          onClone={handleCloneRole}
                          onMembers={(r: any) => setMembersRole(r)}
                          registry={registry}
                        />
                      ))}
                    </div>
                  )}
                </SectionCard>
              );
            })}
          </>
        );
      })()}

      {showAddRoleModal && (
        <AddRoleModal
          onClose={() => { setShowAddRoleModal(false); setAddRoleDept(''); setCloneSource(null); }}
          onAddRole={handleAddRole}
          loading={loading}
          registry={registry}
          allPermissions={allPermissions}
          initialDepartment={addRoleDept}
          cloneSource={cloneSource}
        />
      )}
      {editingRole && (
        <EditRoleModal
          role={editingRole}
          allPermissions={allPermissions}
          onClose={() => setEditingRole(null)}
          onUpdateRole={handleUpdateRole}
          onCloneRole={handleCloneRole}
          loading={loading}
          registry={registry}
        />
      )}
      {membersRole && (
        <RoleMembersModal
          role={membersRole}
          onClose={() => setMembersRole(null)}
          onUpdated={fetchRoles}
        />
      )}
    </div>
  );
}

// ---------- ROLE CARD ----------
const DEPT_ICON_COLORS: Record<string, string> = {
  executive: 'bg-amber-100 text-amber-700',
  fnb: 'bg-amber-100 text-amber-600',
  frontoffice: 'bg-indigo-100 text-indigo-600',
  housekeeping: 'bg-sky-100 text-sky-600',
  engineering: 'bg-orange-100 text-orange-600',
  maintenance: 'bg-orange-100 text-orange-600',
  finance: 'bg-emerald-100 text-emerald-600',
  hr: 'bg-violet-100 text-violet-600',
  inventory: 'bg-blue-100 text-blue-600',
  procurement: 'bg-teal-100 text-teal-600',
  sales: 'bg-rose-100 text-rose-600',
  operations: 'bg-slate-100 text-slate-600',
  security: 'bg-red-100 text-red-600',
  admin: 'bg-zinc-100 text-zinc-700',
  transportation: 'bg-cyan-100 text-cyan-600',
  concierge: 'bg-purple-100 text-purple-600',
  'spa-wellness': 'bg-pink-100 text-pink-600',
  'banquet-events': 'bg-fuchsia-100 text-fuchsia-600',
  revenue: 'bg-lime-100 text-lime-700',
};

function RoleCard({ role, onDelete, onEdit, onClone, onMembers, registry }: {
  role: any;
  onDelete: (id: string) => void;
  onEdit?: (role: any) => void;
  onClone?: (role: any) => void;
  onMembers?: (role: any) => void;
  registry?: any;
}) {
  const [expanded, setExpanded] = useState(false);
  const isSystem = role.is_system_role || role.isSystem || role.source === 'server';
  const isSuperuser = role.is_superuser || role.isSuperuser;
  const isActive = role.isActive !== undefined ? Boolean(role.isActive) : role.is_active !== false;
  const resolvedDept = inferRoleDepartment(role);
  const moduleAccess: Record<string, any> = role.moduleAccess || role.module_access || {};
  const enabledModules = Object.entries(moduleAccess).filter(([, v]) => {
    if (typeof v === 'boolean') return v;
    if (v && typeof v === 'object') return v.read || v.edit;
    return false;
  }).map(([k]) => k);
  const rbacCodes: string[] = Array.isArray(role.rbacPermissionCodes)
    ? role.rbacPermissionCodes
    : Array.isArray(role.rbacPermissions)
      ? role.rbacPermissions
      : [];
  const permList: string[] = Array.isArray(role.permissions) ? role.permissions : [];
  const permObj: Record<string, string[]> = (!Array.isArray(role.permissions) && role.permissions) ? role.permissions : {};
  const permCount = rbacCodes.length > 0
    ? rbacCodes.length
    : permList.length + Object.values(permObj).reduce((sum: number, actions: any) => sum + (Array.isArray(actions) ? actions.length : 0), 0);
  const iconColor = DEPT_ICON_COLORS[resolvedDept] || 'bg-indigo-100 text-indigo-600';

  return (
    <div className={`bg-white dark:bg-slate-800 border rounded-2xl p-5 shadow-sm hover:shadow-md transition group ${
      isActive ? 'border-gray-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600' : 'border-rose-200/70 dark:border-rose-900/50 opacity-75'
    }`}>
      <div className="flex justify-between items-start gap-2 mb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className={`w-10 h-10 rounded-xl ${iconColor} flex items-center justify-center shrink-0`}>
            <Key size={18} />
          </div>
          <div className="min-w-0">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">{role.displayName || role.display_name || role.name}</h4>
            <p className="text-[10px] text-slate-400 font-mono truncate">{role.name}</p>
          </div>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          {onMembers && (
            <button
              type="button"
              onClick={() => onMembers(role)}
              className="px-2 py-1 hover:bg-sky-50 dark:hover:bg-sky-500/15 rounded-lg transition text-sky-600 dark:text-sky-400 flex items-center gap-1 text-[10px] font-bold"
              title="Manage assigned members"
            >
              <UserPlus size={12} />
              <span>{typeof role.userCount === 'number' ? role.userCount : 0}</span>
            </button>
          )}
          {onClone && (
            <button
              type="button"
              onClick={() => onClone(role)}
              className="p-1.5 hover:bg-emerald-50 dark:hover:bg-emerald-500/15 rounded-lg transition text-emerald-600 dark:text-emerald-400"
              title="Clone as editable custom role"
            >
              <Copy size={12} />
            </button>
          )}
          {onEdit && (
            <button
              type="button"
              onClick={() => onEdit(role)}
              className="p-1.5 hover:bg-indigo-50 dark:hover:bg-indigo-500/15 rounded-lg transition text-indigo-600 dark:text-indigo-400"
              title={role.isReadOnly ? 'View role (read-only)' : 'Edit role'}
            >
              <Edit2 size={12} />
            </button>
          )}
          {!isSystem && (
            <button
              type="button"
              onClick={() => onDelete(role.id)}
              className="p-1.5 hover:bg-rose-50 dark:hover:bg-rose-500/15 rounded-lg transition text-rose-600"
              title="Delete role"
            >
              <Trash2 size={12} />
            </button>
          )}
        </div>
      </div>

      {role.description && (
        <p className="text-xs text-slate-600 dark:text-slate-300 mb-3 leading-relaxed">{role.description}</p>
      )}

      <div className="flex gap-1.5 flex-wrap mb-3">
        <span className={`px-2 py-0.5 rounded text-[8px] font-black uppercase ${
          isSystem ? 'bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-300' : 'bg-violet-50 dark:bg-violet-500/15 text-violet-600 dark:text-violet-300'
        }`}>
          {isSystem ? 'System' : 'Custom'}
        </span>
        {!isActive && (
          <span className="px-2 py-0.5 rounded text-[8px] font-black uppercase bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-300">
            Inactive
          </span>
        )}
        {role.isReadOnly && (
          <span className="px-2 py-0.5 rounded text-[8px] font-black uppercase bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 inline-flex items-center gap-0.5">
            <Lock size={8} /> Read-Only
          </span>
        )}
        {isSuperuser && (
          <span className="px-2 py-0.5 rounded text-[8px] font-black uppercase bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-300">
            Superuser
          </span>
        )}
        <span className="px-2 py-0.5 rounded text-[8px] font-black uppercase bg-slate-100 dark:bg-slate-700/80 text-slate-600 dark:text-slate-300">
          {getDepartmentLabel(resolvedDept)}
        </span>
        {(role.roleLabel || role.role_label) && (
          <span className="px-2 py-0.5 rounded text-[8px] font-black uppercase bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
            {role.roleLabel || role.role_label}
          </span>
        )}
        {permCount > 0 && (
          <span className="px-2 py-0.5 rounded text-[8px] font-black uppercase bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300">
            {permCount} perms
          </span>
        )}
      </div>

      {/* Module access badges */}
      {enabledModules.length > 0 && (
        <div className="mb-3">
          <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1.5">Module Access</p>
          <div className="flex gap-1 flex-wrap">
            {enabledModules.map((modId) => {
              const deptModules = resolvedDept && getDynamicDepartmentModuleAccess(registry)[resolvedDept] ? getDynamicDepartmentModuleAccess(registry)[resolvedDept] : [];
              const mod = deptModules.find((m: any) => m.id === modId) || GENERIC_MODULE_ACCESS.find((m: any) => m.id === modId);
              const access = moduleAccess?.[modId];
              const isRead = typeof access === 'boolean' ? access : access?.read;
              const isEdit = typeof access === 'object' ? access?.edit : false;
              return (
                <span key={modId} className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[9px] font-bold flex items-center gap-1 border border-emerald-100 dark:border-emerald-500/20">
                  {mod?.icon || '📦'} {mod?.label || modId}
                  {isEdit && <span className="text-[8px] bg-indigo-500 text-white px-1 rounded">RW</span>}
                  {isRead && !isEdit && <span className="text-[8px] bg-slate-400 text-white px-1 rounded">R</span>}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {/* Expandable permissions detail */}
      {permCount > 0 && (
        <button
          onClick={() => setExpanded(!expanded)}
          className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 flex items-center gap-1 transition"
        >
          {expanded ? 'Hide' : 'Show'} permissions ({permCount})
          <ChevronRight size={10} className={expanded ? 'rotate-90 transition' : 'transition'} />
        </button>
      )}

      {expanded && permCount > 0 && (
        <div className="mt-3 space-y-2 max-h-48 overflow-y-auto pr-2">
          {rbacCodes.length > 0 && (
            <div className="bg-slate-50 dark:bg-slate-900/50 rounded-lg p-2.5 border border-slate-100 dark:border-slate-700">
              <p className="text-[10px] font-black text-slate-600 dark:text-slate-300 uppercase mb-1.5">RBAC Permissions</p>
              <div className="flex gap-1 flex-wrap">
                {rbacCodes.map((code) => (
                  <span key={code} className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[9px] font-bold border border-slate-200 dark:border-slate-700 font-mono">
                    {code}
                  </span>
                ))}
              </div>
            </div>
          )}
          {permList.length > 0 && (
            <div className="bg-slate-50 dark:bg-slate-900/50 rounded-lg p-2.5 border border-slate-100 dark:border-slate-700">
              <p className="text-[10px] font-black text-slate-600 dark:text-slate-300 uppercase mb-1.5">Permissions</p>
              <div className="flex gap-1 flex-wrap">
                {permList.map((code) => (
                  <span key={code} className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[9px] font-bold border border-slate-200 dark:border-slate-700 font-mono">
                    {code}
                  </span>
                ))}
              </div>
            </div>
          )}
          {Object.entries(permObj).map(([cat, actions]) => (
            <div key={cat} className="bg-slate-50 dark:bg-slate-900/50 rounded-lg p-2.5 border border-slate-100 dark:border-slate-700">
              <p className="text-[10px] font-black text-slate-600 dark:text-slate-300 uppercase mb-1.5">{cat}</p>
              <div className="flex gap-1 flex-wrap">
                {asArray(actions).map((action: any) => (
                  <span key={toText(action)} className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[9px] font-bold border border-slate-200 dark:border-slate-700">
                    {toText(action)}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- AUDIT LOGS ----------
function AuditLogsModule() {
  const { structuredAuditLogs, systemUsers } = useERP();
  const [liveLogs, setLiveLogs] = useState<SystemAuditLog[]>(() => asArray(structuredAuditLogs).map((l: any, i: number) => normalizeAuditLog(l, i) as SystemAuditLog));
  const [refreshing, setRefreshing] = useState(false);
  const [activeFilter, setActiveFilter] = useState<'All' | 'Critical' | 'High' | 'Medium' | 'Low'>('All');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedEvent, setSelectedEvent] = useState<any | null>(null);

  React.useEffect(() => {
    setLiveLogs(asArray(structuredAuditLogs).map((l: any, i: number) => normalizeAuditLog(l, i) as SystemAuditLog));
  }, [structuredAuditLogs]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const res = await fetch('/api/audit/events?limit=500', { credentials: 'include' });
      if (res.ok) {
        const rows = await res.json().catch(() => []);
        setLiveLogs(asArray(rows).map((r: any, i: number) => normalizeAuditLog(r, i) as SystemAuditLog));
      }
    } catch (e) {
      console.error('Failed to refresh audit logs:', e);
    } finally {
      setRefreshing(false);
    }
  };

  const auditEvents = useMemo(() => {
    return liveLogs.map((log: SystemAuditLog) => ({
      id: log.id,
      time: log.timestamp ? log.timestamp.replace('T', ' ').substring(0, 19) : '',
      user: log.userName || 'Unknown',
      action: log.action,
      module: log.module || 'System',
      severity: deriveSeverity(log.action),
      details: log.details || '',
      ip: log.ipAddress || '—',
    }));
  }, [liveLogs]);

  const filtered = auditEvents.filter(e => {
    const matchesFilter = activeFilter === 'All' || e.severity === activeFilter;
    const detailsText = typeof e.details === 'object' ? JSON.stringify(e.details) : String(e.details);
    const matchesSearch = !searchTerm ||
      e.user.toLowerCase().includes(searchTerm.toLowerCase()) ||
      e.action.toLowerCase().includes(searchTerm.toLowerCase()) ||
      detailsText.toLowerCase().includes(searchTerm.toLowerCase());
    return matchesFilter && matchesSearch;
  });

  const handleExportCsv = () => {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['Timestamp', 'User', 'Action', 'Module', 'Severity', 'IP', 'Details'].join(',');
    const rows = filtered.map((e) =>
      [
        esc(e.time),
        esc(e.user),
        esc(e.action),
        esc(e.module),
        esc(e.severity),
        esc(e.ip),
        esc(typeof e.details === 'object' ? JSON.stringify(e.details) : e.details),
      ].join(',')
    );
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const criticalCount = auditEvents.filter(e => e.severity === 'Critical').length;
  const highCount = auditEvents.filter(e => e.severity === 'High').length;
  const mediumCount = auditEvents.filter(e => e.severity === 'Medium').length;
  const lowCount = auditEvents.filter(e => e.severity === 'Low').length;

  const severityCounts: Record<string, number> = { All: auditEvents.length, Critical: criticalCount, High: highCount, Medium: mediumCount, Low: lowCount };

  return (
    <div className="space-y-6 animate-fade-in pt-4">
      <PageHeader
        title="Audit Logs"
        subtitle="System security and activity monitoring"
        icon={FileSearch}
        actions={
          <button className={button.secondary} onClick={handleRefresh} disabled={refreshing}>
            <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} /> {refreshing ? 'Refreshing...' : 'Refresh'}
          </button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard title="Total Events" value={auditEvents.length} icon={Activity} tone="accent" />
        <StatCard title="Critical" value={criticalCount} icon={ShieldAlert} tone="danger" />
        <StatCard title="High Risk" value={highCount} icon={AlertTriangle} tone="warning" />
        <StatCard title="Active Users" value={asArray(systemUsers).filter((u: any) => asObject(u).status === 'Active').length} icon={Users} tone="success" />
      </div>

      <SectionCard title="Filter Events" pad="sm">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div className="flex gap-2 flex-wrap">
            {(['All', 'Critical', 'High', 'Medium', 'Low'] as const).map(f => (
              <button key={f} onClick={() => setActiveFilter(f)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition flex items-center gap-1.5 ${
                  activeFilter === f ? 'bg-slate-950 dark:bg-slate-700 text-white' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}>
                {f}
                <span className={`px-1.5 py-0.5 rounded-full text-[10px] ${activeFilter === f ? 'bg-white/20' : 'bg-slate-100 dark:bg-slate-700 text-slate-500'}`}>{severityCounts[f]}</span>
              </button>
            ))}
          </div>
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input type="text" placeholder="Search audit log..." value={searchTerm} onChange={e => setSearchTerm(e.target.value)}
              className="pl-9 pr-4 py-2 text-sm border border-gray-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-gray-900 dark:text-white outline-none w-48 focus:w-64 transition-all focus:ring-1 focus:ring-[var(--color-accent-operations)]" />
          </div>
          <button type="button" onClick={handleExportCsv} className={button.secondary}>
            <Download size={14} /> Export
          </button>
        </div>
      </SectionCard>

      <SectionCard title="Audit Events" subtitle={`${filtered.length} event${filtered.length !== 1 ? 's' : ''}`} icon={FileSearch} tone="accent" pad="none">
        <div className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-2xl card-shadow overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-900/40 border-b border-gray-200 dark:border-slate-700 text-xs font-bold text-gray-500 uppercase tracking-wider">
                  <th className="text-left px-4 py-3">Timestamp</th>
                  <th className="text-left px-4 py-3">User</th>
                  <th className="text-left px-4 py-3">Action</th>
                  <th className="text-left px-4 py-3 hidden md:table-cell">Details</th>
                  <th className="text-left px-4 py-3 hidden lg:table-cell">Module</th>
                  <th className="text-left px-4 py-3 hidden lg:table-cell">IP</th>
                  <th className="text-left px-4 py-3 text-right">Severity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-slate-700">
                {filtered.map(e => (
                  <tr key={e.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30 transition cursor-pointer group" onClick={() => setSelectedEvent(e)}>
                    <td className="px-4 py-3 font-mono text-gray-500 dark:text-gray-400 text-xs whitespace-nowrap">{e.time}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <div className={`w-6 h-6 rounded-lg bg-gradient-to-br ${getAvatarGradient(e.user)} flex items-center justify-center text-xs font-black text-white`}>{e.user.charAt(0)}</div>
                        <span className="text-gray-900 dark:text-white">{e.user}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-500/10 px-1.5 py-0.5 rounded font-mono uppercase">{e.action}</span>
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-500 dark:text-gray-400 max-w-xs truncate hidden md:table-cell">
                      {typeof e.details === 'object' ? JSON.stringify(e.details).substring(0, 50) + '...' : String(e.details).substring(0, 50) + (String(e.details).length > 50 ? '...' : '')}
                    </td>
                    <td className="px-4 py-3 text-xs font-bold text-gray-400 dark:text-gray-500 uppercase hidden lg:table-cell">{e.module}</td>
                    <td className="px-4 py-3 font-mono text-xs text-gray-400 dark:text-gray-500 hidden lg:table-cell">{e.ip}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {e.severity === 'Critical' ? <Badge tone="danger">Critical</Badge> :
                       e.severity === 'High' ? <Badge tone="danger">High</Badge> :
                       e.severity === 'Medium' ? <Badge tone="warning">Medium</Badge> :
                       <Badge tone="neutral">Low</Badge>}
                    </td>
                  </tr>
                ))}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={7} className="text-center py-12">
                      <div className="flex flex-col items-center gap-2">
                        <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
                          <FileSearch size={20} className="text-slate-300 dark:text-slate-600" />
                        </div>
                        <p className="text-sm text-gray-500 dark:text-gray-400 font-medium">No audit events match your filters</p>
                        <p className="text-xs text-gray-400">Try adjusting severity or search terms</p>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </SectionCard>

      {selectedEvent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setSelectedEvent(null)}>
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 rounded-2xl p-6 shadow-xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-black text-gray-900 dark:text-white">Audit Event Details</h3>
              <button onClick={() => setSelectedEvent(null)} className="text-gray-400 hover:text-gray-700 dark:hover:text-gray-300"><X size={18} /></button>
            </div>
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-medium text-gray-500 dark:text-gray-400">Timestamp</label>
                  <p className="text-sm font-mono text-gray-900 dark:text-white">{selectedEvent.time}</p>
                </div>
                <div>
                  <label className="text-xs font-medium text-gray-500 dark:text-gray-400">User</label>
                  <p className="text-sm text-gray-900 dark:text-white">{selectedEvent.user}</p>
                </div>
                <div>
                  <label className="text-xs font-medium text-gray-500 dark:text-gray-400">Action</label>
                  <p className="text-sm font-mono text-indigo-600 dark:text-indigo-400">{selectedEvent.action}</p>
                </div>
                <div>
                  <label className="text-xs font-medium text-gray-500 dark:text-gray-400">Module</label>
                  <p className="text-sm text-gray-900 dark:text-white">{selectedEvent.module}</p>
                </div>
                <div>
                  <label className="text-xs font-medium text-gray-500 dark:text-gray-400">IP Address</label>
                  <p className="text-sm font-mono text-gray-900 dark:text-white">{selectedEvent.ip}</p>
                </div>
                <div>
                  <label className="text-xs font-medium text-gray-500 dark:text-gray-400">Severity</label>
                  <p className="text-sm">
                    {selectedEvent.severity === 'Critical' ? <Badge tone="danger">Critical</Badge> :
                     selectedEvent.severity === 'High' ? <Badge tone="danger">High</Badge> :
                     selectedEvent.severity === 'Medium' ? <Badge tone="warning">Medium</Badge> :
                     <Badge tone="neutral">Low</Badge>}
                  </p>
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-gray-500 dark:text-gray-400">Details</label>
                <pre className="mt-1 p-3 bg-slate-50 dark:bg-slate-800 rounded-xl text-xs font-mono text-gray-900 dark:text-white overflow-x-auto">
                  {typeof selectedEvent.details === 'object' ? JSON.stringify(selectedEvent.details, null, 2) : selectedEvent.details}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- SECURITY SETTINGS ----------
function SecuritySettingsModule() {
  const { globalHotelSettings, submitGlobalSettingsChange } = useERP();
  const ghs = asObject(globalHotelSettings);
  const boundaries = asObject(ghs.superAdminBoundaries);
  const complexityRank: Record<string, number> = { low: 1, medium: 2, high: 3 };
  const minRank = boundaries.minPasswordComplexity ? (complexityRank[toText(boundaries.minPasswordComplexity)] || 1) : 1;
  const maxAllowedTimeout = num(boundaries.maxSessionTimeout, 0) || 43200;
  const [form, setForm] = useState({
    passwordComplexity: toText(ghs.passwordComplexity) || 'medium',
    forceMfa: ghs.forceMfa ?? false,
    strictPasswordRotation: ghs.strictPasswordRotation ?? false,
    biometricReauth: ghs.biometricReauth ?? false,
    sessionTimeout: String(num(ghs.sessionTimeout, 30) || 30),
    allowedIps: asArray(ghs.allowedIps).map(toText).filter(Boolean).join('\n'),
  });
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'success' | 'error'>('idle');
  const [saveError, setSaveError] = useState<string>('');

  useEffect(() => {
    const nextGhs = asObject(globalHotelSettings);
    setForm({
      passwordComplexity: toText(nextGhs.passwordComplexity) || 'medium',
      forceMfa: Boolean(nextGhs.forceMfa ?? false),
      strictPasswordRotation: Boolean(nextGhs.strictPasswordRotation ?? false),
      biometricReauth: Boolean(nextGhs.biometricReauth ?? false),
      sessionTimeout: String(num(nextGhs.sessionTimeout, 30) || 30),
      allowedIps: asArray(nextGhs.allowedIps).map(toText).filter(Boolean).join('\n'),
    });
  }, [
    globalHotelSettings?.passwordComplexity,
    globalHotelSettings?.forceMfa,
    globalHotelSettings?.strictPasswordRotation,
    globalHotelSettings?.biometricReauth,
    globalHotelSettings?.sessionTimeout,
    globalHotelSettings?.allowedIps,
  ]);

  const handleSave = async () => {
    const parsedTimeout = Math.round(Number(form.sessionTimeout.trim()));
    if (!form.sessionTimeout.trim() || !Number.isFinite(parsedTimeout) || parsedTimeout < 1) {
      setSaveStatus('error');
      setSaveError(`Session timeout must be between 1 and ${maxAllowedTimeout} minutes.`);
      return;
    }
    const clampedTimeout = Math.min(maxAllowedTimeout, parsedTimeout);
    setSaveStatus('saving');
    setSaveError('');
    const ok = await submitGlobalSettingsChange(
      'Security & Authentication Policy',
      `Password complexity: ${form.passwordComplexity}, MFA: ${form.forceMfa ? 'on' : 'off'}, Session timeout: ${clampedTimeout}min, IP whitelist: ${form.allowedIps.split('\n').filter(Boolean).length} entries.`,
      'security-setting',
      {
        passwordComplexity: form.passwordComplexity as any,
        forceMfa: form.forceMfa,
        strictPasswordRotation: form.strictPasswordRotation,
        biometricReauth: form.biometricReauth,
        sessionTimeout: clampedTimeout,
        allowedIps: form.allowedIps.split('\n').map(s => s.trim()).filter(Boolean),
      }
    );
    if (ok) {
      setForm(f => ({ ...f, sessionTimeout: String(clampedTimeout) }));
      setSaveStatus('success');
      setTimeout(() => setSaveStatus('idle'), 2500);
    } else {
      setSaveStatus('error');
      setSaveError('Failed to save security policy. Please verify your permissions and try again.');
    }
  };

  // Compute security strength score
  const numericTimeout = num(form.sessionTimeout, 30);
  const securityChecks = [
    { label: 'Password Complexity', passed: form.passwordComplexity !== 'low', weight: 2 },
    { label: 'MFA Enforcement', passed: form.forceMfa, weight: 3 },
    { label: 'Password Rotation', passed: form.strictPasswordRotation, weight: 1 },
    { label: 'Biometric Re-auth', passed: form.biometricReauth, weight: 1 },
    { label: 'IP Restrictions', passed: form.allowedIps.trim().length > 0, weight: 2 },
    { label: 'Short Session Timeout', passed: numericTimeout > 0 && numericTimeout <= 60, weight: 1 },
  ];
  const maxScore = securityChecks.reduce((s, c) => s + c.weight, 0);
  const currentScore = securityChecks.reduce((s, c) => s + (c.passed ? c.weight : 0), 0);
  const strengthPct = Math.round((currentScore / maxScore) * 100);
  const strengthLabel = strengthPct >= 80 ? 'Strong' : strengthPct >= 50 ? 'Moderate' : 'Weak';
  const strengthColor = strengthPct >= 80 ? 'emerald' : strengthPct >= 50 ? 'amber' : 'rose';

  return (
    <div className="space-y-6 animate-fade-in pt-4 max-w-5xl mx-auto">
      <PageHeader
        title="Security Settings"
        subtitle="Configure authentication policies and security controls"
        icon={Lock}
        actions={
          <button onClick={handleSave} disabled={saveStatus === 'saving'} className={button.primary}>
            {saveStatus === 'saving' ? 'Saving...' : <><Save size={16} /> Save Changes</>}
          </button>
        }
      />

      {saveStatus === 'success' && (
        <div className="p-4 rounded-xl text-sm font-bold flex items-center gap-2 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/20">
          <CheckCircle2 size={16} /> Security policy saved and applied.
        </div>
      )}
      {saveStatus === 'error' && (
        <div className="p-4 rounded-xl text-sm font-bold flex items-center gap-2 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/20">
          <AlertTriangle size={16} /> {saveError || 'Failed to save security policy.'}
        </div>
      )}

      <SectionCard title="Security Posture" subtitle={`Current strength: ${strengthLabel}`} icon={Shield} tone={strengthPct >= 80 ? 'success' : strengthPct >= 50 ? 'warning' : 'danger'} pad="md">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <span className={`text-2xl font-bold ${strengthPct >= 80 ? 'text-emerald-600 dark:text-emerald-400' : strengthPct >= 50 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'}`}>{strengthPct}%</span>
            <span className={`text-sm font-bold ${strengthPct >= 80 ? 'text-emerald-600 dark:text-emerald-400' : strengthPct >= 50 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'}`}>{strengthLabel}</span>
          </div>
        </div>
        <div className="w-full h-2.5 bg-slate-100 dark:bg-slate-700 rounded-full overflow-hidden mb-4">
          <div
            className={`h-full rounded-full transition-all duration-500 ${strengthPct >= 80 ? 'bg-emerald-500' : strengthPct >= 50 ? 'bg-amber-500' : 'bg-rose-500'}`}
            style={{ width: `${strengthPct}%` }}
          />
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
          {securityChecks.map((check, i) => (
            <div key={i} className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-medium ${
              check.passed
                ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-100 dark:border-emerald-500/20 text-emerald-700 dark:text-emerald-400'
                : 'bg-slate-50 dark:bg-slate-900/40 border-slate-100 dark:border-slate-700 text-slate-400 dark:text-slate-500'
            }`}>
              {check.passed
                ? <CheckCircle2 size={14} className="text-emerald-500 shrink-0" />
                : <AlertTriangle size={14} className="text-slate-300 dark:text-slate-600 shrink-0" />}
              {check.label}
            </div>
          ))}
        </div>
      </SectionCard>

      <SectionCard title="Authentication & Password Policies" icon={Lock} tone="accent" pad="md">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-2">
            <label className="text-xs font-medium text-gray-700 dark:text-gray-300">Password Complexity</label>
            <select value={form.passwordComplexity} onChange={e => setForm(f => ({ ...f, passwordComplexity: e.target.value as 'low' | 'medium' | 'high' }))}
              className="w-full px-3 py-2 text-sm border border-gray-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-gray-900 dark:text-white outline-none focus:ring-1 focus:ring-[var(--color-accent-operations)]">
              <option value="low" disabled={minRank > 1}>Low — Minimum 6 characters{minRank > 1 ? ' (Blocked by Super Admin)' : ''}</option>
              <option value="medium" disabled={minRank > 2}>Medium — 8 chars, mixed case & number{minRank > 2 ? ' (Blocked by Super Admin)' : ''}</option>
              <option value="high">High — 12 chars, symbols, no dictionary words</option>
            </select>
            <div className="flex gap-1.5">
              {['low', 'medium', 'high'].map(level => (
                <div key={level} className={`h-1 flex-1 rounded-full ${
                  form.passwordComplexity === level
                    ? level === 'low' ? 'bg-rose-400' : level === 'medium' ? 'bg-amber-400' : 'bg-emerald-400'
                    : 'bg-slate-100'
                }`} />
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <label className="text-xs font-medium text-gray-700 dark:text-gray-300">Session Timeout (minutes)</label>
            <input type="number" min={1} max={maxAllowedTimeout} value={form.sessionTimeout}
              onChange={e => setForm(f => ({ ...f, sessionTimeout: e.target.value }))}
              className="w-full px-3 py-2 text-sm border border-gray-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-gray-900 dark:text-white outline-none focus:ring-1 focus:ring-[var(--color-accent-operations)]" />
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {boundaries?.maxSessionTimeout
                ? `Super Admin cap: 1-${boundaries.maxSessionTimeout} minutes`
                : 'Minutes before idle sign-out (recommended: 30-60 minutes)'}
            </p>
          </div>
        </div>
      </SectionCard>

      <SectionCard title="Multi-Factor Authentication (MFA)" icon={Smartphone} tone="success" pad="md">
        <div className="space-y-1">
          <ToggleRow label="Enforce MFA for all users" description={boundaries?.forceMfa ? 'Locked ON by Super Admin platform policy.' : 'Require authenticator app or SMS OTP at every login.'}
            enabled={boundaries?.forceMfa ? true : form.forceMfa} disabled={Boolean(boundaries?.forceMfa)} onChange={v => setForm(f => ({ ...f, forceMfa: v }))} />
          <ToggleRow label="Biometric Re-authentication" description="Prompt for biometric verification on sensitive actions."
            enabled={form.biometricReauth} onChange={v => setForm(f => ({ ...f, biometricReauth: v }))} />
          <ToggleRow label="Mandatory Password Rotation" description={boundaries?.strictPasswordRotation ? 'Locked ON by Super Admin platform policy.' : 'Force password change every 90 days.'}
            enabled={boundaries?.strictPasswordRotation ? true : form.strictPasswordRotation} disabled={Boolean(boundaries?.strictPasswordRotation)} onChange={v => setForm(f => ({ ...f, strictPasswordRotation: v }))} />
        </div>
      </SectionCard>

      <SectionCard title="IP Access Control" icon={Globe} tone="warning" pad="md">
        <label className="text-xs font-medium text-gray-700 dark:text-gray-300 block mb-2">Allowed IP Addresses (one per line)</label>
        <textarea rows={4} value={form.allowedIps}
          onChange={e => setForm(f => ({ ...f, allowedIps: e.target.value }))}
          placeholder="192.168.1.0/24&#10;10.0.0.5"
          className="w-full px-3 py-2 text-sm border border-gray-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-gray-900 dark:text-white outline-none focus:ring-1 focus:ring-[var(--color-accent-operations)] resize-none font-mono" />
        <div className="flex items-center gap-2 mt-2">
          <div className={`w-1.5 h-1.5 rounded-full ${form.allowedIps.trim() ? 'bg-emerald-500' : 'bg-amber-500'}`} />
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {form.allowedIps.trim() ? `${form.allowedIps.split('\n').filter(Boolean).length} IP range(s) whitelisted` : 'No restrictions — all IPs allowed'}
          </p>
        </div>
      </SectionCard>
    </div>
  );
}

function ToggleRow({ label, description, enabled, disabled, onChange }: { label: string; description?: string; enabled: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3.5 border-b border-gray-100 dark:border-slate-700 last:border-0">
      <div className="flex items-center gap-3 min-w-0">
        <div className={`w-2 h-2 rounded-full shrink-0 ${enabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'}`} />
        <div className="min-w-0">
          <p className="text-sm font-bold text-gray-900 dark:text-white">{label}</p>
          {description && <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{description}</p>}
        </div>
      </div>
      <button type="button" role="switch" aria-checked={enabled} disabled={disabled} onClick={() => !disabled && onChange(!enabled)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${enabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'}`}>
        <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${enabled ? 'translate-x-5' : 'translate-x-0.5'}`} />
      </button>
    </div>
  );
}

// ---------- ADD USER MODAL ----------
function AddUserModal({ onClose, onAddUser, loading }: { onClose: () => void; onAddUser: (userData: any) => void; loading: boolean }) {
  const [formData, setFormData] = useState({
    email: '',
    password: '',
    name: '',
    role: 'member',
    customRoleId: '',
    department: '',
    phone: '',
    forcePasswordChange: true
  });
  const [allRoles, setAllRoles] = useState<any[]>([]);

  React.useEffect(() => {
    const fetchRoles = async () => {
      try {
        const response = await fetch('/api/admin/roles', { credentials: 'include' });
        const result = await response.json().catch(() => ({}));
        if (response.ok) {
          setAllRoles(asArray(asObject(result).roles).map((r: any, i: number) => normalizeRbacRole(r, i)));
        }
      } catch (e) {
        console.error('Failed to fetch roles:', e);
      }
    };
    fetchRoles();
  }, []);

  const systemRoles = allRoles.filter((r: any) => r.source === 'server' || r.isSystem);
  const customRoles = allRoles.filter((r: any) => r.source === 'custom' && !r.isSystem);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onAddUser(formData);
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-2xl w-full max-w-md shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="sticky top-0 bg-white dark:bg-slate-800 px-6 py-4 border-b border-gray-100 dark:border-slate-700 flex justify-between items-center z-10">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-[var(--color-accent-operations)]/10 flex items-center justify-center">
              <UserCircle2 size={16} className="text-[var(--color-accent-operations)]" />
            </div>
            <h3 className="text-base font-black text-gray-900 dark:text-white">Add New User</h3>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition">
            <X size={18} className="text-slate-500 dark:text-slate-400" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="block text-[10px] font-mono uppercase text-slate-400 font-black tracking-widest mb-2">Full Name</label>
            <input
              type="text"
              required
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-300 outline-none transition"
              placeholder="John Doe"
            />
          </div>

          <div>
            <label className="block text-[10px] font-mono uppercase text-slate-400 font-black tracking-widest mb-2">Email</label>
            <input
              type="email"
              required
              value={formData.email}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-300 outline-none transition"
              placeholder="john@company.com"
            />
          </div>

          <div>
            <label className="block text-[10px] font-mono uppercase text-slate-400 font-black tracking-widest mb-2">Password</label>
            <input
              type="password"
              required
              value={formData.password}
              onChange={(e) => setFormData({ ...formData, password: e.target.value })}
              className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-300 outline-none transition"
              placeholder="••••••••"
            />
          </div>

          <div>
            <label className="block text-[10px] font-mono uppercase text-slate-400 font-black tracking-widest mb-2">Role</label>
            <select
              value={formData.customRoleId ? `custom_${formData.customRoleId}` : formData.role}
              onChange={(e) => {
                const val = e.target.value;
                if (val.startsWith('custom_')) {
                  const roleId = val.replace('custom_', '');
                  setFormData({ ...formData, customRoleId: roleId, role: val });
                } else {
                  setFormData({ ...formData, customRoleId: '', role: val });
                }
              }}
              className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-300 outline-none transition"
            >
              <option value="">Select a role...</option>
              {systemRoles.length > 0 && (
                <option disabled>──────────── System Roles ────────────</option>
              )}
              {systemRoles.map((r: any) => (
                <option key={r.id} value={r.name}>{r.display_name || r.name}</option>
              ))}
              {customRoles.length > 0 && (
                <>
                  <option disabled>──────────── Custom Sub-Roles ────────────</option>
                  {DEPARTMENTS.map((dept) => {
                    const deptRoles = customRoles.filter((r: any) => r.department === dept.id);
                    if (deptRoles.length === 0) return null;
                    return (
                      <React.Fragment key={dept.id}>
                        {deptRoles.map((r: any) => (
                          <option key={r.id} value={`custom_${r.id}`}>
                            {dept.icon} {r.roleLabel || r.role_label || r.displayName || r.display_name} ({dept.label})
                          </option>
                        ))}
                      </React.Fragment>
                    );
                  })}
                  {customRoles.filter((r: any) => !r.department).length > 0 && (
                    customRoles.filter((r: any) => !r.department).map((r: any) => (
                      <option key={r.id} value={`custom_${r.id}`}>
                        {r.roleLabel || r.role_label || r.displayName || r.display_name} (General)
                      </option>
                    ))
                  )}
                </>
              )}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-mono uppercase text-slate-400 font-black tracking-widest mb-2">Department</label>
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => setFormData({ ...formData, department: '' })}
                className={`px-2 py-2 rounded-lg border text-[10px] font-bold transition ${
                  !formData.department ? 'bg-slate-100 border-slate-300 text-slate-700' : 'bg-white border-slate-200 text-slate-400 hover:border-slate-300'
                }`}
              >
                General
              </button>
              {DEPARTMENTS.map((dept) => (
                <button
                  key={dept.id}
                  type="button"
                  onClick={() => setFormData({ ...formData, department: dept.id })}
                  className={`flex items-center justify-center gap-1 px-2 py-2 rounded-lg border text-[10px] font-bold transition ${
                    formData.department === dept.id
                      ? 'bg-indigo-50 border-indigo-300 text-indigo-700'
                      : 'bg-white border-slate-200 text-slate-400 hover:border-slate-300'
                  }`}
                >
                  <span>{dept.icon}</span> {dept.label.split(' ')[0]}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-mono uppercase text-slate-400 font-black tracking-widest mb-2">Phone</label>
            <input
              type="tel"
              value={formData.phone}
              onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
              className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-300 outline-none transition"
              placeholder="+251 911 234 567"
            />
          </div>

          <label className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 border border-slate-100 cursor-pointer hover:bg-slate-100/50 transition">
            <input
              type="checkbox"
              id="forcePasswordChange"
              checked={formData.forcePasswordChange}
              onChange={(e) => setFormData({ ...formData, forcePasswordChange: e.target.checked })}
              className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <div>
              <span className="text-xs font-bold text-slate-700 block">Force password change on first login</span>
              <span className="text-[10px] text-slate-400">User will be prompted to set a new password</span>
            </div>
          </label>

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2.5 border border-slate-200 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-50 transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex-1 px-4 py-2.5 bg-indigo-600 text-white rounded-xl text-xs font-bold hover:bg-indigo-700 transition disabled:opacity-50 shadow-sm"
            >
              {loading ? 'Creating...' : 'Create User'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ---------- EDIT USER MODAL ----------
function EditUserModal({ user, onClose, onUpdateUser, loading }: { user: any; onClose: () => void; onUpdateUser: (userData: any) => void; loading: boolean }) {
  const [formData, setFormData] = useState({
    name: user.name || '',
    email: user.email || '',
    role: user.role || 'member',
    customRoleId: user.customRoleId || '',
    department: user.department || '',
    phone: user.mobileNumber || '',
    status: user.status || 'Active'
  });
  const [allRoles, setAllRoles] = useState<any[]>([]);

  React.useEffect(() => {
    const fetchRoles = async () => {
      try {
        const response = await fetch('/api/admin/roles', { credentials: 'include' });
        const result = await response.json().catch(() => ({}));
        if (response.ok) {
          setAllRoles(asArray(asObject(result).roles).map((r: any, i: number) => normalizeRbacRole(r, i)));
        }
      } catch (e) {
        console.error('Failed to fetch roles:', e);
      }
    };
    fetchRoles();
  }, []);

  const systemRoles = allRoles.filter((r: any) => r.source === 'server' || r.isSystem);
  const customRoles = allRoles.filter((r: any) => r.source === 'custom' && !r.isSystem);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateUser(formData);
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-2xl w-full max-w-md shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="sticky top-0 bg-white dark:bg-slate-800 px-6 py-4 border-b border-slate-100 dark:border-slate-700 flex justify-between items-center z-10">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-900/30 flex items-center justify-center">
              <Edit2 size={16} className="text-indigo-600 dark:text-indigo-400" />
            </div>
            <h3 className="text-base font-black text-slate-900 dark:text-white">Edit User</h3>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition">
            <X size={18} className="text-slate-500 dark:text-slate-400" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="block text-[10px] font-mono uppercase text-slate-400 font-black tracking-widest mb-2">Full Name</label>
            <input
              type="text"
              required
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-300 outline-none transition"
              placeholder="John Doe"
            />
          </div>

          <div>
            <label className="block text-[10px] font-mono uppercase text-slate-400 font-black tracking-widest mb-2">Email</label>
            <input
              type="email"
              required
              value={formData.email}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-300 outline-none transition"
              placeholder="john@company.com"
            />
          </div>

          <div>
            <label className="block text-[10px] font-mono uppercase text-slate-400 font-black tracking-widest mb-2">Status</label>
            <select
              value={formData.status}
              onChange={(e) => setFormData({ ...formData, status: e.target.value })}
              className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-300 outline-none transition"
            >
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
              <option value="Pending">Pending</option>
              <option value="Locked">Locked</option>
              <option value="Suspended">Suspended</option>
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-mono uppercase text-slate-400 font-black tracking-widest mb-2">Role</label>
            <select
              value={formData.customRoleId ? `custom_${formData.customRoleId}` : formData.role}
              onChange={(e) => {
                const val = e.target.value;
                if (val.startsWith('custom_')) {
                  const roleId = val.replace('custom_', '');
                  setFormData({ ...formData, customRoleId: roleId, role: val });
                } else {
                  setFormData({ ...formData, customRoleId: '', role: val });
                }
              }}
              className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-300 outline-none transition"
            >
              <option value="">Select a role...</option>
              {systemRoles.length > 0 && (
                <option disabled>──────────── System Roles ────────────</option>
              )}
              {systemRoles.map((r: any) => (
                <option key={r.id} value={r.name}>{r.display_name || r.name}</option>
              ))}
              {customRoles.length > 0 && (
                <>
                  <option disabled>──────────── Custom Sub-Roles ────────────</option>
                  {DEPARTMENTS.map((dept) => {
                    const deptRoles = customRoles.filter((r: any) => r.department === dept.id);
                    if (deptRoles.length === 0) return null;
                    return (
                      <React.Fragment key={dept.id}>
                        {deptRoles.map((r: any) => (
                          <option key={r.id} value={`custom_${r.id}`}>
                            {dept.icon} {r.roleLabel || r.role_label || r.displayName || r.display_name} ({dept.label})
                          </option>
                        ))}
                      </React.Fragment>
                    );
                  })}
                  {customRoles.filter((r: any) => !r.department).length > 0 && (
                    customRoles.filter((r: any) => !r.department).map((r: any) => (
                      <option key={r.id} value={`custom_${r.id}`}>
                        {r.roleLabel || r.role_label || r.displayName || r.display_name} (General)
                      </option>
                    ))
                  )}
                </>
              )}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-mono uppercase text-slate-400 font-black tracking-widest mb-2">Department</label>
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => setFormData({ ...formData, department: '' })}
                className={`px-2 py-2 rounded-lg border text-[10px] font-bold transition ${
                  !formData.department ? 'bg-slate-100 border-slate-300 text-slate-700' : 'bg-white border-slate-200 text-slate-400 hover:border-slate-300'
                }`}
              >
                General
              </button>
              {DEPARTMENTS.map((dept) => (
                <button
                  key={dept.id}
                  type="button"
                  onClick={() => setFormData({ ...formData, department: dept.id })}
                  className={`flex items-center justify-center gap-1 px-2 py-2 rounded-lg border text-[10px] font-bold transition ${
                    formData.department === dept.id
                      ? 'bg-indigo-50 border-indigo-300 text-indigo-700'
                      : 'bg-white border-slate-200 text-slate-400 hover:border-slate-300'
                  }`}
                >
                  <span>{dept.icon}</span> {dept.label.split(' ')[0]}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-mono uppercase text-slate-400 font-black tracking-widest mb-2">Phone</label>
            <input
              type="tel"
              value={formData.phone}
              onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
              className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-300 outline-none transition"
              placeholder="+251 911 234 567"
            />
          </div>

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2.5 border border-slate-200 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-50 transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex-1 px-4 py-2.5 bg-indigo-600 text-white rounded-xl text-xs font-bold hover:bg-indigo-700 transition disabled:opacity-50 shadow-sm"
            >
              {loading ? 'Updating...' : 'Update User'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ---------- ADD ROLE MODAL ----------
const DEPT_CATEGORY_MAP: Record<string, string> = {
  executive: 'executive',
  fnb: 'food_beverage',
  frontoffice: 'front_office',
  housekeeping: 'housekeeping',
  engineering: 'engineering',
  maintenance: 'engineering',
  finance: 'finance',
  hr: 'hr',
  inventory: 'inventory',
  sales: 'sales',
  procurement: 'inventory',
  operations: 'operations',
  security: 'operations',
  admin: 'system_admin',
  transportation: 'operations',
  concierge: 'front_office',
  'spa-wellness': 'operations',
  'banquet-events': 'sales',
  revenue: 'finance',
};

const slugifyRoleName = (display: string, dept?: string) => {
  const base = display.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  if (!base) return '';
  return dept && !base.startsWith(`${dept}_`) ? `${dept}_${base}` : base;
};

function AddRoleModal({ onClose, onAddRole, loading, registry, allPermissions, initialDepartment = '', cloneSource = null }: {
  onClose: () => void;
  onAddRole: (roleData: any) => Promise<string | null> | void;
  loading: boolean;
  registry?: any;
  allPermissions?: any[];
  initialDepartment?: string;
  cloneSource?: any;
}) {
  const initialClonePerms: string[] = cloneSource
    ? (Array.isArray(cloneSource.rbacPermissionCodes)
        ? cloneSource.rbacPermissionCodes
        : Array.isArray(cloneSource.rbacPermissions)
          ? cloneSource.rbacPermissions
          : [])
    : [];
  const initDept = cloneSource
    ? (cloneSource.department || inferRoleDepartment(cloneSource))
    : initialDepartment;

  const [selectedPerms, setSelectedPerms] = useState<Set<string>>(new Set(initialClonePerms));
  const [permSearch, setPermSearch] = useState('');
  const [showAllPerms, setShowAllPerms] = useState(Boolean(cloneSource));
  const [nameTouched, setNameTouched] = useState(Boolean(cloneSource));
  const [formError, setFormError] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    name: cloneSource ? `${cloneSource.name}_custom` : '',
    displayName: cloneSource ? `${cloneSource.displayName || cloneSource.name} (Custom)` : '',
    description: cloneSource ? (cloneSource.description || '') : '',
    roleLabel: cloneSource ? (cloneSource.roleLabel || cloneSource.role_label || '') : '',
    department: initDept,
    category: (DEPT_CATEGORY_MAP[initDept] || cloneSource?.category || 'custom') as string,
    moduleAccess: (cloneSource?.moduleAccess || cloneSource?.module_access || {}) as Record<string, any>,
    isSystemRole: false
  });

  const applyTemplate = (tpl: typeof ROLE_TEMPLATES[number]) => {
    const matchedCodes = (allPermissions || [])
      .filter((p: any) => {
        const code = String(p?.code || '').toLowerCase();
        const mod = String(p?.module || '').toLowerCase();
        return tpl.permissionMatchers.some((m) => code.includes(m) || mod.includes(m));
      })
      .map((p: any) => String(p.code));
    setFormData((prev) => ({
      ...prev,
      department: tpl.department,
      category: DEPT_CATEGORY_MAP[tpl.department] || 'custom',
      displayName: tpl.label,
      name: slugifyRoleName(tpl.label, tpl.department),
      description: tpl.description,
      moduleAccess: tpl.moduleAccess,
    }));
    setNameTouched(false);
    setSelectedPerms(new Set(matchedCodes));
  };

  const handleModuleAccessChange = (moduleId: string, key: 'read' | 'edit', value: boolean) => {
    setFormData(prev => {
      const current = prev.moduleAccess[moduleId];
      const currentAccess = typeof current === 'boolean' ? { read: current, edit: false } : (current || { read: false, edit: false });
      return {
        ...prev,
        moduleAccess: { ...prev.moduleAccess, [moduleId]: { ...currentAccess, [key]: value } }
      };
    });
  };

  const handleDepartmentChange = (deptId: string) => {
    setFormData(prev => ({
      ...prev,
      department: deptId,
      category: DEPT_CATEGORY_MAP[deptId] || 'custom',
      name: !nameTouched && prev.displayName ? slugifyRoleName(prev.displayName, deptId) : prev.name,
    }));
  };

  const filteredPermissions = useMemo(() => {
    const deptPerms = showAllPerms
      ? (allPermissions || [])
      : filterPermissionsByDepartment(allPermissions || [], formData.department, registry);
    const q = permSearch.trim().toLowerCase();
    if (!q) return deptPerms;
    return deptPerms.filter((p: any) =>
      String(p.code || '').toLowerCase().includes(q) ||
      String(p.module || '').toLowerCase().includes(q) ||
      String(p.description || '').toLowerCase().includes(q)
    );
  }, [allPermissions, formData.department, registry, permSearch, showAllPerms]);

  const permissionsByModule = useMemo(() => {
    const grouped: Record<string, any[]> = {};
    for (const perm of filteredPermissions) {
      const mod = perm.module || 'other';
      if (!grouped[mod]) grouped[mod] = [];
      grouped[mod].push(perm);
    }
    return grouped;
  }, [filteredPermissions]);

  const togglePerm = (code: string) => {
    setSelectedPerms(prev => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  const toggleModule = (_module: string, perms: any[]) => {
    const allCodes = perms.map(p => p.code);
    const allSelected = allCodes.every(c => selectedPerms.has(c));
    setSelectedPerms(prev => {
      const next = new Set(prev);
      if (allSelected) {
        allCodes.forEach(c => next.delete(c));
      } else {
        allCodes.forEach(c => next.add(c));
      }
      return next;
    });
  };

  const selectAllFiltered = () => {
    setSelectedPerms(prev => {
      const next = new Set(prev);
      filteredPermissions.forEach((p: any) => next.add(p.code));
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const err = await onAddRole({
      name: formData.name,
      displayName: formData.displayName,
      description: formData.description,
      roleLabel: formData.roleLabel || undefined,
      department: formData.department || undefined,
      category: formData.category,
      moduleAccess: formData.moduleAccess,
      rbacPermissionCodes: Array.from(selectedPerms),
      isSystemRole: formData.isSystemRole
    });
    if (typeof err === 'string' && err) setFormError(err);
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-2xl w-full max-w-2xl shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="sticky top-0 bg-white dark:bg-slate-800 px-6 py-4 border-b border-gray-100 dark:border-slate-700 flex justify-between items-center z-10">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-[var(--color-accent-operations)]/10 flex items-center justify-center">
              <Key size={16} className="text-[var(--color-accent-operations)]" />
            </div>
            <div>
              <h3 className="text-base font-black text-gray-900 dark:text-white">
                {cloneSource ? `Clone "${cloneSource.displayName || cloneSource.name}"` : 'Create Department Role'}
              </h3>
              {cloneSource && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Pre-filled with {selectedPerms.size} permission{selectedPerms.size !== 1 ? 's' : ''} — customize before saving
                </p>
              )}
            </div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition">
            <X size={18} className="text-slate-500 dark:text-slate-400" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {!cloneSource && (
            <div>
              <label className="block text-[10px] font-mono uppercase text-slate-400 font-black tracking-widest mb-2">
                Quick Templates (Optional)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {ROLE_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => applyTemplate(tpl)}
                    title={tpl.description}
                    className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-100 dark:bg-slate-700/80 text-slate-700 dark:text-slate-200 hover:bg-indigo-50 dark:hover:bg-indigo-500/20 hover:text-indigo-700 dark:hover:text-indigo-300 border border-slate-200 dark:border-slate-600 transition"
                  >
                    + {tpl.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-2">
              <AlertTriangle size={14} className="shrink-0" />
              <span>{formError}</span>
            </div>
          )}
          <div>
            <label className="block text-[10px] font-mono uppercase text-slate-400 font-black tracking-widest mb-2">Department</label>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
              {DEPARTMENTS.map((dept) => (
                <button
                  key={dept.id}
                  type="button"
                  onClick={() => handleDepartmentChange(dept.id)}
                  className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-bold transition ${
                    formData.department === dept.id
                      ? `${DEPT_ICON_COLORS[dept.id] || 'bg-indigo-50 border-indigo-300 text-indigo-700'} border-current shadow-sm`
                      : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-600'
                  }`}
                >
                  <span className="text-sm">{dept.icon}</span>
                  <span>{dept.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-[10px] font-mono uppercase text-slate-400 font-black tracking-widest mb-2">Display Name</label>
              <input
                type="text"
                required
                value={formData.displayName}
                onChange={(e) => {
                  const displayName = e.target.value;
                  setFormData(prev => ({
                    ...prev,
                    displayName,
                    name: nameTouched ? prev.name : slugifyRoleName(displayName, prev.department),
                  }));
                }}
                className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-300 outline-none transition"
                placeholder="Waiter"
              />
            </div>
            <div>
              <label className="block text-[10px] font-mono uppercase text-slate-400 font-black tracking-widest mb-2">Role Name (Internal)</label>
              <input
                type="text"
                required
                value={formData.name}
                onChange={(e) => {
                  setNameTouched(true);
                  setFormData({ ...formData, name: e.target.value });
                }}
                className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-300 outline-none font-mono transition"
                placeholder="fnb_waiter"
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-mono uppercase text-slate-400 font-black tracking-widest mb-2">Role Label (e.g. Waiter, Bartender, Chef)</label>
            <input
              type="text"
              value={formData.roleLabel}
              onChange={(e) => setFormData({ ...formData, roleLabel: e.target.value })}
              className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-300 outline-none transition"
              placeholder="Waiter"
            />
          </div>

          <div>
            <label className="block text-[10px] font-mono uppercase text-slate-400 font-black tracking-widest mb-2">Description</label>
            <textarea
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-300 outline-none resize-none transition"
              rows={2}
              placeholder="Role purpose"
            />
          </div>

          <div>
            <label className="block text-[10px] font-mono uppercase text-slate-400 font-black tracking-widest mb-3">Module Access & Permissions</label>
            <ModuleAccessSelector moduleAccess={formData.moduleAccess} onChange={handleModuleAccessChange} department={formData.department} registry={registry} />
          </div>

          {/* RBAC Permissions */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <label className="block text-[10px] font-mono uppercase text-slate-400 font-black tracking-widest">
                RBAC Permissions ({selectedPerms.size} selected)
              </label>
              <div className="flex items-center gap-2">
                {formData.department && (
                  <button
                    type="button"
                    onClick={() => setShowAllPerms((v) => !v)}
                    className={`text-[9px] font-bold px-2 py-0.5 rounded-full border transition ${
                      showAllPerms
                        ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200'
                        : 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border-indigo-200'
                    }`}
                  >
                    {showAllPerms
                      ? 'Showing All Permissions'
                      : `Filtered: ${DEPARTMENTS.find(d => d.id === formData.department)?.label || formData.department} (Show All)`}
                  </button>
                )}
                {filteredPermissions.length > 0 && (
                  <button
                    type="button"
                    onClick={selectAllFiltered}
                    className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    Select all
                  </button>
                )}
                {selectedPerms.size > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedPerms(new Set())}
                    className="text-[10px] font-bold text-slate-500 hover:text-rose-600"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
            <div className="relative mb-3">
              <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={permSearch}
                onChange={(e) => setPermSearch(e.target.value)}
                placeholder="Filter permissions by code or module..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white outline-none focus:border-indigo-400"
              />
            </div>
            <div className="space-y-3 max-h-64 overflow-y-auto pr-2">
              {Object.entries(permissionsByModule).map(([module, perms]) => {
                const allSelected = perms.every((p: any) => selectedPerms.has(p.code));
                const someSelected = perms.some((p: any) => selectedPerms.has(p.code));
                const moduleLabel = getModuleLabel(module, registry);
                return (
                  <div key={module} className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
                    <div
                      className="flex items-center gap-2 px-3 py-2.5 cursor-pointer bg-slate-50 dark:bg-slate-900/60 hover:bg-slate-100 dark:hover:bg-slate-700/60 transition"
                      onClick={() => toggleModule(module, perms)}
                    >
                      <input
                        type="checkbox"
                        checked={allSelected}
                        readOnly
                        className="w-3.5 h-3.5 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 pointer-events-none"
                      />
                      <span className="text-xs font-black text-slate-700 dark:text-slate-200 uppercase tracking-widest">{moduleLabel}</span>
                      <span className={`px-1.5 py-0.5 rounded-full text-[8px] font-black ${someSelected ? 'bg-indigo-100 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300' : 'bg-slate-200 dark:bg-slate-700 text-slate-400'}`}>
                        {perms.filter((p: any) => selectedPerms.has(p.code)).length}/{perms.length}
                      </span>
                    </div>
                    <div className="px-3 pb-3 pt-2 grid grid-cols-2 gap-2">
                      {perms.map((perm: any) => {
                        const parsed = formatPermissionCode(perm.code);
                        return (
                          <label key={perm.code} className="flex items-center gap-2 cursor-pointer group">
                            <input
                              type="checkbox"
                              checked={selectedPerms.has(perm.code)}
                              onChange={() => togglePerm(perm.code)}
                              className="w-3.5 h-3.5 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 shrink-0"
                            />
                            <div className="flex-1 min-w-0">
                              <span className="text-[10px] font-bold text-slate-700 dark:text-slate-200 group-hover:text-slate-900 dark:group-hover:text-white transition block truncate">
                                {parsed.label}
                              </span>
                              <span className="text-[9px] text-slate-400 block truncate font-mono">{perm.code}</span>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
              {Object.keys(permissionsByModule).length === 0 && (
                <div className="text-center py-6">
                  <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-700 flex items-center justify-center mx-auto mb-2">
                    <Lock size={16} className="text-slate-300 dark:text-slate-500" />
                  </div>
                  <p className="text-xs text-slate-400 font-bold">
                    {formData.department
                      ? `No permissions mapped for ${DEPARTMENTS.find(d => d.id === formData.department)?.label || formData.department} department`
                      : 'Select a department to load relevant permissions'}
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="flex gap-3 pt-2 sticky bottom-0 bg-white dark:bg-slate-800 -mx-6 px-6 py-3 border-t border-slate-100 dark:border-slate-700">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2.5 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex-1 px-4 py-2.5 bg-indigo-600 text-white rounded-xl text-xs font-bold hover:bg-indigo-700 transition disabled:opacity-50 shadow-sm"
            >
              {loading ? 'Creating...' : 'Create Role'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ---------- EDIT ROLE MODAL ----------
function EditRoleModal({ role, allPermissions, onClose, onUpdateRole, onCloneRole, loading, registry }: {
  role: any;
  allPermissions: any[];
  onClose: () => void;
  onUpdateRole: (roleId: string, roleData: any) => Promise<string | null> | void;
  onCloneRole?: (role: any) => void;
  loading: boolean;
  registry?: any;
}) {
  const existingPerms: string[] = Array.isArray(role.rbacPermissionCodes)
    ? role.rbacPermissionCodes
    : Array.isArray(role.rbacPermissions)
      ? role.rbacPermissions
      : (Array.isArray(role.permissions)
        ? role.permissions
        : Object.values(role.permissions || {}).flat() as string[]);
  const [selectedPerms, setSelectedPerms] = useState<Set<string>>(new Set(existingPerms));
  const [permSearch, setPermSearch] = useState('');
  const [showAllPerms, setShowAllPerms] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const isReadOnly = Boolean(role.isReadOnly);
  const [formData, setFormData] = useState({
    name: role.name || '',
    displayName: role.displayName || role.display_name || role.name || '',
    description: role.description || '',
    roleLabel: role.roleLabel || role.role_label || '',
    department: role.department || '',
    isActive: role.isActive !== undefined ? role.isActive : role.is_active !== false,
    moduleAccess: role.moduleAccess || role.module_access || {},
  });

  const filteredPermissions = useMemo(() => {
    const deptPerms = showAllPerms
      ? allPermissions
      : filterPermissionsByDepartment(allPermissions, formData.department, registry);
    const q = permSearch.trim().toLowerCase();
    if (!q) return deptPerms;
    return deptPerms.filter((p: any) =>
      String(p.code || '').toLowerCase().includes(q) ||
      String(p.module || '').toLowerCase().includes(q) ||
      String(p.description || '').toLowerCase().includes(q)
    );
  }, [allPermissions, formData.department, registry, permSearch, showAllPerms]);

  const selectAllFiltered = () => {
    if (isReadOnly) return;
    setSelectedPerms(prev => {
      const next = new Set(prev);
      filteredPermissions.forEach((p: any) => next.add(p.code));
      return next;
    });
  };

  const permissionsByModule = useMemo(() => {
    const grouped: Record<string, any[]> = {};
    for (const perm of filteredPermissions) {
      const mod = perm.module || 'other';
      if (!grouped[mod]) grouped[mod] = [];
      grouped[mod].push(perm);
    }
    return grouped;
  }, [filteredPermissions]);

  const togglePerm = (code: string) => {
    if (isReadOnly) return;
    setSelectedPerms(prev => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  const toggleModule = (_module: string, perms: any[]) => {
    if (isReadOnly) return;
    const allCodes = perms.map(p => p.code);
    const allSelected = allCodes.every(c => selectedPerms.has(c));
    setSelectedPerms(prev => {
      const next = new Set(prev);
      if (allSelected) {
        allCodes.forEach(c => next.delete(c));
      } else {
        allCodes.forEach(c => next.add(c));
      }
      return next;
    });
  };

  const handleModuleAccessChange = (moduleId: string, key: 'read' | 'edit', value: boolean) => {
    if (isReadOnly) return;
    setFormData(prev => {
      const newAccess = { ...prev.moduleAccess };
      const existing = newAccess[moduleId];
      if (typeof existing === 'boolean') {
        newAccess[moduleId] = { read: key === 'read' ? value : existing, edit: key === 'edit' ? value : false };
      } else if (existing && typeof existing === 'object') {
        newAccess[moduleId] = { ...existing, [key]: value };
      } else {
        newAccess[moduleId] = { read: key === 'read' ? value : false, edit: key === 'edit' ? value : false };
      }
      return { ...prev, moduleAccess: newAccess };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;
    setFormError(null);
    const err = await onUpdateRole(role.id, {
      name: formData.name,
      displayName: formData.displayName,
      description: formData.description,
      roleLabel: formData.roleLabel || undefined,
      department: formData.department || undefined,
      category: DEPT_CATEGORY_MAP[formData.department] || role.category || 'custom',
      rbacPermissionCodes: Array.from(selectedPerms),
      moduleAccess: formData.moduleAccess,
      is_active: formData.isActive,
    });
    if (typeof err === 'string' && err) setFormError(err);
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-2xl w-full max-w-2xl shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="sticky top-0 bg-white dark:bg-slate-800 px-6 py-4 border-b border-gray-100 dark:border-slate-700 flex justify-between items-center z-10">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-[var(--color-accent-operations)]/10 flex items-center justify-center">
              <Edit2 size={16} className="text-[var(--color-accent-operations)]" />
            </div>
            <h3 className="text-base font-black text-gray-900 dark:text-white">Edit Role</h3>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition">
            <X size={18} className="text-slate-500 dark:text-slate-400" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {isReadOnly && (
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 font-bold">
                <Lock size={14} className="shrink-0" />
                <span>System roles are read-only for tenant admins. Clone it into a custom role to customize permissions.</span>
              </div>
              {onCloneRole && (
                <button
                  type="button"
                  onClick={() => onCloneRole(role)}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold shrink-0 flex items-center gap-1"
                >
                  <Copy size={12} /> Clone Role
                </button>
              )}
            </div>
          )}
          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-2">
              <AlertTriangle size={14} className="shrink-0" />
              <span>{formError}</span>
            </div>
          )}
          <fieldset disabled={isReadOnly} className="space-y-5 disabled:opacity-80">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-[10px] font-mono uppercase text-slate-400 font-black tracking-widest mb-2">Role Name (Internal)</label>
              <input
                type="text"
                required
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-300 outline-none font-mono transition"
              />
            </div>
            <div>
              <label className="block text-[10px] font-mono uppercase text-slate-400 font-black tracking-widest mb-2">Display Name</label>
              <input
                type="text"
                required
                value={formData.displayName}
                onChange={(e) => setFormData({ ...formData, displayName: e.target.value })}
                className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-300 outline-none transition"
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-mono uppercase text-slate-400 font-black tracking-widest mb-2">Description</label>
            <textarea
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-300 outline-none resize-none transition"
              rows={2}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-[10px] font-mono uppercase text-slate-400 font-black tracking-widest mb-2">Department</label>
              <select
                value={formData.department}
                onChange={(e) => setFormData({ ...formData, department: e.target.value })}
                className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-300 outline-none transition"
              >
                <option value="">No department (inferred: {getDepartmentLabel(inferRoleDepartment(role))})</option>
                {DEPARTMENTS.map((dept) => (
                  <option key={dept.id} value={dept.id}>{dept.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-mono uppercase text-slate-400 font-black tracking-widest mb-2">Role Label</label>
              <input
                type="text"
                value={formData.roleLabel}
                onChange={(e) => setFormData({ ...formData, roleLabel: e.target.value })}
                className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-300 outline-none transition"
                placeholder="e.g. Waiter, Bartender"
              />
            </div>
          </div>

          <div>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={formData.isActive}
                onChange={(e) => setFormData({ ...formData, isActive: e.target.checked })}
                className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500"
              />
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">Active</span>
            </label>
          </div>

          {/* Module Access */}
          <div className={isReadOnly ? 'pointer-events-none opacity-80' : ''}>
            <label className="block text-[10px] font-mono uppercase text-slate-400 font-black tracking-widest mb-3">Module Access & Permissions</label>
            <ModuleAccessSelector
              moduleAccess={formData.moduleAccess}
              onChange={handleModuleAccessChange}
              department={formData.department || inferRoleDepartment(role)}
              registry={registry}
            />
          </div>

          {/* RBAC Permissions */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <label className="block text-[10px] font-mono uppercase text-slate-400 font-black tracking-widest">
                RBAC Permissions ({selectedPerms.size} selected)
              </label>
              <div className="flex items-center gap-2">
                {formData.department && (
                  <button
                    type="button"
                    onClick={() => setShowAllPerms((v) => !v)}
                    className={`text-[9px] font-bold px-2 py-0.5 rounded-full border transition ${
                      showAllPerms
                        ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200'
                        : 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border-indigo-200'
                    }`}
                  >
                    {showAllPerms
                      ? 'Showing All Permissions'
                      : `Filtered: ${DEPARTMENTS.find(d => d.id === formData.department)?.label || formData.department} (Show All)`}
                  </button>
                )}
                {filteredPermissions.length > 0 && (
                  <button
                    type="button"
                    onClick={selectAllFiltered}
                    className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    Select all
                  </button>
                )}
                {selectedPerms.size > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedPerms(new Set())}
                    className="text-[10px] font-bold text-slate-500 hover:text-rose-600"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
            <div className="relative mb-3">
              <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={permSearch}
                onChange={(e) => setPermSearch(e.target.value)}
                placeholder="Filter permissions by code or module..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white outline-none focus:border-indigo-400"
              />
            </div>
            <div className="space-y-3 max-h-64 overflow-y-auto pr-2">
              {Object.entries(permissionsByModule).map(([module, perms]) => {
                const allSelected = perms.every((p: any) => selectedPerms.has(p.code));
                const someSelected = perms.some((p: any) => selectedPerms.has(p.code));
                const moduleLabel = getModuleLabel(module, registry);
                return (
                  <div key={module} className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
                    <div
                      className={`flex items-center gap-2 px-3 py-2.5 bg-slate-50 dark:bg-slate-900/60 transition ${isReadOnly ? 'cursor-default' : 'cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-700/60'}`}
                      onClick={() => toggleModule(module, perms)}
                    >
                      <input
                        type="checkbox"
                        checked={allSelected}
                        readOnly
                        className="w-3.5 h-3.5 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 pointer-events-none"
                      />
                      <span className="text-xs font-black text-slate-700 dark:text-slate-200 uppercase tracking-widest">{moduleLabel}</span>
                      <span className={`px-1.5 py-0.5 rounded-full text-[8px] font-black ${someSelected ? 'bg-indigo-100 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300' : 'bg-slate-200 dark:bg-slate-700 text-slate-400'}`}>
                        {perms.filter((p: any) => selectedPerms.has(p.code)).length}/{perms.length}
                      </span>
                    </div>
                    <div className="px-3 pb-3 pt-2 grid grid-cols-2 gap-2">
                      {perms.map((perm: any) => {
                        const parsed = formatPermissionCode(perm.code);
                        return (
                          <label key={perm.code} className={`flex items-center gap-2 group ${isReadOnly ? 'cursor-default' : 'cursor-pointer'}`}>
                            <input
                              type="checkbox"
                              checked={selectedPerms.has(perm.code)}
                              onChange={() => togglePerm(perm.code)}
                              className="w-3.5 h-3.5 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 shrink-0"
                            />
                            <div className="flex-1 min-w-0">
                              <span className="text-[10px] font-bold text-slate-700 dark:text-slate-200 group-hover:text-slate-900 dark:group-hover:text-white transition block truncate">
                                {parsed.label}
                              </span>
                              <span className="text-[9px] text-slate-400 block truncate font-mono">{perm.code}</span>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
              {Object.keys(permissionsByModule).length === 0 && (
                <div className="text-center py-6">
                  <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-700 flex items-center justify-center mx-auto mb-2">
                    <Lock size={16} className="text-slate-300 dark:text-slate-500" />
                  </div>
                  <p className="text-xs text-slate-400 font-bold">
                    {formData.department
                      ? `No permissions mapped for ${DEPARTMENTS.find(d => d.id === formData.department)?.label || formData.department} department`
                      : 'Select a department to load relevant permissions'}
                  </p>
                </div>
              )}
            </div>
          </div>
          </fieldset>

          <div className="flex gap-3 pt-2 sticky bottom-0 bg-white dark:bg-slate-800 -mx-6 px-6 py-3 border-t border-slate-100 dark:border-slate-700">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2.5 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition"
            >
              {isReadOnly ? 'Close' : 'Cancel'}
            </button>
            {!isReadOnly && (
              <button
                type="submit"
                disabled={loading}
                className="flex-1 px-4 py-2.5 bg-indigo-600 text-white rounded-xl text-xs font-bold hover:bg-indigo-700 transition disabled:opacity-50 shadow-sm"
              >
                {loading ? 'Saving...' : 'Save Changes'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
