/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * 
 * Permission Validation Library
 * Server-side permission checks to prevent client-side bypass
 */

import { User, UserRole, isFullAccessRole } from '../types/erp';

export type Permission = 
  | 'viewRatePlans'
  | 'editRatePlans'
  | 'viewRoomOutlook'
  | 'viewSalesCampaigns'
  | 'manageSalesCampaigns'
  | 'manageUserAccounts'
  | 'manageRoles'
  | 'editGlobalSettings'
  | 'adjustHotelTaxes'
  | 'bypassHousekeepingLock'
  | 'voidTransactions'
  | 'accessAuditLogs'
  | 'exportData'
  | 'deleteReservations'
  | 'overrideRates'
  | 'accessPOS'
  | 'managePOSOutlets'
  | 'assignPOSRoles'
  | 'viewPOSReports';

export type Action = 
  | 'create_reservation'
  | 'update_reservation'
  | 'delete_reservation'
  | 'check_in'
  | 'check_out'
  | 'add_charge'
  | 'void_charge'
  | 'process_payment'
  | 'void_payment'
  | 'update_room_status'
  | 'manage_users'
  | 'view_reports'
  | 'export_data'
  | 'modify_settings';

export interface PermissionCheckResult {
  allowed: boolean;
  reason?: string;
}

/**
 * Validate permission on the server
 * NEVER trust client-side permission checks for critical operations
 */
export const validatePermission = async (
  action: Action | Permission
): Promise<PermissionCheckResult> => {
  try {
    const response = await fetch('/api/auth/validate-permission', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify({ action }),
    });

    if (!response.ok) {
      return {
        allowed: false,
        reason: 'Permission check failed',
      };
    }

    const data = await response.json();
    return {
      allowed: data.allowed,
      reason: data.reason,
    };
  } catch (error) {
    console.error('Permission validation error:', error);
    return {
      allowed: false,
      reason: 'Network error during permission check',
    };
  }
};

/**
 * Client-side permission check (for UI only, NOT for security)
 * Always validate on server before performing sensitive operations
 */
export const hasPermission = (
  user: User | null,
  permission: Permission | string
): boolean => {
  if (!user) return false;

  // Inactive, pending, suspended, or locked users have no permissions
  if (user.status === 'Inactive' || user.status === 'Pending' || user.status === 'Suspended' || user.status === 'Locked') {
    return false;
  }

  // Guests never hold ERP permissions
  if (String(user.role || '').trim().toLowerCase() === 'guest') {
    return false;
  }

  // Super-admins, Executive, General Manager, System Admin, Admin, GM, and Owner roles have all permissions
  if (user.isSuperAdmin || isFullAccessRole(user.role)) {
    return true;
  }

  // Explicit user-level denies/grants in permissionMatrix or allowedSettings
  if (user.permissionMatrix && user.permissionMatrix[permission] !== undefined) {
    return user.permissionMatrix[permission] === true;
  }
  if (user.allowedSettings && user.allowedSettings[permission] !== undefined) {
    return user.allowedSettings[permission] === true;
  }

  // Server-resolved RBAC permission codes (for custom roles & DB roles)
  if (Array.isArray(user.rbacPermissionCodes) && user.rbacPermissionCodes.includes(permission)) {
    return true;
  }

  // Default permissions by role
  const rolePermissions: Record<UserRole, Permission[]> = {
    frontoffice: [
      'viewRatePlans',
      'editRatePlans',
      'viewRoomOutlook',
      'viewSalesCampaigns',
    ],
    housekeeping: [
      'viewRoomOutlook',
    ],
    'f&b': [
      'viewRoomOutlook',
      'accessPOS',
    ],
    maintenance: [
      'viewRoomOutlook',
    ],
    inventory: [
      'viewRoomOutlook',
    ],
    finance: [
      'viewRatePlans',
      'editRatePlans',
      'viewRoomOutlook',
      'adjustHotelTaxes',
      'voidTransactions',
      'accessAuditLogs',
    ],
    hr: [
      'manageUserAccounts',
      'accessAuditLogs',
    ],
    executive: [], // Has all permissions
    general_manager: [], // Has all permissions
    system_admin: [], // Has all permissions
    admin: [], // Has all permissions
    procurement: [
      'viewRoomOutlook',
    ],
    operations: [
      'viewRoomOutlook',
      'managePOSOutlets',
      'assignPOSRoles',
    ],
    sales: [
      'viewRatePlans',
      'editRatePlans',
      'viewSalesCampaigns',
      'manageSalesCampaigns',
    ],
    pos: [
      'accessPOS',
    ],
    custom: [], // Permissions handled via customRoleId and allowedSettings
    gm: [], // Has all permissions
    owner: [], // Has all permissions
    // Role aliases used by fallback users and seeded system_users
    'front office manager': [
      'viewRatePlans',
      'editRatePlans',
      'viewRoomOutlook',
      'viewSalesCampaigns',
    ],
    fb_manager: [
      'viewRoomOutlook',
      'accessPOS',
    ],
    fin_manager: [
      'viewRatePlans',
      'editRatePlans',
      'viewRoomOutlook',
      'adjustHotelTaxes',
      'voidTransactions',
      'accessAuditLogs',
    ],
    ops_manager: [
      'viewRoomOutlook',
      'managePOSOutlets',
      'assignPOSRoles',
    ],
    concierge: [
      'viewRoomOutlook',
    ],
    concierge_manager: [
      'viewRoomOutlook',
    ],
    guest_services_manager: [
      'viewRoomOutlook',
    ],
    spa: [
      'viewRoomOutlook',
    ],
    banquet: [
      'viewRoomOutlook',
    ],
    transportation: [
      'viewRoomOutlook',
    ],
    revenue: [
      'viewRatePlans',
      'viewSalesCampaigns',
    ],
    security_manager: [],
    guest: [],
    member: [],
    staff: [],
    contractor: [],
  };

  return rolePermissions[user.role as UserRole]?.includes(permission as Permission) || false;
};

/**
 * Check if user can access a specific tab/module
 */
export const canAccessTab = (
  user: User | null,
  tab: UserRole | string
): boolean => {
  if (!user) return false;

  // Inactive, pending, suspended, or locked users cannot access any tabs
  if (user.status === 'Inactive' || user.status === 'Pending' || user.status === 'Suspended' || user.status === 'Locked') {
    return false;
  }

  // Settings tab is accessible to all active users
  if (tab === 'settings') return true;

  // Full access roles and super-admins can access any tab
  if (user.isSuperAdmin || isFullAccessRole(user.role)) {
    return true;
  }

  // Role-to-tab mapping for strict access control
  // For non-custom standard roles, this is the ONLY source of truth
  // allowedTabs is ignored to prevent database inconsistencies from granting cross-role access
  const roleToTabMap: Record<string, string[]> = {
    frontoffice: ['frontoffice'],
    'front office manager': ['frontoffice'],
    front_office_manager: ['frontoffice'],
    fo_manager: ['frontoffice'],
    housekeeping: ['housekeeping'],
    housekeeping_manager: ['housekeeping'],
    hk_manager: ['housekeeping'],
    'f&b': ['f&b', 'pos'],
    fb_manager: ['f&b', 'pos'],
    'f&b_manager': ['f&b', 'pos'],
    food_beverage_manager: ['f&b', 'pos'],
    maintenance: ['maintenance'],
    maintenance_manager: ['maintenance'],
    eng_manager: ['maintenance'],
    engineering_manager: ['maintenance'],
    inventory: ['inventory'],
    inventory_manager: ['inventory'],
    stores_manager: ['inventory'],
    finance: ['finance'],
    fin_manager: ['finance'],
    finance_manager: ['finance'],
    finance_controller: ['finance'],
    finance_director: ['finance'],
    cfo: ['finance'],
    accountant: ['finance'],
    auditor: ['finance'],
    hr: ['hr'],
    hr_manager: ['hr'],
    human_resources_manager: ['hr'],
    procurement: ['procurement'],
    procurement_manager: ['procurement'],
    sales: ['sales'],
    sales_manager: ['sales'],
    sales_director: ['sales'],
    operations: ['operations', 'executive', 'pos'],
    ops_manager: ['operations', 'executive', 'pos'],
    operations_manager: ['operations', 'executive', 'pos'],
    pos: ['pos'],
    executive: ['executive', 'operations'],
    general_manager: ['executive', 'operations'],
    'general manager': ['executive', 'operations'],
    gm: ['executive', 'operations'],
    owner: ['executive', 'operations'],
    director: ['executive', 'operations'],
    managing_director: ['executive', 'operations'],
    'managing director': ['executive', 'operations'],
    exec: ['executive', 'operations'],
    concierge: ['concierge'],
    concierge_manager: ['concierge'],
    guest_services_manager: ['concierge'],
    spa: ['spa-wellness'],
    spa_manager: ['spa-wellness'],
    spa_director: ['spa-wellness'],
    wellness_manager: ['spa-wellness'],
    spa_receptionist: ['spa-wellness'],
    spa_therapist: ['spa-wellness'],
    banquet: ['banquet-events'],
    banquet_manager: ['banquet-events'],
    banquet_events_manager: ['banquet-events'],
    transportation: ['transportation', 'operations'],
    fleet_manager: ['transportation', 'operations'],
    transportation_manager: ['transportation', 'operations'],
    revenue: ['revenue'],
    revenue_manager: ['revenue'],
    security_manager: ['security'],
    security_officer: ['security'],
    guest: [],
  };

  const roleKey = String(user.role || '').trim().toLowerCase();
  if (roleKey === 'guest') return false;

  // Custom roles & explicit custom-role users rely on server-derived allowedTabs
  // (must be checked BEFORE roleToTabMap so assigning a custom sub-role to an
  // existing department user isn't blocked by their old base role).
  if (user.role === 'custom' || user.customRoleId) {
    return !!(user.allowedTabs && Array.isArray(user.allowedTabs) && user.allowedTabs.includes(tab as any));
  }

  // Explicit cross-department grant on user.allowedTabs
  if (user.allowedTabs && Array.isArray(user.allowedTabs) && user.allowedTabs.includes(tab as any)) {
    return true;
  }

  // For all standard non-full-access roles, enforce strict role-based access
  const allowedTabsForRole = roleToTabMap[user.role] || roleToTabMap[roleKey];
  if (allowedTabsForRole) {
    return allowedTabsForRole.includes(tab);
  }

  // Fallback for any unmapped custom/database role (e.g. 'member', 'staff', 'contractor')
  return !!(user.allowedTabs && Array.isArray(user.allowedTabs) && user.allowedTabs.includes(tab as any));
};

/**
 * Roles that may read the Executive BI portal without holding an exec:* grant.
 * Director-tier users are routed to /erp/executive by ROLE_TO_DEPT, so they get
 * read-only access. Mutation endpoints still require the granular exec:*
 * permissions, which these roles do not hold.
 * NOTE: keep in sync with EXEC_VIEW_ROLES in server/routes/executive.routes.ts.
 */
export const EXEC_PORTAL_VIEW_ROLES: ReadonlySet<string> = new Set([
  'director',
  'managing_director',
  'managing director',
  'exec',
  'general manager',
]);

/**
 * Whether the user can read the Executive BI portal.
 * UI-level hint used by DepartmentSwitcher / DepartmentRoute — the server still
 * enforces exec:view on every /api/executive/* endpoint.
 */
export const canViewExecutivePortal = (user: User | null): boolean => {
  if (!user) return false;
  if (user.status === 'Inactive' || user.status === 'Pending') return false;
  if (isFullAccessRole(user.role)) return true;
  const role = String(user.role || '').trim().toLowerCase();
  if (EXEC_PORTAL_VIEW_ROLES.has(role)) return true;
  if (user.allowedTabs && Array.isArray(user.allowedTabs) && (user.allowedTabs as string[]).includes('executive')) return true;
  if ((user.allowedSettings as Record<string, unknown> | undefined)?.['exec:view'] === true) return true;
  return false;
};

/**
 * Audit permission denial
 */
export const auditPermissionDenial = async (
  action: Action | Permission,
  reason: string
): Promise<void> => {
  try {
    await fetch('/api/audit/permission-denial', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify({
        action,
        reason,
        timestamp: new Date().toISOString(),
      }),
    });
  } catch (error) {
    console.error('Failed to audit permission denial:', error);
  }
};

/**
 * Higher-order function to protect actions with permission checks
 */
export const withPermission = <T extends any[], R>(
  permission: Permission,
  action: (...args: T) => Promise<R>
) => {
  return async (...args: T): Promise<R | null> => {
    const result = await validatePermission(permission);
    
    if (!result.allowed) {
      await auditPermissionDenial(permission, result.reason || 'Permission denied');
      throw new Error(`Permission denied: ${result.reason || 'Insufficient privileges'}`);
    }

    return action(...args);
  };
};

// Import React for the hook
import React from 'react';

/**
 * React hook for permission checking
 */
export const usePermission = (permission: Permission) => {
  const [isAllowed, setIsAllowed] = React.useState<boolean>(false);
  const [isLoading, setIsLoading] = React.useState<boolean>(true);

  React.useEffect(() => {
    const checkPermission = async () => {
      setIsLoading(true);
      const result = await validatePermission(permission);
      setIsAllowed(result.allowed);
      setIsLoading(false);
    };

    checkPermission();
  }, [permission]);

  return { isAllowed, isLoading };
};
