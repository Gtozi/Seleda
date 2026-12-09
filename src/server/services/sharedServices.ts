/**
 * Shared server-side services and helpers
 * Extracted from server.ts for route module use (Step 4.1)
 */
import { hasSupabaseAdminConfig, supabaseAdmin } from '../supabaseAdmin';
import type { User } from '../../types/erp';
import { resolvePolicy, type PasswordPolicy } from '../../lib/passwordPolicy';
import { extractRolePermissionCodes } from '../authHelpers';

type AllowedTab = NonNullable<User['allowedTabs']>[number];

let cachedGlobalSettingsColumns: Set<string> | null = null;

const RESPONSE_ONLY_SETTINGS_KEYS = new Set([
  'super_admin_boundaries',
  'super_admin_locked_toggles',
]);

export async function getGlobalSettingsColumns(): Promise<Set<string>> {
  if (cachedGlobalSettingsColumns && cachedGlobalSettingsColumns.size > 0) {
    return cachedGlobalSettingsColumns;
  }
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return new Set();
  try {
    const { data, error } = await supabaseAdmin.rpc('get_table_columns', { p_table_name: 'global_settings' });
    if (error || !data) { console.warn('Failed to fetch global_settings columns:', error); return new Set(); }
    const columns = Array.isArray(data) ? data.map((row: any) => row.column_name).filter(Boolean) : [];
    if (columns.length > 0) {
      cachedGlobalSettingsColumns = new Set(columns);
    }
    return cachedGlobalSettingsColumns || new Set();
  } catch (e) { console.warn('Error fetching global_settings columns:', e); return new Set(); }
}

export async function filterKnownColumns(obj: Record<string, any>): Promise<Record<string, any>> {
  const allowedColumns = await getGlobalSettingsColumns();
  const result: Record<string, any> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (RESPONSE_ONLY_SETTINGS_KEYS.has(key)) continue;
    if (allowedColumns.size === 0 || allowedColumns.has(key)) {
      result[key] = value;
    }
  }
  return result;
}

export function camelToSnakeRecord(obj: Record<string, any>): Record<string, any> {
  const result: Record<string, any> = {};
  for (const [key, value] of Object.entries(obj)) {
    const snake = key.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
    result[snake] = value;
  }
  return result;
}

export function snakeToCamelRecord(obj: Record<string, any>): Record<string, any> {
  const result: Record<string, any> = {};
  for (const [key, value] of Object.entries(obj)) {
    const camel = key.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
    result[camel] = value;
  }
  return result;
}

export function rangesOverlap(aIn: string, aOut: string, bIn: string, bOut: string): boolean {
  const aStart = new Date(aIn).getTime();
  const aEnd = new Date(aOut).getTime();
  const bStart = new Date(bIn).getTime();
  const bEnd = new Date(bOut).getTime();
  if ([aStart, aEnd, bStart, bEnd].some(t => isNaN(t))) return false;
  return aStart < bEnd && bStart < aEnd;
}

const NON_BLOCKING_STATUSES = new Set([
  'Cancelled', 'Canceled', 'NoShow', 'No Show', 'CheckedOut', 'Checked Out',
]);

/**
 * Returns true if a reservation holds/consumes room inventory.
 * Active statuses (Confirmed, Reserved, Pending, Guaranteed, CheckedIn/InHouse)
 * always block; Direct Website Waitlisted bookings also hold inventory until
 * paid or cancelled.
 */
export function isBlockingReservation(res: any): boolean {
  const status = String(res?.status || '').trim();
  if (!status || NON_BLOCKING_STATUSES.has(status)) return false;
  if (status === 'Waitlisted') return res?.channel === 'Direct Website';
  return true;
}

export function getTypeAvailability(
  roomTypeId: string, checkInDate: string, checkOutDate: string,
  rooms: any[], reservations: any[], excludeReservationId?: string, requestedQuantity: number = 1
) {
  // Sellable capacity excludes rooms that are physically unavailable
  // (Out of Order / Out of Service / Maintenance).
  const UNSELLABLE_STATUSES = new Set(['Out of Order', 'Out of Service', 'Maintenance']);
  const capacity = rooms.filter((r: any) =>
    r.room_type_id === roomTypeId && !UNSELLABLE_STATUSES.has(r.status)
  ).length;

  const overlapping = reservations.filter((res: any) =>
    res.id !== excludeReservationId &&
    res.room_type_id === roomTypeId &&
    isBlockingReservation(res) &&
    rangesOverlap(checkInDate, checkOutDate, res.check_in_date, res.check_out_date)
  );

  // Compute peak concurrent occupancy per night across [checkInDate, checkOutDate)
  // so sequential non-overlapping bookings (e.g. Dec 1-3 and Dec 3-5) do not
  // double-count against capacity.
  let maxBooked = 0;
  const start = new Date(checkInDate);
  const end = new Date(checkOutDate);
  if (!isNaN(start.getTime()) && !isNaN(end.getTime()) && start < end) {
    const cursor = new Date(start);
    let guard = 0;
    while (cursor < end && guard < 366) {
      const nightStart = cursor.toISOString().slice(0, 10);
      cursor.setUTCDate(cursor.getUTCDate() + 1);
      const nightEnd = cursor.toISOString().slice(0, 10);
      let nightCount = 0;
      for (const res of overlapping) {
        if (rangesOverlap(nightStart, nightEnd, res.check_in_date, res.check_out_date)) {
          nightCount++;
        }
      }
      if (nightCount > maxBooked) maxBooked = nightCount;
      guard++;
    }
  } else {
    maxBooked = overlapping.length;
  }

  const available = Math.max(0, capacity - maxBooked);
  return { roomTypeId, capacity, booked: maxBooked, available, can_book: available >= requestedQuantity };
}

export function getRoomImageUrl(type: string): string {
  const map: Record<string, string> = {
    Single: 'https://images.unsplash.com/photo-1590490360182-c33d57733427?auto=format&fit=crop&q=80&w=1200',
    Double: 'https://images.unsplash.com/photo-1582719508461-905c673771fd?auto=format&fit=crop&q=80&w=1200',
    Deluxe: 'https://images.unsplash.com/photo-1590490360182-c33d57733427?auto=format&fit=crop&q=80&w=1200',
    Suite: 'https://images.unsplash.com/photo-1582719508461-905c673771fd?auto=format&fit=crop&q=80&w=1200',
    Penthouse: 'https://images.unsplash.com/photo-1631049307264-da0ec9d70304?auto=format&fit=crop&q=80&w=1200',
  };
  return map[type] || map.Deluxe;
}

export function findAvailableRoomForReservation(
  res: any, rooms: any[], reservations: any[], excludeRoomKeys: Set<string> = new Set()
): string | null {
  const unavailableRoomNumbers = new Set<string>(
    reservations
      .filter((r: any) =>
        r.id !== res.id && r.room_number && r.room_type_id === res.room_type_id &&
        isBlockingReservation(r) &&
        rangesOverlap(res.check_in_date, res.check_out_date, r.check_in_date, r.check_out_date)
      )
      .map((r: any) => String(r.room_number))
  );
  const UNSELLABLE_STATUSES = new Set(['Out of Order', 'Out of Service', 'Maintenance']);
  const propKey = res.property_id || '';
  const candidates = rooms.filter((r: any) =>
    r.room_type_id === res.room_type_id &&
    (!res.property_id || !r.property_id || r.property_id === res.property_id) &&
    !UNSELLABLE_STATUSES.has(r.status) &&
    !unavailableRoomNumbers.has(String(r.number)) &&
    !excludeRoomKeys.has(`${propKey}:${r.number}`) &&
    !excludeRoomKeys.has(String(r.number))
  );
  if (candidates.length === 0) return null;
  // Prefer Vacant Clean, then by room number for deterministic assignment.
  candidates.sort((a: any, b: any) => {
    const aClean = a.status === 'Vacant Clean' ? 0 : 1;
    const bClean = b.status === 'Vacant Clean' ? 0 : 1;
    if (aClean !== bClean) return aClean - bClean;
    return String(a.number).localeCompare(String(b.number), undefined, { numeric: true });
  });
  return candidates[0].number;
}

export function deriveLegacyPermissions(permissionCodes: string[]): { allowedTabs: AllowedTab[]; allowedSettings: Record<string, boolean> } {
  const allowedTabs = new Set<AllowedTab>();
  const allowedSettings: Record<string, boolean> = {};
  const tabMapping: Record<string, AllowedTab[]> = {
    'rates:view': ['finance'], 'rates:update': ['finance'],
    'room:status:update': ['housekeeping', 'maintenance'],
    'folio:charge:add': ['finance'], 'folio:charge:void': ['finance'],
    'folio:payment:add': ['finance'], 'folio:payment:void': ['finance'],
    'users:manage': ['admin', 'hr'], 'roles:manage': ['admin'],
    'audit:view': ['admin', 'finance'],
    'settings:update': ['admin', 'settings'], 'settings:tax:update': ['admin', 'finance'],
    'reports:view': ['finance', 'executive'], 'reports:export': ['finance', 'executive'],
    'inventory:view': ['inventory'], 'inventory:manage': ['inventory'],
    'procurement:view': ['procurement'], 'procurement:manage': ['procurement'],
    'hr:view': ['hr'], 'hr:manage': ['hr'],
  };
  const settingMapping: Record<string, string> = {
    'rates:view': 'viewRatePlans', 'rates:update': 'editRatePlans',
    'room:status:update': 'viewRoomOutlook', 'reservation:create': 'viewRoomOutlook',
    'reservation:check_in': 'viewRoomOutlook', 'users:manage': 'manageUserAccounts',
    'settings:update': 'editGlobalSettings', 'settings:tax:update': 'adjustHotelTaxes',
    'folio:payment:void': 'voidTransactions', 'audit:view': 'accessAuditLogs',
  };
  for (const code of permissionCodes) {
    const tabs = tabMapping[code]; if (tabs) tabs.forEach(t => allowedTabs.add(t));
    const setting = settingMapping[code]; if (setting) allowedSettings[setting] = true;
  }
  return { allowedTabs: Array.from(allowedTabs), allowedSettings };
}

export async function enrichUserWithDerivedPermissions(user: User): Promise<User> {
  // Fallback mode: provide default permissions based on role
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    const roleToTab: Record<string, AllowedTab[]> = {
      // Front Office
      'frontoffice': ['frontoffice', 'settings'],
      'front office manager': ['frontoffice', 'settings'],
      'front_office_manager': ['frontoffice', 'settings'],
      'fo_manager': ['frontoffice', 'settings'],
      // Housekeeping
      'housekeeping': ['housekeeping', 'settings'],
      'housekeeping_manager': ['housekeeping', 'settings'],
      'hk_manager': ['housekeeping', 'settings'],
      // F&B
      'f&b': ['f&b', 'settings'],
      'fb_manager': ['f&b', 'settings'],
      'f&b_manager': ['f&b', 'settings'],
      'food_beverage_manager': ['f&b', 'settings'],
      // Maintenance
      'maintenance': ['maintenance', 'settings'],
      'maintenance_manager': ['maintenance', 'settings'],
      'eng_manager': ['maintenance', 'settings'],
      'engineering_manager': ['maintenance', 'settings'],
      // Inventory
      'inventory': ['inventory', 'settings'],
      'inventory_manager': ['inventory', 'settings'],
      'stores_manager': ['inventory', 'settings'],
      // Finance
      'finance': ['finance', 'settings'],
      'fin_manager': ['finance', 'settings'],
      'finance_manager': ['finance', 'settings'],
      'finance_controller': ['finance', 'settings'],
      'finance_director': ['finance', 'settings'],
      'cfo': ['finance', 'settings'],
      'accountant': ['finance', 'settings'],
      'auditor': ['finance', 'settings'],
      'revenue_manager': ['revenue', 'settings'],
      'revenue': ['revenue', 'settings'],
      'guest': [], // Hotel guests have no ERP access — guest portal only
      // HR
      'hr': ['hr', 'settings'],
      'hr_manager': ['hr', 'settings'],
      'human_resources_manager': ['hr', 'settings'],
      // Executive
      'executive': ['executive', 'frontoffice', 'housekeeping', 'f&b', 'maintenance', 'inventory', 'finance', 'hr', 'admin', 'procurement', 'operations', 'sales', 'revenue', 'settings'],
      'general_manager': ['executive', 'frontoffice', 'housekeeping', 'f&b', 'maintenance', 'inventory', 'finance', 'hr', 'admin', 'procurement', 'operations', 'sales', 'revenue', 'settings'],
      'gm': ['executive', 'frontoffice', 'housekeeping', 'f&b', 'maintenance', 'inventory', 'finance', 'hr', 'admin', 'procurement', 'operations', 'sales', 'revenue', 'settings'],
      'owner': ['executive', 'frontoffice', 'housekeeping', 'f&b', 'maintenance', 'inventory', 'finance', 'hr', 'admin', 'procurement', 'operations', 'sales', 'revenue', 'settings'],
      // Admin
      'admin': ['admin', 'frontoffice', 'housekeeping', 'f&b', 'maintenance', 'inventory', 'finance', 'hr', 'executive', 'procurement', 'operations', 'sales', 'revenue', 'settings'],
      'system_admin': ['admin', 'frontoffice', 'housekeeping', 'f&b', 'maintenance', 'inventory', 'finance', 'hr', 'executive', 'procurement', 'operations', 'sales', 'revenue', 'settings'],
      // Procurement
      'procurement': ['procurement', 'settings'],
      'procurement_manager': ['procurement', 'settings'],
      // Operations
      'operations': ['operations', 'settings'],
      'ops_manager': ['operations', 'settings'],
      'operations_manager': ['operations', 'settings'],
      // Sales
      'sales': ['sales', 'settings'],
      'sales_manager': ['sales', 'settings'],
      'sales_director': ['sales', 'settings'],
      // Concierge
      'concierge': ['concierge', 'settings'],
      'concierge_manager': ['concierge', 'settings'],
      'guest_services_manager': ['concierge', 'settings'],
      // Spa & Wellness
      'spa': ['spa-wellness', 'settings'],
      'spa_manager': ['spa-wellness', 'settings'],
      'spa_director': ['spa-wellness', 'settings'],
      'wellness_manager': ['spa-wellness', 'settings'],
      // Banquet & Events
      'banquet': ['banquet-events', 'settings'],
      // Transportation
      'transportation': ['operations', 'settings'],
      // Security
      'security_manager': ['security', 'settings'],
    'security_officer': ['security', 'settings'],
      // Member roles (guest-facing)
      'member': ['settings'],
    };
    return { 
      ...user, 
      allowedTabs: roleToTab[user.role] || ['settings'], 
      allowedSettings: { ...(user.allowedSettings || {}) } 
    };
  }

  // If user has a custom role, derive allowedTabs from the role's module_access + permissions
  if (user.customRoleId && hasSupabaseAdminConfig && supabaseAdmin) {
    try {
      const { data: roleData, error: roleError } = await supabaseAdmin
        .from('roles')
        .select('is_active, is_superuser, module_access, permissions, role_permissions ( permissions ( code ) )')
        .eq('id', user.customRoleId)
        .maybeSingle();

      if (roleError) {
        console.error('[enrich] Role lookup error for customRoleId:', user.customRoleId, roleError);
      }

      if (!roleError && roleData && roleData.is_active !== false) {
        if (roleData.is_superuser) {
          return {
            ...user,
            allowedTabs: ['frontoffice', 'housekeeping', 'f&b', 'maintenance', 'inventory', 'finance', 'hr', 'executive', 'admin', 'procurement', 'operations', 'sales', 'revenue', 'security', 'settings'] as AllowedTab[],
            allowedSettings: { ...(user.allowedSettings || {}) },
          };
        }

        // Map module_access keys to allowedTabs
        // Handles both top-level department keys (e.g., 'frontoffice') and sub-module IDs (e.g., 'fo_dashboard')
        const moduleToTab: Record<string, AllowedTab> = {
          // Top-level department keys
          'frontoffice': 'frontoffice', 'housekeeping': 'housekeeping',
          'fnb': 'f&b', 'f&b': 'f&b', 'engineering': 'maintenance', 'maintenance': 'maintenance',
          'inventory': 'inventory', 'finance': 'finance',
          'hr': 'hr', 'executive': 'executive',
          'admin': 'admin', 'procurement': 'procurement',
          'operations': 'operations', 'sales': 'sales', 'settings': 'settings',
          'revenue': 'revenue', 'security': 'security',
          'transportation': 'transportation', 'concierge': 'concierge',
          'spa-wellness': 'spa-wellness', 'banquet-events': 'banquet-events',
          // Admin module IDs (from CORE_ADMIN_MODULES)
          'executive_dashboard': 'admin', 'tenant_property': 'admin',
          'user_security': 'admin', 'portal_management': 'admin',
          'master_data': 'admin', 'workflow_center': 'admin',
          'templates': 'admin', 'email_management': 'admin',
          'pos_management': 'admin', 'rate_tax': 'admin',
          'system_settings': 'admin', 'integration_hub': 'admin',
          'monitoring_health': 'admin', 'reports': 'admin',
          // Sub-module prefixes → parent tab
          'fo_': 'frontoffice', 'hk_': 'housekeeping',
          'fb_': 'f&b', 'eng_': 'maintenance',
          'inv_': 'inventory', 'fin_': 'finance',
          'hr_': 'hr', 'exec_': 'executive',
          'admin_': 'admin', 'proc_': 'procurement',
          'sales_': 'sales', 'ops_': 'operations',
          'rms_': 'revenue', 'sec_': 'security',
          'trans_': 'transportation', 'concierge_': 'concierge',
          'spa_': 'spa-wellness', 'be_': 'banquet-events',
        };

        const allowedTabs = new Set<AllowedTab>();
        // Preserve explicit user-granted allowedTabs if configured on the user record
        if (Array.isArray(user.allowedTabs)) {
          for (const t of user.allowedTabs) {
            if (t) allowedTabs.add(t);
          }
        }
        const mergedModuleAccess = {
          ...(roleData.module_access || {}),
          ...(user.moduleAccess || {}),
        };
        for (const [moduleId, access] of Object.entries(mergedModuleAccess)) {
          if (moduleId === '_explicit') continue;
          const a = access as any;
          if (a && (a.read === true || a === true)) {
            let tab = moduleToTab[moduleId];
            if (!tab) {
              const prefix = Object.keys(moduleToTab).find(k => k.endsWith('_') && moduleId.startsWith(k));
              if (prefix) tab = moduleToTab[prefix];
            }
            if (tab) allowedTabs.add(tab);
          }
        }

        // Also derive tabs from permission codes (both role_permissions and JSONB permissions)
        const codes = extractRolePermissionCodes(roleData);
        const derived = deriveLegacyPermissions(codes);
        derived.allowedTabs.forEach(t => allowedTabs.add(t));

        // Always include settings for active users
        allowedTabs.add('settings');

        return {
          ...user,
          allowedTabs: Array.from(allowedTabs),
          allowedSettings: { ...(derived.allowedSettings || {}), ...(user.allowedSettings || {}) },
          moduleAccess: mergedModuleAccess,
          rbacPermissionCodes: codes,
        };
      }
    } catch (e) {
      console.error('Failed to enrich custom role permissions:', e);
    }
  }

  // Fallback: system role defaults
  if (user.role === 'system_admin' || user.role === 'admin') {
    return { ...user, allowedTabs: ['admin', 'settings'] as AllowedTab[], allowedSettings: { ...(user.allowedSettings || {}) } };
  }
  if (user.role === 'general_manager' || user.role === 'gm' || user.role === 'owner' || user.role === 'executive') {
    return { ...user, allowedTabs: ['executive', 'settings'] as AllowedTab[], allowedSettings: { ...(user.allowedSettings || {}) } };
  }
  const roleToTab: Record<string, AllowedTab[]> = {
    // Front Office
    'frontoffice': ['frontoffice', 'settings'],
    'front office manager': ['frontoffice', 'settings'],
    'front_office_manager': ['frontoffice', 'settings'],
    'fo_manager': ['frontoffice', 'settings'],
    // Housekeeping
    'housekeeping': ['housekeeping', 'settings'],
    'housekeeping_manager': ['housekeeping', 'settings'],
    'hk_manager': ['housekeeping', 'settings'],
    // F&B
    'f&b': ['f&b', 'settings'],
    'fb_manager': ['f&b', 'settings'],
    'f&b_manager': ['f&b', 'settings'],
    'food_beverage_manager': ['f&b', 'settings'],
    // Maintenance
    'maintenance': ['maintenance', 'settings'],
    'maintenance_manager': ['maintenance', 'settings'],
    'eng_manager': ['maintenance', 'settings'],
    'engineering_manager': ['maintenance', 'settings'],
    // Inventory
    'inventory': ['inventory', 'settings'],
    'inventory_manager': ['inventory', 'settings'],
    'stores_manager': ['inventory', 'settings'],
    // Finance
    'finance': ['finance', 'settings'],
    'fin_manager': ['finance', 'settings'],
    'finance_manager': ['finance', 'settings'],
    'finance_controller': ['finance', 'settings'],
    'finance_director': ['finance', 'settings'],
    'cfo': ['finance', 'settings'],
    'accountant': ['finance', 'settings'],
    'auditor': ['finance', 'settings'],
    'revenue_manager': ['revenue', 'settings'],
    'revenue': ['revenue', 'settings'],
    'guest': [], // Hotel guests have no ERP access — guest portal only
    // HR
    'hr': ['hr', 'settings'],
    'hr_manager': ['hr', 'settings'],
    'human_resources_manager': ['hr', 'settings'],
    // Procurement
    'procurement': ['procurement', 'settings'],
    'procurement_manager': ['procurement', 'settings'],
    // Operations
    'operations': ['operations', 'settings'],
    'ops_manager': ['operations', 'settings'],
    'operations_manager': ['operations', 'settings'],
    // Sales
    'sales': ['sales', 'settings'],
    'sales_manager': ['sales', 'settings'],
    'sales_director': ['sales', 'settings'],
    // Concierge
    'concierge': ['concierge', 'settings'],
    'concierge_manager': ['concierge', 'settings'],
    'guest_services_manager': ['concierge', 'settings'],
    // Spa & Wellness
    'spa': ['spa-wellness', 'settings'],
    'spa_manager': ['spa-wellness', 'settings'],
    'spa_director': ['spa-wellness', 'settings'],
    'wellness_manager': ['spa-wellness', 'settings'],
    // Banquet & Events
    'banquet': ['banquet-events', 'settings'],
    'banquet-events': ['banquet-events', 'settings'],
    // Transportation
    'transportation': ['transportation', 'settings'],
    'transport_manager': ['transportation', 'settings'],
    // Security
    'security': ['security', 'settings'],
    'security_manager': ['security', 'settings'],
    'security_officer': ['security', 'settings'],
    // Spa & Wellness
    'spa-wellness': ['spa-wellness', 'settings'],
    // Member roles (guest-facing)
    'member': ['settings'],
  };
  const baseTabs = user.role === 'guest'
    ? []
    : Array.from(new Set([...(roleToTab[user.role] || []), ...(Array.isArray(user.allowedTabs) ? user.allowedTabs : [])])) as AllowedTab[];

  if (user.role === 'guest' || !hasSupabaseAdminConfig || !supabaseAdmin) {
    return {
      ...user,
      allowedTabs: baseTabs.length > 0 ? baseTabs : user.allowedTabs,
      allowedSettings: { ...(user.allowedSettings || {}) },
    };
  }

  try {
    const { data, error } = await supabaseAdmin
      .from('user_roles')
      .select('roles (is_active, is_superuser, permissions, role_permissions (permissions (code)))')
      .eq('user_id', user.id);
    if (error || !data || data.length === 0) {
      return {
        ...user,
        allowedTabs: baseTabs.length > 0 ? baseTabs : user.allowedTabs,
        allowedSettings: { ...(user.allowedSettings || {}) },
      };
    }
    const codeSet = new Set<string>();
    let isSuper = false;
    data.forEach((row: any) => {
      const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
      if (!role || role.is_active === false) return;
      if (role.is_superuser) isSuper = true;
      for (const c of extractRolePermissionCodes(role)) codeSet.add(c);
    });
    const codes = Array.from(codeSet);
    const derived = deriveLegacyPermissions(codes);
    const mergedTabs = isSuper
      ? (['frontoffice', 'housekeeping', 'f&b', 'maintenance', 'inventory', 'finance', 'hr', 'executive', 'admin', 'procurement', 'operations', 'sales', 'revenue', 'security', 'settings'] as AllowedTab[])
      : (Array.from(new Set([...baseTabs, ...derived.allowedTabs])) as AllowedTab[]);
    return {
      ...user,
      allowedTabs: mergedTabs.length > 0 ? mergedTabs : user.allowedTabs,
      allowedSettings: { ...(derived.allowedSettings || {}), ...(user.allowedSettings || {}) },
      rbacPermissionCodes: codes,
    };
  } catch {
    return {
      ...user,
      allowedTabs: baseTabs.length > 0 ? baseTabs : user.allowedTabs,
      allowedSettings: { ...(user.allowedSettings || {}) },
    };
  }
}

export async function fetchPasswordPolicy(): Promise<PasswordPolicy | null> {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return null;
  try {
    const { data } = await supabaseAdmin.from('global_settings').select('password_complexity').limit(1).maybeSingle();
    if (data?.password_complexity) return resolvePolicy(data.password_complexity);
  } catch {}
  return null;
}

export async function writeAuditEvent(params: {
  req: any; user?: User | null; action: string; module?: string; entityType?: string;
  entityId?: string; details?: any; outcome?: string;
}): Promise<void> {
  const { req, user, action, module: mod, entityType, entityId, details, outcome } = params;
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return;
  try {
    const event: Record<string, any> = {
      user_id: user?.id ?? null,
      action,
      module: mod || 'system',
      timestamp: new Date().toISOString(),
      ip_address: req.headers?.['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown',
      user_agent: req.headers?.['user-agent'] || 'unknown',
    };
    if (entityType) event.entity_type = entityType;
    if (entityId) event.entity_id = entityId;
    if (details) event.details = details;
    if (outcome) event.outcome = outcome;
    await supabaseAdmin.from('audit_events').insert(event);
  } catch (e) {
    console.error('Failed to write audit event:', e);
  }
}

export async function ensureAuditEventsTable(): Promise<void> {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return;
  try {
    await supabaseAdmin.rpc('get_table_columns', { p_table_name: 'audit_events' });
  } catch {
    // Table might not exist yet — that's OK
  }
}

export async function ensurePendingAdminChangesTable(): Promise<void> {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return;
  try {
    await supabaseAdmin.from('pending_admin_changes').select('id').limit(1);
  } catch {
    // Table might not exist yet
  }
}

export function mapSystemUserFromDb(db: any): User {
  return {
    id: db.id,
    name: db.name,
    email: db.email,
    role: db.role,
    roleDescription: db.role_description || db.role,
    avatarInitials: db.avatar_initials || db.name?.slice(0, 2).toUpperCase() || 'U',
    status: db.status,
    lastLogin: db.last_login,
    authUserId: db.auth_user_id || undefined,
    propertyId: db.property_id || undefined,
    employeeId: db.employee_id || db.linked_employee_id || undefined,
    linkedEmployeeId: db.linked_employee_id || undefined,
    username: db.username,
    mobileNumber: db.mobile_number,
    department: db.department,
    customRoleId: db.custom_role_id,
    moduleAccess: db.module_access || (db.data_restrictions && typeof db.data_restrictions === 'object' ? db.data_restrictions.moduleAccess : undefined) || undefined,
    permissionMatrix: db.permission_matrix || undefined,
    securitySettings: db.security_settings || undefined,
    dataRestrictions: db.data_restrictions || undefined,
    allowedTabs: db.allowed_tabs || undefined,
    allowedSettings: db.allowed_settings || undefined,
  };
}

export { hasSupabaseAdminConfig, supabaseAdmin };

// ─── Public booking helpers ──────────────────────────────────────────────

/**
 * Auto-assign rooms for public booking reservations.
 * Extracted from server.ts (Phase 1 of route-driven migration).
 * Best-effort: persists room assignments but does not fail the booking on error.
 */
export async function autoAssignRoomsForPublicBookings(
  reservationIds: string[],
  supabaseClient: any,
  checkIn?: string,
  checkOut?: string
): Promise<Record<string, string>> {
  if (!reservationIds.length) return {};

  const { data: requested } = await supabaseClient.from('reservations')
    .select('*')
    .in('id', reservationIds);
  const requestedList: any[] = requested || [];
  if (!requestedList.length) return {};

  // Derive date bounds from the target reservations when not explicitly passed,
  // so we ALWAYS load overlapping reservations and never double-assign an occupied room.
  let minCheckIn = checkIn;
  let maxCheckOut = checkOut;
  if (!minCheckIn || !maxCheckOut) {
    for (const r of requestedList) {
      if (r.check_in_date && (!minCheckIn || r.check_in_date < minCheckIn)) minCheckIn = r.check_in_date;
      if (r.check_out_date && (!maxCheckOut || r.check_out_date > maxCheckOut)) maxCheckOut = r.check_out_date;
    }
  }

  let overlapping: any[] = [];
  if (minCheckIn && maxCheckOut) {
    const { data } = await supabaseClient.from('reservations')
      .select('*')
      .lt('check_in_date', maxCheckOut)
      .gt('check_out_date', minCheckIn);
    overlapping = data || [];
  }

  const merged = new Map<string, any>();
  for (const r of overlapping) merged.set(r.id, r);
  for (const r of requestedList) merged.set(r.id, r);
  const reservationsList = Array.from(merged.values());

  const { data: rooms } = await supabaseClient.from('rooms').select('*');
  const roomsList: any[] = rooms || [];

  const assignedRooms: Record<string, string> = {};
  const assignedRoomKeys = new Set<string>();

  for (const id of reservationIds) {
    const res = reservationsList.find((r: any) => r.id === id);
    if (!res) continue;
    const propKey = res.property_id || '';

    if (res.room_number) {
      assignedRooms[id] = res.room_number;
      assignedRoomKeys.add(`${propKey}:${res.room_number}`);
      continue;
    }

    const roomNumber = findAvailableRoomForReservation(res, roomsList, reservationsList, assignedRoomKeys);
    if (roomNumber) {
      assignedRooms[id] = roomNumber;
      assignedRoomKeys.add(`${propKey}:${roomNumber}`);
      res.room_number = roomNumber;
    }
  }

  for (const [id, roomNumber] of Object.entries(assignedRooms)) {
    try {
      const { error } = await supabaseClient.from('reservations').update({ room_number: roomNumber }).eq('id', id);
      if (error) {
        console.error(`Failed to assign room ${roomNumber} to reservation ${id}:`, error);
      }
    } catch (e) {
      console.error(`Error assigning room to reservation ${id}:`, e);
    }
  }

  return assignedRooms;
}

// ─── Tenant Portal Flag Resolution ───────────────────────────────────────

export interface ResolvedPortalFlags {
  publicPortalEnabled: boolean;
  publicBookingEnabled: boolean;
  guestPortalEnabled: boolean;
  portalSettings: {
    enabled: boolean;
    customDomain: string | null;
    publicBookingEnabled: boolean | null;
    guestPortalEnabled: boolean | null;
    features: Record<string, any>;
  };
  effectiveModuleToggles: Record<string, boolean>;
  /** Keys locked to false by SuperAdmin (global_settings or tenants.settings.moduleToggles / portal). */
  superAdminLockedToggles: Record<string, boolean>;
}

/**
 * Compute effective public-booking, guest-portal, and module availability by
 * layering:
 *   1. global_settings (platform-wide defaults & hard disables)
 *   2. tenants.settings.moduleToggles & portal.* (SuperAdmin tenant boundary)
 *   3. tenants.settings.adminModuleToggles (Tenant Admin choices within boundary)
 *
 * Anything disabled at layer 1 or 2 is locked off and cannot be re-enabled by layer 3.
 */
export function resolveTenantPortalFlags(
  globalSettings: Record<string, any> | null | undefined,
  tenantSettings: Record<string, any> | null | undefined
): ResolvedPortalFlags {
  const globalToggles: Record<string, boolean> = { ...(globalSettings?.module_toggles || {}) };
  const superAdminTenantToggles: Record<string, boolean> = { ...(tenantSettings?.moduleToggles || {}) };
  const tenantAdminToggles: Record<string, boolean> = { ...(tenantSettings?.adminModuleToggles || {}) };
  const portal = (tenantSettings?.portal && typeof tenantSettings.portal === 'object')
    ? tenantSettings.portal
    : {};

  const globalPublicBooking = (globalSettings?.public_booking_enabled ?? true) !== false && globalToggles.public_booking !== false;
  const globalGuestPortal = (globalSettings?.guest_portal_enabled ?? true) !== false && globalToggles.guest !== false;

  const portalMasterEnabled = portal.enabled !== false;

  const superAdminBookingOverride = typeof superAdminTenantToggles.public_booking === 'boolean'
    ? superAdminTenantToggles.public_booking
    : (typeof portal.publicBookingEnabled === 'boolean' ? portal.publicBookingEnabled : undefined);

  const superAdminGuestOverride = typeof superAdminTenantToggles.guest === 'boolean'
    ? superAdminTenantToggles.guest
    : (typeof portal.guestPortalEnabled === 'boolean' ? portal.guestPortalEnabled : undefined);

  const superAdminPublicBooking = portalMasterEnabled && (superAdminBookingOverride !== undefined ? superAdminBookingOverride : globalPublicBooking);
  const superAdminGuestPortal = portalMasterEnabled && (superAdminGuestOverride !== undefined ? superAdminGuestOverride : globalGuestPortal);

  const superAdminLockedToggles: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(globalToggles)) {
    // SuperAdmin's explicit per-tenant `true` override takes precedence over global default `false`
    if (v === false && superAdminTenantToggles[k] !== true) {
      superAdminLockedToggles[k] = true;
    }
  }
  for (const [k, v] of Object.entries(superAdminTenantToggles)) {
    if (v === false) superAdminLockedToggles[k] = true;
  }
  if (!portalMasterEnabled) {
    superAdminLockedToggles.public = true;
    superAdminLockedToggles.public_booking = true;
    superAdminLockedToggles.guest = true;
  } else {
    if (!superAdminPublicBooking) superAdminLockedToggles.public_booking = true;
    if (!superAdminGuestPortal) superAdminLockedToggles.guest = true;
  }

  const effectiveModuleToggles: Record<string, boolean> = {
    ...globalToggles,
    ...superAdminTenantToggles,
    ...tenantAdminToggles,
  };

  // Re-apply SuperAdmin hard locks so tenantAdminToggles can never re-enable a locked key
  for (const lockedKey of Object.keys(superAdminLockedToggles)) {
    effectiveModuleToggles[lockedKey] = false;
  }

  const publicPortalEnabled = portalMasterEnabled && effectiveModuleToggles.public !== false;
  const publicBookingEnabled = superAdminPublicBooking && tenantAdminToggles.public_booking !== false;
  const guestPortalEnabled = superAdminGuestPortal && tenantAdminToggles.guest !== false;

  if (!publicBookingEnabled || superAdminBookingOverride !== undefined || tenantAdminToggles.public_booking !== undefined) {
    effectiveModuleToggles.public_booking = publicBookingEnabled;
  }
  if (!guestPortalEnabled || superAdminGuestOverride !== undefined || tenantAdminToggles.guest !== undefined) {
    effectiveModuleToggles.guest = guestPortalEnabled;
  }
  if (!portalMasterEnabled) {
    effectiveModuleToggles.public = false;
  }

  return {
    publicPortalEnabled,
    publicBookingEnabled,
    guestPortalEnabled,
    portalSettings: {
      enabled: portalMasterEnabled,
      customDomain: typeof portal.customDomain === 'string' && portal.customDomain.trim() ? portal.customDomain.trim() : null,
      publicBookingEnabled: typeof portal.publicBookingEnabled === 'boolean' ? portal.publicBookingEnabled : null,
      guestPortalEnabled: typeof portal.guestPortalEnabled === 'boolean' ? portal.guestPortalEnabled : null,
      features: (portal.features && typeof portal.features === 'object') ? portal.features : {},
    },
    effectiveModuleToggles,
    superAdminLockedToggles,
  };
}
