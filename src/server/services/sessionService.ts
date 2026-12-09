/**
 * Session & Authentication Service
 *
 * Phase 1 of the route-driven migration (see ROUTE_DRIVEN_MIGRATION_PLAN.md).
 *
 * Extracted from server.ts to make session/auth helpers available to route
 * files in Phase 2. These are the COMPLETE versions from server.ts — they
 * include fallback-mode support, idle-timeout tracking, concurrent-session
 * enforcement, account lockout, IP allowlist, and device restriction checks
 * that the simpler authHelpers.ts versions lack.
 *
 * server.ts imports these back (replacing its local duplicates) so there is
 * one source of truth. Route files will import from here in Phase 2.
 *
 * Backward compatibility: behavior is identical to the server.ts local
 * functions — same constants, same logic, same return values. Only the
 * module location changes.
 */

import express from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import type { User, Tenant } from '../../types/erp';
import { hasSupabaseAdminConfig, supabaseAdmin } from '../supabaseAdmin';
import { getGlobalSettings } from './settingsService';
import { resolvePolicy, type PasswordPolicy } from '../../lib/passwordPolicy';
import { encrypt, maskApiKey, isEncrypted, decryptIfEncrypted } from '../../lib/crypto';
import { enrichUserWithDerivedPermissions as enrichUserShared } from './sharedServices';
import { isAdminSubdomain } from '../middleware/subdomain';

// ─── Constants ───────────────────────────────────────────────────────────

export const SESSION_COOKIE = 'hotel_erp_session';
export const SESSION_TTL_MS = 1000 * 60 * 60 * 8;
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_DURATION_MS = 1000 * 60 * 30; // 30 minutes

// ─── Fallback mode state ─────────────────────────────────────────────────

export const FALLBACK_USERS: User[] = [
  { id: 'fallback-1', name: 'Front Office Manager', email: 'frontoffice@erp.com', role: 'front office manager', roleDescription: 'Front Office Manager', avatarInitials: 'FO', status: 'Active' },
  { id: 'fallback-2', name: 'Housekeeping Manager', email: 'housekeeping@erp.com', role: 'housekeeping', roleDescription: 'Housekeeping Manager', avatarInitials: 'HK', status: 'Active' },
  { id: 'fallback-3', name: 'F&B Manager', email: 'fb@erp.com', role: 'fb_manager', roleDescription: 'F&B Manager', avatarInitials: 'FB', status: 'Active' },
  { id: 'fallback-4', name: 'Maintenance Manager', email: 'maintenance@erp.com', role: 'maintenance', roleDescription: 'Maintenance Manager', avatarInitials: 'MT', status: 'Active' },
  { id: 'fallback-5', name: 'General Manager', email: 'gm@erp.com', role: 'executive', roleDescription: 'General Manager', avatarInitials: 'GM', status: 'Active' },
  { id: 'fallback-6', name: 'Finance Manager', email: 'finance@erp.com', role: 'fin_manager', roleDescription: 'Finance Manager', avatarInitials: 'FM', status: 'Active' },
  { id: 'fallback-7', name: 'HR Manager', email: 'hr@erp.com', role: 'hr', roleDescription: 'HR Manager', avatarInitials: 'HR', status: 'Active' },
  { id: 'fallback-8', name: 'Inventory Manager', email: 'inventory@erp.com', role: 'inventory', roleDescription: 'Inventory Manager', avatarInitials: 'IM', status: 'Active' },
  { id: 'fallback-9', name: 'Procurement Manager', email: 'procurement@erp.com', role: 'procurement', roleDescription: 'Procurement Manager', avatarInitials: 'PM', status: 'Active' },
  { id: 'fallback-10', name: 'System Admin', email: 'admin@erp.com', role: 'admin', roleDescription: 'System Admin', avatarInitials: 'SA', status: 'Active' },
  { id: 'fallback-11', name: 'Operations Manager', email: 'operations@erp.com', role: 'ops_manager', roleDescription: 'Operations Manager', avatarInitials: 'OM', status: 'Active' },
  { id: 'fallback-12', name: 'Sales Manager', email: 'sales@erp.com', role: 'sales', roleDescription: 'Sales Manager', avatarInitials: 'SM', status: 'Active' },
  { id: 'fallback-13', name: 'Concierge Manager', email: 'concierge@erp.com', role: 'concierge', roleDescription: 'Concierge Manager', avatarInitials: 'CC', status: 'Active' },
  { id: 'fallback-14', name: 'Spa & Wellness Director', email: 'spa@erp.com', role: 'spa', roleDescription: 'Spa & Wellness Director', avatarInitials: 'SW', status: 'Active' },
  { id: 'fallback-15', name: 'Banquet & Events Manager', email: 'banquet@erp.com', role: 'banquet', roleDescription: 'Banquet & Events Manager', avatarInitials: 'BE', status: 'Active' },
  { id: 'fallback-16', name: 'Transportation Manager', email: 'transportation@erp.com', role: 'transportation', roleDescription: 'Transportation Manager', avatarInitials: 'TM', status: 'Active' },
  { id: 'fallback-17', name: 'Revenue Manager', email: 'revenue@erp.com', role: 'revenue', roleDescription: 'Revenue Manager', avatarInitials: 'RM', status: 'Active' },
  { id: 'fallback-18', name: 'Security Manager', email: 'security@erp.com', role: 'security_manager', roleDescription: 'Security Manager', avatarInitials: 'SM', status: 'Active' },
];

export const FALLBACK_PASSWORD = process.env.DEV_LOGIN_PASSWORD || 'admin123';
export const FORCE_FALLBACK_AUTH = process.env.FORCE_FALLBACK_AUTH === 'true';
export const IS_FALLBACK_MODE = !hasSupabaseAdminConfig || !supabaseAdmin || FORCE_FALLBACK_AUTH;

/** In-memory session store for fallback mode. */
export const fallbackSessions = new Map<string, { user: User; expiresAt: number }>();

// ─── Legacy permission mapping ───────────────────────────────────────────

const legacyPermissionMap: Record<string, string> = {
  viewRatePlans: 'rates:view',
  editRatePlans: 'rates:update',
  viewRoomOutlook: 'room:status:update',
  manageUserAccounts: 'users:manage',
  manageRoles: 'roles:manage',
  adjustHotelTaxes: 'settings:tax:update',
  voidTransactions: 'folio:payment:void',
  accessAuditLogs: 'audit:view',
  create_reservation: 'reservation:create',
  update_reservation: 'reservation:update',
  delete_reservation: 'reservation:delete',
  check_in: 'reservation:check_in',
  check_out: 'reservation:check_out',
  add_charge: 'folio:charge:add',
  void_charge: 'folio:charge:void',
  process_payment: 'folio:payment:add',
  void_payment: 'folio:payment:void',
  update_room_status: 'room:status:update',
  manage_users: 'users:manage',
  view_reports: 'reports:view',
  export_data: 'reports:export',
  modify_settings: 'settings:update',
};

export function normalizePermission(action: string) {
  return legacyPermissionMap[action] || action;
}

// ─── Cookie / token utilities ────────────────────────────────────────────

export function parseCookies(header?: string) {
  return Object.fromEntries((header || '').split(';').map(part => {
    const [key, ...value] = part.trim().split('=');
    return [key, decodeURIComponent(value.join('='))];
  }).filter(([key]) => key));
}

export function createSessionToken() {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashToken(token: string) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function setRawSessionCookie(res: express.Response, token: string, ttlMs: number = SESSION_TTL_MS) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  const maxAgeSec = Math.max(1, Math.ceil(Math.max(SESSION_TTL_MS, ttlMs) / 1000));
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSec}${secure}`);
}

export function clearSessionCookie(res: express.Response) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`);
}

// ─── User mapping ────────────────────────────────────────────────────────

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

/**
 * Fetch tenant assignments for a user
 */
export async function fetchUserTenants(userId: string): Promise<{ tenantId: string; isDefault: boolean; isSuperAdmin: boolean; tenant?: { id: string; name: string; code: string; status: string } }[]> {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return [];

  try {
    const { data: assignments, error } = await supabaseAdmin
      .from('tenant_user_assignments')
      .select('tenant_id, is_default, is_super_admin, tenants (id, name, code, status)')
      .eq('user_id', userId);

    if (error || !assignments) return [];

    return assignments.map((a: any) => ({
      tenantId: a.tenant_id,
      isDefault: a.is_default || false,
      isSuperAdmin: a.is_super_admin || false,
      tenant: a.tenants ? {
        id: a.tenants.id,
        name: a.tenants.name,
        code: a.tenants.code,
        status: a.tenants.status,
      } : undefined,
    }));
  } catch (error) {
    console.error('Error fetching user tenants:', error);
    return [];
  }
}

/**
 * Get user's default tenant ID
 */
export async function getUserDefaultTenantId(userId: string): Promise<string | null> {
  const tenants = await fetchUserTenants(userId);
  const defaultTenant = tenants.find(t => t.isDefault);
  if (defaultTenant) return defaultTenant.tenantId;
  return tenants.length > 0 ? tenants[0].tenantId : null;
}

/**
 * Switch user's active tenant (super-admin only for cross-tenant)
 */
export async function switchTenant(userId: string, tenantId: string, req: express.Request): Promise<{ success: boolean; error?: string }> {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return { success: false, error: 'Database not configured' };
  }

  // Verify user has access to this tenant
  const { data: assignment, error: assignmentError } = await supabaseAdmin
    .from('tenant_user_assignments')
    .select('tenant_id, is_super_admin')
    .eq('user_id', userId)
    .eq('tenant_id', tenantId)
    .maybeSingle();

  if (assignmentError || !assignment) {
    return { success: false, error: 'User does not have access to this tenant' };
  }

  // Update the current session's active_tenant_id
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (!token) {
    return { success: false, error: 'No active session' };
  }

  const tokenHash = hashToken(token);

  const { error: updateError } = await supabaseAdmin
    .from('user_sessions')
    .update({ active_tenant_id: tenantId })
    .eq('token_hash', tokenHash)
    .is('revoked_at', null);

  if (updateError) {
    return { success: false, error: 'Failed to update session' };
  }

  await writeAuditEvent({
    req,
    action: 'tenant.switch',
    entityType: 'tenant',
    entityId: tenantId,
    module: 'auth',
    details: { userId, tenantId }
  });

  return { success: true };
}

// ─── Session settings ────────────────────────────────────────────────────

const TENANT_SETTINGS_CACHE_TTL_MS = 30_000;
const tenantSettingsCache = new Map<string, { settings: Record<string, any> | null; fetchedAt: number }>();

export function invalidateTenantSessionSettingsCache(tenantId?: string | null): void {
  if (tenantId) {
    tenantSettingsCache.delete(tenantId);
  } else {
    tenantSettingsCache.clear();
  }
}

async function getTenantSettingsForSession(
  tenantId?: string | null,
  providedSettings?: Record<string, any> | null
): Promise<Record<string, any> | null> {
  if (providedSettings && typeof providedSettings === 'object') return providedSettings;
  if (!tenantId || !hasSupabaseAdminConfig || !supabaseAdmin) return null;

  const cached = tenantSettingsCache.get(tenantId);
  if (cached && Date.now() - cached.fetchedAt < TENANT_SETTINGS_CACHE_TTL_MS) {
    return cached.settings;
  }

  try {
    const { data, error } = await supabaseAdmin
      .from('tenants')
      .select('settings')
      .eq('id', tenantId)
      .maybeSingle();
    if (error) return cached?.settings ?? null;
    const settings = (data?.settings && typeof data.settings === 'object') ? data.settings : null;
    tenantSettingsCache.set(tenantId, { settings, fetchedAt: Date.now() });
    return settings;
  } catch {
    return cached?.settings ?? null;
  }
}

export async function fetchSessionSettings(
  tenantId?: string | null,
  tenantSettings?: Record<string, any> | null
): Promise<{ timeoutMs: number; timeoutMinutes: number; maxConcurrent: number }> {
  const defaultMinutes = Math.round(SESSION_TTL_MS / 60000);
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return { timeoutMs: SESSION_TTL_MS, timeoutMinutes: defaultMinutes, maxConcurrent: 3 };
  }
  try {
    const [settings, resolvedTenantSettings] = await Promise.all([
      getGlobalSettings(),
      getTenantSettingsForSession(tenantId, tenantSettings),
    ]);
    const globalMaxTimeoutMin = Number(settings?.session_timeout) || 0;
    const tenantTimeoutMin = Number(resolvedTenantSettings?.erpSettings?.session_timeout) || 0;
    const maxConcurrent = Number(settings?.max_concurrent_sessions) || 3;

    let effectiveTimeoutMin = 0;
    if (globalMaxTimeoutMin > 0 && tenantTimeoutMin > 0) {
      effectiveTimeoutMin = Math.min(tenantTimeoutMin, globalMaxTimeoutMin);
    } else if (globalMaxTimeoutMin > 0) {
      effectiveTimeoutMin = globalMaxTimeoutMin;
    } else if (tenantTimeoutMin > 0) {
      effectiveTimeoutMin = tenantTimeoutMin;
    }

    const timeoutMs = effectiveTimeoutMin > 0 ? effectiveTimeoutMin * 60 * 1000 : SESSION_TTL_MS;
    const timeoutMinutes = Math.max(1, Math.round(timeoutMs / 60000));
    return { timeoutMs, timeoutMinutes, maxConcurrent };
  } catch {
    return { timeoutMs: SESSION_TTL_MS, timeoutMinutes: defaultMinutes, maxConcurrent: 3 };
  }
}

export function resolveEffectiveUserTimeoutMs(baseTimeoutMs: number, user?: User | null): number {
  const userMins = Number((user as any)?.securitySettings?.sessionTimeoutMins ?? (user as any)?.security_settings?.sessionTimeoutMins) || 0;
  if (userMins > 0) {
    return Math.min(baseTimeoutMs, userMins * 60 * 1000);
  }
  return baseTimeoutMs;
}

export async function getEffectiveSessionTimeoutMinutes(req: express.Request, user?: User | null): Promise<number> {
  const { timeoutMs } = await fetchSessionSettings(req.tenant?.id || user?.activeTenantId, req.tenant?.settings);
  const effectiveMs = resolveEffectiveUserTimeoutMs(timeoutMs, user);
  return Math.max(1, Math.round(effectiveMs / 60000));
}

// ─── Session lifecycle ───────────────────────────────────────────────────

export async function createSession(user: User, req: express.Request, res: express.Response) {
  const token = createSessionToken();

  // Get user's default tenant — on a tenant subdomain the session is pinned
  // to that tenant so RLS/session context matches the URL.
  let activeTenantId: string | null = req.tenant?.id || null;
  if (!activeTenantId && !IS_FALLBACK_MODE && hasSupabaseAdminConfig && supabaseAdmin) {
    activeTenantId = await getUserDefaultTenantId(user.id);
  }

  const { timeoutMs, maxConcurrent } = await fetchSessionSettings(activeTenantId, req.tenant?.settings);
  const effectiveTimeoutMs = resolveEffectiveUserTimeoutMs(timeoutMs, user);
  const expiresAt = new Date(Date.now() + effectiveTimeoutMs);

  if (IS_FALLBACK_MODE) {
    fallbackSessions.set(token, { user, expiresAt: Date.now() + effectiveTimeoutMs });
    setRawSessionCookie(res, token, effectiveTimeoutMs);
    return;
  }

  if (hasSupabaseAdminConfig && supabaseAdmin) {
    const { data: activeSessions } = await supabaseAdmin
      .from('user_sessions')
      .select('id, created_at')
      .eq('user_id', user.id)
      .is('revoked_at', null)
      .order('created_at', { ascending: true });

    if (activeSessions && activeSessions.length >= maxConcurrent) {
      const toRevoke = activeSessions.slice(0, activeSessions.length - maxConcurrent + 1);
      for (const s of toRevoke) {
        await supabaseAdmin.from('user_sessions')
          .update({ revoked_at: new Date().toISOString() })
          .eq('id', s.id);
      }
    }

    await supabaseAdmin.from('user_sessions').insert({
      id: crypto.randomUUID(),
      user_id: user.id,
      token_hash: hashToken(token),
      expires_at: expiresAt.toISOString(),
      user_agent: req.headers['user-agent'] || null,
      ip_address: req.ip,
      last_activity: new Date().toISOString(),
      active_tenant_id: activeTenantId, // Add tenant context
    });
  } else {
    throw new Error('Database not configured');
  }

  setRawSessionCookie(res, token, effectiveTimeoutMs);
}

export async function getRequestUser(req: express.Request): Promise<User | null> {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (!token) return null;
  const isBackgroundPoll = req.headers['x-background-poll'] === '1';

  if (IS_FALLBACK_MODE) {
    const session = fallbackSessions.get(token);
    if (!session || session.expiresAt < Date.now()) {
      fallbackSessions.delete(token);
      return null;
    }
    if (!isBackgroundPoll) {
      const { timeoutMs } = await fetchSessionSettings(req.tenant?.id, req.tenant?.settings);
      const effectiveTimeoutMs = resolveEffectiveUserTimeoutMs(timeoutMs, session.user);
      session.expiresAt = Date.now() + effectiveTimeoutMs;
    }
    return session.user;
  }

  const tokenHash = hashToken(token);

  if (hasSupabaseAdminConfig && supabaseAdmin) {
    const { data: session, error } = await supabaseAdmin
      .from('user_sessions')
      .select('id, expires_at, revoked_at, last_activity, active_tenant_id, system_users (*)')
      .eq('token_hash', tokenHash)
      .is('revoked_at', null)
      .maybeSingle();

    if (error || !session) return null;

    const systemUser = Array.isArray(session.system_users) ? session.system_users[0] : session.system_users;
    if (!systemUser) return null;

    const user = mapSystemUserFromDb(systemUser);
    (user as any).forcePasswordChange = systemUser.force_password_change === true;

    const { timeoutMs } = await fetchSessionSettings(
      req.tenant?.id || session.active_tenant_id,
      req.tenant?.settings
    );
    const effectiveTimeoutMs = resolveEffectiveUserTimeoutMs(timeoutMs, user);

    const nowMs = Date.now();
    const expiresAtMs = new Date(session.expires_at).getTime();
    const lastActivityMs = session.last_activity ? new Date(session.last_activity).getTime() : null;

    if (expiresAtMs < nowMs || (lastActivityMs !== null && nowMs - lastActivityMs > effectiveTimeoutMs)) {
      await supabaseAdmin.from('user_sessions')
        .update({ revoked_at: new Date().toISOString() })
        .eq('id', session.id);
      return null;
    }

    if (!isBackgroundPoll) {
      await supabaseAdmin.from('user_sessions')
        .update({
          last_activity: new Date(nowMs).toISOString(),
          expires_at: new Date(nowMs + effectiveTimeoutMs).toISOString(),
        })
        .eq('id', session.id);
    }

    // Fetch tenant assignments for the user
    const tenantAssignments = await fetchUserTenants(user.id);
    user.availableTenants = tenantAssignments.map(t => t.tenant).filter(Boolean) as Tenant[];
    user.isSuperAdmin = tenantAssignments.some(t => t.isSuperAdmin);
    user.activeTenantId = session.active_tenant_id || undefined;

    return user;
  }

  return null;
}

export async function revokeRequestSession(req: express.Request) {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (!token) return;

  if (IS_FALLBACK_MODE) {
    fallbackSessions.delete(token);
    return;
  }

  const tokenHash = hashToken(token);

  if (!hasSupabaseAdminConfig || !supabaseAdmin) return;

  await supabaseAdmin
    .from('user_sessions')
    .update({ revoked_at: new Date().toISOString() })
    .eq('token_hash', tokenHash);
}

// ─── Authentication ──────────────────────────────────────────────────────

export async function authenticateUser(
  email: string,
  password: string,
  req: express.Request
): Promise<{ user?: User; error?: string; status: number; forcePasswordChange?: boolean }> {
  if (IS_FALLBACK_MODE) {
    const fallbackUser = FALLBACK_USERS.find(u => u.email === email);
    if (fallbackUser && password === FALLBACK_PASSWORD) {
      if (isAdminSubdomain(req) && !fallbackUser.isSuperAdmin && fallbackUser.role !== 'admin') {
        await writeAuditEvent({ req, user: fallbackUser, action: 'login.admin_denied', outcome: 'denied', module: 'auth', details: { email, mode: 'development-fallback' } });
        return { status: 403, error: 'Super admin access required to sign in on admin portal' };
      }
      await writeAuditEvent({ req, user: fallbackUser, action: 'login.success', module: 'auth', details: { mode: 'development-fallback' } });
      return { status: 200, user: fallbackUser, forcePasswordChange: false };
    }
    await writeAuditEvent({ req, action: 'login.failure', outcome: 'failure', details: { email, reason: 'invalid_fallback_credentials', mode: 'development-fallback' } });
    return { status: 401, error: 'Invalid credentials' };
  }

  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return { status: 503, error: 'Database not configured' };
  }

  const { data: dbUser, error } = await supabaseAdmin
    .from('system_users')
    .select('*')
    .eq('email', email)
    .maybeSingle();

  if (error || !dbUser || !dbUser.password_hash) {
    await writeAuditEvent({ req, action: 'login.failure', outcome: 'failure', details: { email, reason: 'unknown_user' } });
    return { status: 401, error: 'Invalid credentials' };
  }

  if (dbUser.locked_until && new Date(dbUser.locked_until).getTime() > Date.now()) {
    return { status: 423, error: 'Account is temporarily locked' };
  }

  const passwordOk = await bcrypt.compare(password, dbUser.password_hash);
  if (!passwordOk) {
    const newFailedCount = Number(dbUser.failed_login_count || 0) + 1;
    const lockoutUpdates: any = { failed_login_count: newFailedCount };
    if (newFailedCount >= MAX_FAILED_ATTEMPTS) {
      lockoutUpdates.locked_until = new Date(Date.now() + LOCKOUT_DURATION_MS).toISOString();
      lockoutUpdates.status = 'Locked';
    }
    await supabaseAdmin.from('system_users').update(lockoutUpdates).eq('id', dbUser.id);
    await writeAuditEvent({ req, user: mapSystemUserFromDb(dbUser), action: 'login.failure', outcome: 'failure', details: { email, reason: 'bad_password', failedCount: newFailedCount, locked: newFailedCount >= MAX_FAILED_ATTEMPTS } });
    return { status: 401, error: 'Invalid credentials' };
  }

  if (dbUser.status !== 'Active') {
    return { status: 403, error: `Account is ${dbUser.status}` };
  }

  const settings = await getGlobalSettings();
  const allowedIps = settings?.allowed_ips;
  if (allowedIps && Array.isArray(allowedIps) && allowedIps.length > 0) {
    const clientIp = req.ip || '';
    const isAllowed = allowedIps.some((entry: any) => {
      if (typeof entry === 'string') return entry.trim() === clientIp;
      if (entry && typeof entry.ip === 'string') return entry.ip.trim() === clientIp;
      return false;
    });
    if (!isAllowed) {
      await writeAuditEvent({ req, user: mapSystemUserFromDb(dbUser), action: 'login.ip_blocked', outcome: 'denied', module: 'auth', details: { email, ip: clientIp } });
      return { status: 403, error: 'Access denied from this IP address' };
    }
  }

  const securitySettings = dbUser.security_settings || {};
  const deviceRestrictions = (securitySettings as any)?.deviceRestrictions;
  if (deviceRestrictions?.enabled) {
    const userAgent = req.headers['user-agent'] || '';
    const clientIp = req.ip || '';
    const { data: knownSessions } = await supabaseAdmin
      .from('user_sessions')
      .select('user_agent, ip_address')
      .eq('user_id', dbUser.id)
      .is('revoked_at', null)
      .not('user_agent', 'is', null);
    const knownDevices = (knownSessions || []).map((s: any) => `${s.user_agent}|${s.ip_address}`);
    const currentDevice = `${userAgent}|${clientIp}`;
    const isKnownDevice = knownDevices.some((d: string) => d === currentDevice);
    if (!isKnownDevice && knownDevices.length > 0) {
      await writeAuditEvent({ req, user: mapSystemUserFromDb(dbUser), action: 'login.device_blocked', outcome: 'denied', module: 'auth', details: { email, device: currentDevice } });
      return { status: 403, error: 'Access denied from unknown device. Contact an administrator to approve this device.' };
    }
  }

  await supabaseAdmin
    .from('system_users')
    .update({ failed_login_count: 0, locked_until: null, last_login: new Date().toISOString() })
    .eq('id', dbUser.id);

  const user = mapSystemUserFromDb(dbUser);
  user.lastLogin = new Date().toISOString();

  // Fetch tenant assignments for the user
  const tenantAssignments = await fetchUserTenants(user.id);
  user.availableTenants = tenantAssignments.map(t => t.tenant).filter(Boolean) as Tenant[];
  user.isSuperAdmin = tenantAssignments.some(t => t.isSuperAdmin);
  const defaultTenant = tenantAssignments.find(t => t.isDefault);
  user.activeTenantId = defaultTenant?.tenantId || tenantAssignments[0]?.tenantId;

  // Reject non-super-admins trying to sign in on the admin subdomain
  if (isAdminSubdomain(req) && !user.isSuperAdmin) {
    await writeAuditEvent({ req, user, action: 'login.admin_denied', outcome: 'denied', module: 'auth', details: { email } });
    return { status: 403, error: 'Super admin access required to sign in on admin portal' };
  }

  // Tenant subdomain (<code>.seledabet.com): the subdomain is the tenant
  // context. Non-super-admins must belong to that tenant; everyone who logs
  // in here starts with it as the active tenant.
  const subdomainTenant = req.tenant;
  if (subdomainTenant) {
    const hasAccess = user.isSuperAdmin ||
      tenantAssignments.some(t => t.tenantId === subdomainTenant.id || t.tenant?.code === subdomainTenant.code);
    if (!hasAccess) {
      await writeAuditEvent({ req, user, action: 'login.tenant_denied', outcome: 'denied', module: 'auth', details: { tenant: subdomainTenant.code } });
      return { status: 403, error: 'No access to this tenant' };
    }
    user.activeTenantId = subdomainTenant.id;
  }

  const forcePasswordChange = dbUser.force_password_change === true;
  return { status: 200, user, forcePasswordChange };
}

// ─── Permission check ────────────────────────────────────────────────────

export { userCan } from '../authHelpers';

// ─── Password policy ─────────────────────────────────────────────────────

export async function fetchPasswordPolicy(): Promise<PasswordPolicy | null> {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return null;
  try {
    const settings = await getGlobalSettings();
    if (settings?.password_complexity) {
      return resolvePolicy(settings.password_complexity);
    }
  } catch {}
  return null;
}

// ─── Audit event writing ─────────────────────────────────────────────────

/**
 * Write an audit event to the database.
 *
 * This is the COMPLETE version from server.ts — uses crypto.randomUUID(),
 * req.ip for the IP address, and has 42P01 retry logic (creates the table
 * if it doesn't exist, then retries the insert).
 */
export async function writeAuditEvent(params: {
  req: express.Request;
  user?: User | null;
  action: string;
  entityType?: string;
  entityId?: string;
  module?: string;
  outcome?: 'success' | 'failure' | 'denied';
  details?: Record<string, unknown>;
}) {
  const event = {
    id: crypto.randomUUID(),
    user_id: params.user?.id || null,
    user_name: params.user?.name || null,
    action: params.action,
    entity_type: params.entityType || null,
    entity_id: params.entityId || null,
    module: params.module || null,
    ip_address: params.req.ip,
    user_agent: params.req.headers['user-agent'] || null,
    outcome: params.outcome || 'success',
    details: params.details || {},
  };

  if (hasSupabaseAdminConfig && supabaseAdmin) {
    try {
      const { error } = await supabaseAdmin.from('audit_events').insert(event);
      if (error && error.code === '42P01') {
        await ensureAuditEventsTable();
        const retry = await supabaseAdmin.from('audit_events').insert(event);
        if (!retry.error) return;
      } else if (!error) {
        return;
      }
    } catch (_) {}
  }
}

// ─── Table existence checks ──────────────────────────────────────────────

export async function ensurePendingAdminChangesTable() {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return;
  try {
    const { error } = await supabaseAdmin.from('pending_admin_changes').select('id').limit(0);
    if (error && error.code === '42P01') {
      const url = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
      const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
      await fetch(`${url}/rest/v1/rpc/exec_sql`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}` },
        body: JSON.stringify({ query: `CREATE TABLE IF NOT EXISTS pending_admin_changes (id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT, change_type TEXT NOT NULL, submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), submitted_by TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Pending', payload JSONB NOT NULL); CREATE INDEX IF NOT EXISTS idx_pending_admin_changes_status ON pending_admin_changes (status);` }),
      }).catch(() => null);
    }
  } catch (_) {}
}

export async function ensureAuditEventsTable() {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return;
  try {
    const { error } = await supabaseAdmin.from('audit_events').select('id').limit(0);
    if (error && error.code === '42P01') {
      const url = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
      const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
      await fetch(`${url}/rest/v1/rpc/exec_sql`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}` },
        body: JSON.stringify({ query: `CREATE TABLE IF NOT EXISTS audit_events (id TEXT PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), user_id TEXT, user_name TEXT, action TEXT NOT NULL, entity_type TEXT, entity_id TEXT, module TEXT, ip_address TEXT, user_agent TEXT, outcome TEXT NOT NULL DEFAULT 'success', details JSONB NOT NULL DEFAULT '{}'::jsonb); CREATE INDEX IF NOT EXISTS idx_audit_events_timestamp ON audit_events(created_at DESC); CREATE INDEX IF NOT EXISTS idx_audit_events_action ON audit_events(action);` }),
      }).catch(() => null);
    }
  } catch (_) {}
}

// ─── API integration processing ──────────────────────────────────────────

export function processApiIntegrationsOnRead(raw: any): any[] {
  if (!raw) return [];
  let integrations: any[];
  if (typeof raw === 'string') {
    try { integrations = JSON.parse(raw); } catch { return []; }
  } else if (Array.isArray(raw)) {
    integrations = raw;
  } else {
    return [];
  }
  return integrations.map((item: any) => {
    const processed = { ...item };
    if (item.apiKey) {
      try {
        const decrypted = decryptIfEncrypted(item.apiKey);
        processed.apiKey = maskApiKey(decrypted);
      } catch {
        processed.apiKey = maskApiKey(item.apiKey);
      }
    }
    return processed;
  });
}

export function processApiIntegrationsOnWrite(integrations: any[]): any[] {
  if (!Array.isArray(integrations)) return [];
  return integrations.map((item: any) => {
    const processed = { ...item };
    if (item.apiKey && !isEncrypted(item.apiKey)) {
      try {
        processed.apiKey = encrypt(item.apiKey);
      } catch (e) {
        console.error('[CRYPTO] Failed to encrypt API key:', e);
      }
    }
    return processed;
  });
}

// ─── Derived permissions wrapper ─────────────────────────────────────────

export async function enrichUserWithDerivedPermissions(user: User): Promise<User> {
  return enrichUserShared(user);
}
