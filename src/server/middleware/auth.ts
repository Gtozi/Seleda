/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * 
 * Authentication and Authorization Middleware
 * Centralized authentication logic to eliminate duplication across API endpoints
 */

import { Request, Response, NextFunction } from 'express';
import { isFullAccessRole, type User } from '../../types/erp';
import { userCan, PermissionContext, setAuditContext, setSessionContext, clearAuditContext } from '../authHelpers';
import { ensureStaffTenantScope } from '../services/tenantScope';
import { getRequestUser, parseCookies, hashToken, SESSION_COOKIE } from '../services/sessionService';
import { enrichUserWithDerivedPermissions } from '../services/sharedServices';

// Extend Express Request type to include user
declare global {
  namespace Express {
    interface Request {
      user?: User;
    }
  }
}

/**
 * Authentication middleware - validates session and attaches user to request
 * Use this for any endpoint that requires authentication
 */
/**
 * When the request arrived on a tenant subdomain (<code>.seledabet.com), the
 * subdomain is the tenant context: verify the user belongs to that tenant
 * (super-admins bypass) and pin activeTenantId for this request so settings,
 * toggles, and tenant-scoped queries resolve consistently.
 */
const applyTenantSubdomainContext = (req: Request, res: Response): boolean => {
  const tenant = req.tenant;
  if (!tenant || !req.user) return true;

  const hasAccess = req.user.isSuperAdmin ||
    (req.user.availableTenants || []).some(t => t.id === tenant.id || t.code === tenant.code);
  if (!hasAccess) {
    res.status(403).json({ error: 'No access to this tenant' });
    return false;
  }

  req.user.activeTenantId = tenant.id;
  return true;
};

export const authenticate = async (req: Request, res: Response, next: NextFunction) => {
  try {
    // Skip the session lookup when an upstream middleware already resolved
    // the user (e.g. router-level authenticate on portal routers).
    if (req.user) {
      if (!applyTenantSubdomainContext(req, res)) return;
      await ensureStaffTenantScope(req);
      // Set session context for RLS even if user was already set
      const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
      if (token) {
        await setSessionContext(hashToken(token));
      }
      return next();
    }
    const user = await getRequestUser(req);
    if (!user) {
      await clearAuditContext();
      return res.status(401).json({ error: 'Not authenticated', code: 'SESSION_EXPIRED' });
    }
    if ((user as any).forcePasswordChange && !req.originalUrl.startsWith('/api/auth/')) {
      return res.status(403).json({ error: 'Password change required', code: 'PASSWORD_CHANGE_REQUIRED' });
    }
    req.user = user;
    if (!applyTenantSubdomainContext(req, res)) return;
    await ensureStaffTenantScope(req);
    // Set audit context for DB triggers (Step 3.3)
    await setAuditContext(user.id);
    // Set session context for RLS policies
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (token) {
      await setSessionContext(hashToken(token));
    }
    next();
  } catch (error) {
    console.error('Authentication middleware error:', error);
    await clearAuditContext();
    return res.status(401).json({ error: 'Not authenticated', code: 'SESSION_EXPIRED' });
  }
};

/**
 * Permission-based authorization middleware
 * Use this for endpoints that require specific permissions
 * @param action - The permission action to check (e.g., 'reservation:check_in')
 * @param context - Optional context for granular RBAC (module, department, record-owner, field)
 */
export const requirePermission = (action: string, context?: PermissionContext) => {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Not authenticated' });
      }

      const allowed = await userCan(req.user, action, context);
      if (!allowed) {
        return res.status(403).json({ 
          error: 'Insufficient privileges',
          required: action 
        });
      }

      next();
    } catch (error) {
      console.error('Authorization middleware error:', error);
      return res.status(500).json({ error: 'Authorization error' });
    }
  };
};

/**
 * Permission-based authorization middleware accepting any one of the listed permissions.
 */
export const requireAnyPermission = (...actions: string[]) => {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Not authenticated' });
      }

      for (const action of actions) {
        if (await userCan(req.user, action)) {
          return next();
        }
      }

      return res.status(403).json({
        error: 'Insufficient privileges',
        required: actions,
      });
    } catch (error) {
      console.error('Authorization middleware error:', error);
      return res.status(500).json({ error: 'Authorization error' });
    }
  };
};

/**
 * Role-based authorization middleware
 * Use this for endpoints restricted to specific roles
 * @param roles - Array of allowed roles
 */
export const requireRole = (...roles: string[]) => {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Not authenticated' });
      }

      if (!roles.includes(req.user.role)) {
        return res.status(403).json({ 
          error: 'Insufficient privileges',
          required: roles,
          current: req.user.role
        });
      }

      next();
    } catch (error) {
      console.error('Role authorization middleware error:', error);
      return res.status(500).json({ error: 'Authorization error' });
    }
  };
};

/**
 * Active account status middleware
 * Ensures user account is active and not locked/pending
 */
export const requireActiveAccount = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    const inactiveStatuses = ['Inactive', 'Pending', 'Suspended', 'Locked'];
    if (inactiveStatuses.includes(req.user.status)) {
      return res.status(403).json({ 
        error: `Account is ${req.user.status}`,
        status: req.user.status
      });
    }

    next();
  } catch (error) {
    console.error('Account status middleware error:', error);
    return res.status(500).json({ error: 'Authorization error' });
  }
};

/**
 * Combined authentication and authorization middleware
 * Convenience function that chains authenticate + requirePermission
 */
export const authenticateWithPermission = (action: string) => {
  return [authenticate, requirePermission(action)];
};

/**
 * Combined authentication and role check middleware
 * Convenience function that chains authenticate + requireRole
 */
export const authenticateWithRole = (...roles: string[]) => {
  return [authenticate, requireRole(...roles)];
};

const ROLE_TO_DEPARTMENTS: Record<string, string[]> = {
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
  director: ['executive', 'operations'],
  managing_director: ['executive', 'operations'],
  'managing director': ['executive', 'operations'],
  exec: ['executive', 'operations'],
};

/**
 * Department-based authorization middleware.
 * Ensures the authenticated user belongs to one of the allowed departments
 * (or holds a full-access / super-admin role, or has a custom role granting
 * access to one of the allowed departments).
 */
export const requireDepartment = (...allowedDepartments: string[]) => {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Not authenticated' });
      }

      if (req.user.isSuperAdmin || isFullAccessRole(req.user.role)) {
        return next();
      }

      const roleKey = String(req.user.role || '').trim().toLowerCase();
      if (roleKey === 'guest') {
        return res.status(403).json({ error: 'Insufficient privileges' });
      }

      // Check explicit user-level allowedTabs override (e.g., cross-department grants)
      if (Array.isArray(req.user.allowedTabs) && req.user.allowedTabs.some((t) => allowedDepartments.includes(t))) {
        return next();
      }

      const mappedDepts = ROLE_TO_DEPARTMENTS[req.user.role] || ROLE_TO_DEPARTMENTS[roleKey];
      if (!req.user.customRoleId && mappedDepts && mappedDepts.some((d) => allowedDepartments.includes(d))) {
        return next();
      }

      if (req.user.customRoleId || !mappedDepts) {
        const enriched = await enrichUserWithDerivedPermissions(req.user);
        const tabs = enriched.allowedTabs || [];
        if (tabs.some((t) => allowedDepartments.includes(t))) {
          return next();
        }
        // Fallback to mappedDepts only if customRole did not replace tabs
        if (!req.user.customRoleId && mappedDepts && mappedDepts.some((d) => allowedDepartments.includes(d))) {
          return next();
        }
      }

      return res.status(403).json({
        error: 'Insufficient privileges for this department portal',
        requiredDepartments: allowedDepartments,
      });
    } catch (error) {
      console.error('Department authorization middleware error:', error);
      return res.status(500).json({ error: 'Authorization error' });
    }
  };
};
