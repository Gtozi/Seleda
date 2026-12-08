import { useMemo, useState } from 'react';
import {
  Search, Download, Key, Shield, Check, Lock, Loader2,
} from 'lucide-react';
import {
  DEPARTMENTS,
  formatPermissionCode,
  getModuleLabel,
} from '../../Shared/PermissionChecklist';
import { asArray } from '../shared/apiSafety';

export interface RoleTemplate {
  id: string;
  label: string;
  description: string;
  department: string;
  moduleAccess: Record<string, { read: boolean; edit: boolean; admin?: boolean }>;
  permissionMatchers: string[];
}

export const ROLE_TEMPLATES: RoleTemplate[] = [
  {
    id: 'shift_supervisor',
    label: 'Shift Supervisor',
    description: 'Supervises daily front-desk, housekeeping, and guest-service shift operations without system-admin access.',
    department: 'frontoffice',
    moduleAccess: {
      frontoffice: { read: true, edit: true },
      housekeeping: { read: true, edit: true },
      concierge: { read: true, edit: true },
      reports: { read: true, edit: false },
    },
    permissionMatchers: ['frontoffice', 'bookings', 'rooms', 'guests', 'housekeeping', 'concierge', 'reports:read'],
  },
  {
    id: 'front_desk_agent',
    label: 'Front Desk Agent',
    description: 'Handles check-in, check-out, reservations, guest folios, and room assignments.',
    department: 'frontoffice',
    moduleAccess: {
      frontoffice: { read: true, edit: true },
      concierge: { read: true, edit: false },
    },
    permissionMatchers: ['bookings:', 'rooms:read', 'rooms:update', 'guests:', 'frontoffice'],
  },
  {
    id: 'fb_server_cashier',
    label: 'F&B Server / Cashier',
    description: 'Manages POS orders, table seating, room service delivery, and outlet billing.',
    department: 'fnb',
    moduleAccess: {
      fnb: { read: true, edit: true },
    },
    permissionMatchers: ['pos_sales', 'pos_reports:read', 'fnb', 'fb', 'kitchen', 'orders'],
  },
  {
    id: 'housekeeping_lead',
    label: 'Housekeeping Lead',
    description: 'Assigns room attendant boards, updates room inspection status, and tracks linen/amenity stock.',
    department: 'housekeeping',
    moduleAccess: {
      housekeeping: { read: true, edit: true },
      engineering: { read: true, edit: false },
    },
    permissionMatchers: ['housekeeping', 'rooms:read', 'rooms:update', 'hk'],
  },
  {
    id: 'dept_auditor',
    label: 'Read-Only Dept Auditor',
    description: 'Inspects department ledgers, reports, and audit logs without modifying operational records.',
    department: 'finance',
    moduleAccess: {
      finance: { read: true, edit: false },
      reports: { read: true, edit: false },
      audit: { read: true, edit: false },
    },
    permissionMatchers: [':read', 'reports:', 'audit:'],
  },
];

const SYSTEM_ROLE_DEPT_KEYWORDS: Array<{ keywords: string[]; dept: string }> = [
  { keywords: ['concierge', 'bell', 'valet'], dept: 'concierge' },
  { keywords: ['front_office', 'frontoffice', 'fo_', 'front_desk', 'reception', 'night_audit', 'reservations'], dept: 'frontoffice' },
  { keywords: ['housekeeping', 'hk_', 'laundry', 'linen', 'room_attendant'], dept: 'housekeeping' },
  { keywords: ['fnb', 'fb_', 'food', 'beverage', 'kitchen', 'chef', 'barista', 'restaurant', 'steward', 'pos'], dept: 'fnb' },
  { keywords: ['banquet', 'catering'], dept: 'banquet-events' },
  { keywords: ['spa', 'wellness', 'therapist', 'fitness'], dept: 'spa-wellness' },
  { keywords: ['engineering', 'maintenance', 'facility', 'hvac', 'technician'], dept: 'engineering' },
  { keywords: ['finance', 'fin_', 'account', 'billing', 'controller', 'treasury', 'payroll'], dept: 'finance' },
  { keywords: ['hr', 'human_resource', 'people', 'talent', 'recruiter'], dept: 'hr' },
  { keywords: ['procurement', 'purchasing', 'buyer', 'vendor', 'receiving'], dept: 'procurement' },
  { keywords: ['inventory', 'store', 'warehouse', 'stock'], dept: 'inventory' },
  { keywords: ['revenue', 'yield', 'pricing'], dept: 'revenue' },
  { keywords: ['sales', 'marketing', 'crm'], dept: 'sales' },
  { keywords: ['transport', 'fleet', 'driver', 'shuttle'], dept: 'transportation' },
  { keywords: ['security', 'guard'], dept: 'security' },
  { keywords: ['admin', 'system_admin', 'sysadmin', 'it_'], dept: 'admin' },
  { keywords: ['executive', 'gm', 'general_manager', 'owner', 'director', 'ceo'], dept: 'executive' },
  { keywords: ['operations', 'ops', 'duty_manager', 'manager', 'supervisor', 'staff', 'member', 'contractor'], dept: 'operations' },
];

/**
 * Resolves a role's canonical department ID (`DEPARTMENTS[*].id`).
 * Uses `role.department` when explicitly set (normalizing common aliases),
 * otherwise infers it from `role.name` / `role.displayName` for system roles.
 */
export function inferRoleDepartment(role: any): string {
  const explicit = String(role?.department || '').trim().toLowerCase();
  if (explicit) {
    if (explicit === 'front_office' || explicit === 'front-office') return 'frontoffice';
    if (explicit === 'fb' || explicit === 'food_beverage' || explicit === 'food-beverage') return 'fnb';
    if (explicit === 'spa') return 'spa-wellness';
    if (explicit === 'banquet' || explicit === 'events') return 'banquet-events';
    if (explicit === 'maintenance') return 'engineering';
    return explicit;
  }

  const haystack = `${String(role?.name || '')} ${String(role?.displayName || role?.display_name || '')}`.toLowerCase();
  if (!haystack.trim()) return 'operations';

  for (const rule of SYSTEM_ROLE_DEPT_KEYWORDS) {
    if (rule.keywords.some((kw) => haystack.includes(kw))) {
      return rule.dept;
    }
  }
  return 'operations';
}

export function getDepartmentLabel(deptId: string): string {
  const found = DEPARTMENTS.find((d) => d.id === deptId);
  return found ? found.label : deptId;
}

interface InteractiveRoleMatrixProps {
  roles: any[];
  allPermissions: any[];
  togglingKey: string | null;
  onTogglePermission: (role: any, permCode: string) => void;
  onSelectRole: (role: any) => void;
  registry?: any;
}

export function InteractiveRoleMatrix({
  roles,
  allPermissions,
  togglingKey,
  onTogglePermission,
  onSelectRole,
  registry = null,
}: InteractiveRoleMatrixProps) {
  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('all');

  const permModules = useMemo(() => {
    const mods = new Set<string>();
    for (const p of allPermissions) {
      if (p?.module) mods.add(String(p.module));
    }
    return Array.from(mods).sort();
  }, [allPermissions]);

  const filteredPermissions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allPermissions.filter((p) => {
      const modMatch = moduleFilter === 'all' || String(p?.module || '') === moduleFilter;
      if (!modMatch) return false;
      if (!q) return true;
      return (
        String(p?.code || '').toLowerCase().includes(q) ||
        String(p?.description || '').toLowerCase().includes(q) ||
        String(p?.module || '').toLowerCase().includes(q)
      );
    });
  }, [allPermissions, search, moduleFilter]);

  const exportCsv = () => {
    const headers = [
      'Module',
      'Permission Code',
      'Description',
      ...roles.map((r) => `${r.displayName || r.name} (${r.name})`),
    ];
    const escapeCell = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = filteredPermissions.map((perm) => {
      const code = String(perm.code);
      const roleCells = roles.map((r) =>
        r.isSuperuser || asArray(r.rbacPermissionCodes).includes(code) ? 'YES' : 'NO'
      );
      return [perm.module || 'general', code, perm.description || '', ...roleCells].map(escapeCell).join(',');
    });
    const csv = [headers.map(escapeCell).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `rbac-permission-matrix-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (roles.length === 0) {
    return (
      <div className="bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
        No roles match the current filters. Adjust your search or department filter to view the permission matrix.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Matrix Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-slate-800/70 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter permission code or description..."
              className="w-full pl-9 pr-3 py-1.5 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <select
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value)}
            className="px-3 py-1.5 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
          >
            <option value="all">All Modules ({permModules.length})</option>
            {permModules.map((m) => (
              <option key={m} value={m}>{getModuleLabel(m, registry)}</option>
            ))}
          </select>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Showing {filteredPermissions.length} of {allPermissions.length} permissions · Click editable cells to toggle
          </span>
        </div>

        <button
          type="button"
          onClick={exportCsv}
          className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5"
        >
          <Download className="w-3.5 h-3.5" />
          Export CSV
        </button>
      </div>

      {/* Matrix Table */}
      <div className="bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto max-h-[600px]">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-20 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700">
              <tr>
                <th className="sticky left-0 z-30 bg-slate-50 dark:bg-slate-900 px-4 py-3 text-xs font-bold uppercase text-slate-600 dark:text-slate-300 border-r border-slate-200 dark:border-slate-700 min-w-[260px]">
                  Permission ({filteredPermissions.length})
                </th>
                {roles.map((role) => (
                  <th
                    key={role.id}
                    className="px-3 py-2.5 text-center border-r border-slate-100 dark:border-slate-800 min-w-[125px] max-w-[155px]"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectRole(role)}
                      className="group inline-flex flex-col items-center gap-0.5 hover:text-blue-600 dark:hover:text-blue-400"
                      title={`Click to ${role.isReadOnly ? 'view' : 'edit'} ${role.displayName || role.name}`}
                    >
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 truncate max-w-[130px]">
                        {role.displayName || role.name}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                        {role.isReadOnly && <Lock className="w-2.5 h-2.5 text-amber-500" />}
                        {role.isSuperuser ? 'All perms' : `${asArray(role.rbacPermissionCodes).length} perms`}
                      </span>
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">
              {filteredPermissions.length === 0 ? (
                <tr>
                  <td colSpan={roles.length + 1} className="px-4 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    No permissions match your search criteria.
                  </td>
                </tr>
              ) : (
                filteredPermissions.map((perm) => {
                  const code = String(perm.code);
                  const parsed = formatPermissionCode(code);
                  return (
                    <tr key={code} className="hover:bg-slate-50/70 dark:hover:bg-slate-700/30">
                      <td className="sticky left-0 z-10 bg-white dark:bg-slate-800 px-4 py-2.5 border-r border-slate-200 dark:border-slate-700">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                            {perm.module || 'general'}
                          </span>
                          <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 font-mono">
                            {code}
                          </span>
                          {parsed.label && parsed.label !== code && (
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                              ({parsed.label})
                            </span>
                          )}
                        </div>
                        {perm.description && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1">
                            {perm.description}
                          </div>
                        )}
                      </td>
                      {roles.map((role) => {
                        const hasPerm = Boolean(role.isSuperuser) || asArray(role.rbacPermissionCodes).includes(code);
                        const readOnly = Boolean(role.isReadOnly || role.isSuperuser);
                        const cellKey = `${role.id}::${code}`;
                        const busy = togglingKey === cellKey;
                        return (
                          <td
                            key={cellKey}
                            className="px-2 py-2 text-center border-r border-slate-100 dark:border-slate-800"
                          >
                            <button
                              type="button"
                              disabled={readOnly || busy}
                              onClick={() => onTogglePermission(role, code)}
                              title={
                                readOnly
                                  ? `${role.displayName || role.name} is read-only (clone to customize)`
                                  : `Click to ${hasPerm ? 'revoke' : 'grant'} ${code} for ${role.displayName || role.name}`
                              }
                              className={`w-7 h-7 mx-auto rounded-lg flex items-center justify-center transition ${
                                busy
                                  ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-600'
                                  : hasPerm
                                    ? readOnly
                                      ? 'bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 cursor-default'
                                      : 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-200 dark:hover:bg-emerald-800/60'
                                    : readOnly
                                      ? 'text-slate-300 dark:text-slate-600 cursor-default'
                                      : 'text-slate-300 dark:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-600 dark:hover:text-slate-300'
                              }`}
                            >
                              {busy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : hasPerm ? (
                                <Check className="w-4 h-4 stroke-[2.5]" />
                              ) : (
                                <span className="text-xs">—</span>
                              )}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

interface PermissionsCatalogViewProps {
  allPermissions: any[];
  roles: any[];
  onSelectRole: (role: any) => void;
  registry?: any;
}

export function PermissionsCatalogView({
  allPermissions,
  roles,
  onSelectRole,
  registry = null,
}: PermissionsCatalogViewProps) {
  const [search, setSearch] = useState('');
  const [selectedModule, setSelectedModule] = useState('all');

  const modules = useMemo(() => {
    const map = new Map<string, any[]>();
    const q = search.trim().toLowerCase();
    for (const perm of allPermissions) {
      const mod = String(perm?.module || 'general');
      if (selectedModule !== 'all' && mod !== selectedModule) continue;
      if (q) {
        const hit =
          String(perm?.code || '').toLowerCase().includes(q) ||
          String(perm?.description || '').toLowerCase().includes(q) ||
          mod.toLowerCase().includes(q);
        if (!hit) continue;
      }
      if (!map.has(mod)) map.set(mod, []);
      map.get(mod)!.push(perm);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [allPermissions, search, selectedModule]);

  const moduleNames = useMemo(() => {
    const s = new Set<string>();
    allPermissions.forEach((p) => { if (p?.module) s.add(String(p.module)); });
    return Array.from(s).sort();
  }, [allPermissions]);

  const rolesByCode = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const role of roles) {
      for (const code of asArray(role.rbacPermissionCodes)) {
        const key = String(code);
        if (!map.has(key)) map.set(key, []);
        map.get(key)!.push(role);
      }
    }
    return map;
  }, [roles]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 bg-slate-50 dark:bg-slate-800/70 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search permission codes, modules, or descriptions..."
            className="w-full pl-9 pr-3 py-1.5 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder-slate-400"
          />
        </div>
        <select
          value={selectedModule}
          onChange={(e) => setSelectedModule(e.target.value)}
          className="px-3 py-1.5 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
        >
          <option value="all">All Modules ({moduleNames.length})</option>
          {moduleNames.map((m) => (
            <option key={m} value={m}>{getModuleLabel(m, registry)}</option>
          ))}
        </select>
        <span className="text-xs text-slate-500 dark:text-slate-400 ml-auto">
          {allPermissions.length} total permissions registered
        </span>
      </div>

      {modules.length === 0 ? (
        <div className="bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
          No permissions found matching your filter.
        </div>
      ) : (
        <div className="space-y-4">
          {modules.map(([mod, perms]) => (
            <div key={mod} className="bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Key className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <span className="text-sm font-bold text-slate-800 dark:text-slate-100">
                    {getModuleLabel(mod, registry)}
                  </span>
                  <span className="text-[11px] font-mono text-slate-400">({mod})</span>
                </div>
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {perms.length} permission{perms.length === 1 ? '' : 's'}
                </span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-700/60">
                {perms.map((perm) => {
                  const code = String(perm.code);
                  const parsed = formatPermissionCode(code);
                  const holders = rolesByCode.get(code) || [];
                  return (
                    <div key={code} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50/70 dark:hover:bg-slate-700/30">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <code className="text-xs font-bold text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-slate-700 px-2 py-0.5 rounded">
                            {code}
                          </code>
                          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                            {parsed.label}
                          </span>
                        </div>
                        {perm.description && (
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{perm.description}</p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 sm:justify-end shrink-0 max-w-md">
                        {holders.length === 0 ? (
                          <span className="text-[11px] italic text-slate-400 dark:text-slate-500">
                            Unassigned
                          </span>
                        ) : (
                          holders.map((role) => (
                            <button
                              key={role.id}
                              type="button"
                              onClick={() => onSelectRole(role)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition"
                              title={`Open ${role.displayName || role.name}`}
                            >
                              <Shield className="w-2.5 h-2.5" />
                              {role.displayName || role.name}
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
