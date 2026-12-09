/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * 
 * Authentication Helper Functions
 * Extracted from server.ts to enable reuse across middleware and routes
 */

import express from 'express';
import type { User } from '../types/erp';
import { isFullAccessRole } from '../types/erp';
import { hasSupabaseAdminConfig, supabaseAdmin } from './supabaseAdmin';
import crypto from 'crypto';

const SESSION_COOKIE = 'hotel_erp_session';

// Legacy permission mapping for backward compatibility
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

/**
 * Parse cookies from request header
 */
function parseCookies(header?: string) {
  try {
    return Object.fromEntries((header || '').split(';').map(part => {
      const [key, ...value] = part.trim().split('=');
      return [key, decodeURIComponent(value.join('='))];
    }).filter(([key]) => key));
  } catch (error) {
    console.error('Error parsing cookies:', error);
    return {};
  }
}

/**
 * Hash session token for storage/lookup
 */
function hashToken(token: string) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/**
 * Map database user record to User type
 */
function mapSystemUserFromDb(db: any): User {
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
    moduleAccess: db.module_access || undefined,
    permissionMatrix: db.permission_matrix || undefined,
    securitySettings: db.security_settings || undefined,
    dataRestrictions: db.data_restrictions || undefined,
    allowedTabs: db.allowed_tabs || undefined,
    allowedSettings: db.allowed_settings || undefined,
  };
}

/**
 * Normalize permission action to standard format
 */
function normalizePermission(action: string) {
  return legacyPermissionMap[action] || action;
}

/**
 * Get authenticated user from request session
 * Checks cookie first, then Authorization: Bearer header as fallback
 */
export async function getRequestUser(req: express.Request): Promise<User | null> {
  let token = parseCookies(req.headers.cookie)[SESSION_COOKIE];

  // Fallback: check Authorization: Bearer header
  if (!token) {
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      token = authHeader.slice(7);
    }
  }

  if (!token) return null;

  const tokenHash = hashToken(token);

  if (!hasSupabaseAdminConfig || !supabaseAdmin) return null;

  const { data: session, error } = await supabaseAdmin
    .from('user_sessions')
    .select('id, expires_at, revoked_at, system_users (*)')
    .eq('token_hash', tokenHash)
    .is('revoked_at', null)
    .maybeSingle();

  if (error || !session || new Date(session.expires_at).getTime() < Date.now()) return null;
  const systemUser = Array.isArray(session.system_users) ? session.system_users[0] : session.system_users;
  if (!systemUser) return null;
  return mapSystemUserFromDb(systemUser);
}

/**
 * Permission check context for granular RBAC (Step 3.2)
 */
export interface PermissionContext {
  module?: string;
  department?: string;
  recordOwnerId?: string;
  field?: string;
}

/**
 * Extract normalized permission codes from a role record
 * (supports both normalized `role_permissions` rows and legacy JSONB `permissions`).
 */
export function extractRolePermissionCodes(role: any): string[] {
  if (!role) return [];
  const codes = new Set<string>();
  if (Array.isArray(role.role_permissions)) {
    for (const rp of role.role_permissions) {
      const perm = Array.isArray(rp?.permissions) ? rp.permissions[0] : rp?.permissions;
      if (perm?.code) codes.add(String(perm.code));
    }
  }
  const rawJson = role.permissions;
  if (Array.isArray(rawJson)) {
    for (const code of rawJson) {
      if (typeof code === 'string' && code) codes.add(code);
    }
  } else if (rawJson && typeof rawJson === 'object') {
    for (const [cat, actions] of Object.entries(rawJson)) {
      if (Array.isArray(actions)) {
        for (const act of actions) {
          if (typeof act === 'string' && act) {
            codes.add(act.includes(':') ? act : `${cat}:${act}`);
          }
        }
      }
    }
  }
  return Array.from(codes);
}

/**
 * Evaluate explicit user-level permission overrides (allowedSettings + permissionMatrix).
 * Returns `false` if explicitly denied, `true` if explicitly allowed, or `null` if not overridden.
 */
function evaluateUserOverride(user: User, action: string, permissionCode: string): boolean | null {
  const sources: Array<Record<string, boolean | undefined> | undefined> = [
    user.permissionMatrix as Record<string, boolean | undefined> | undefined,
    user.allowedSettings as Record<string, boolean | undefined> | undefined,
  ];
  // Check explicit denies first across both raw action and normalized permissionCode
  for (const src of sources) {
    if (!src || typeof src !== 'object') continue;
    if (src[permissionCode] === false || src[action] === false) return false;
  }
  for (const src of sources) {
    if (!src || typeof src !== 'object') continue;
    if (src[permissionCode] === true || src[action] === true) return true;
  }
  return null;
}

const SALES_BASE_WRITE_ROLES = new Set([
  'sales',
  'sales_manager',
  'sales_director',
  'operations',
  'ops_manager',
  'operations_manager',
]);

function hasModuleWriteAccess(moduleAccess: any, prefixes: string[]): boolean {
  if (!moduleAccess || typeof moduleAccess !== 'object' || Array.isArray(moduleAccess)) return false;
  for (const [key, val] of Object.entries(moduleAccess)) {
    const k = key.toLowerCase();
    if (!prefixes.some((p) => k === p || k.startsWith(`${p}_`) || k.startsWith(`${p}:`))) continue;
    if (val && typeof val === 'object' && ((val as any).edit === true || (val as any).admin === true)) {
      return true;
    }
  }
  return false;
}

function hasExplicitReadOnlyModule(moduleAccess: any, prefixes: string[]): boolean {
  if (!moduleAccess || typeof moduleAccess !== 'object' || Array.isArray(moduleAccess)) return false;
  let sawMatchingKey = false;
  for (const [key, val] of Object.entries(moduleAccess)) {
    const k = key.toLowerCase();
    if (!prefixes.some((p) => k === p || k.startsWith(`${p}_`) || k.startsWith(`${p}:`))) continue;
    sawMatchingKey = true;
    if (val && typeof val === 'object' && ((val as any).edit === true || (val as any).admin === true)) {
      return false;
    }
  }
  return sawMatchingKey;
}

function roleGrantsPermission(role: any, permissionCode: string): boolean {
  if (!role || role.is_active === false) return false;
  if (role.is_superuser) return true;
  const codes = extractRolePermissionCodes(role);
  if (codes.includes(permissionCode)) return true;
  if (permissionCode.startsWith('sales:')) {
    if (codes.includes('sales:write')) return true;
    if (hasModuleWriteAccess(role.module_access, ['sales'])) return true;
  }
  return false;
}

/**
 * Check if user has permission for specific action with optional context
 * Supports module, department, record-owner, and field-level permissions
 */
export async function userCan(user: User | null, action: string, context?: PermissionContext): Promise<boolean> {
  const permissionCode = normalizePermission(action);
  if (!user || user.status === 'Inactive' || user.status === 'Pending' || user.status === 'Suspended' || user.status === 'Locked') return false;

  // Guests never hold ERP system permissions
  if (String(user.role || '').trim().toLowerCase() === 'guest') return false;

  // Platform super-admins bypass granular checks
  if (user.isSuperAdmin) return true;

  // Explicit per-user deny always wins (before role or full-access fallback, except superAdmin above)
  const userOverride = evaluateUserOverride(user, action, permissionCode);
  if (userOverride === false) return false;
  if (permissionCode.startsWith('sales:') && permissionCode !== 'sales:write' && userOverride !== true) {
    if (evaluateUserOverride(user, 'sales:write', 'sales:write') === false) return false;
  }

  // Context constraints apply uniformly to non-full-access users
  const isFullAccess = isFullAccessRole(user.role);
  if (!isFullAccess) {
    if (context?.field) {
      const fieldPermission = `${permissionCode}:field:${context.field}`;
      const fieldVal = user.allowedSettings?.[fieldPermission] ?? user.permissionMatrix?.[fieldPermission];
      if (fieldVal === false) return false;
      if (fieldVal === true) return true;
    }

    if (context?.department && user.department !== context.department) {
      const allowedDepts = user.dataRestrictions?.allowedDepartments || [];
      const allowAllDepts = user.dataRestrictions?.allowAllDepartments === true;
      const crossDeptPermission = `${permissionCode}:department:*`;
      const hasCrossDept = Boolean(
        user.allowedSettings?.[crossDeptPermission] ||
        user.permissionMatrix?.[crossDeptPermission] ||
        allowAllDepts ||
        allowedDepts.includes(context.department)
      );
      if (!hasCrossDept) {
        return false;
      }
    }

    if (context?.recordOwnerId && context.recordOwnerId !== user.id) {
      const ownerPermission = `${permissionCode}:owner`;
      if (!user.allowedSettings?.[ownerPermission] && !user.permissionMatrix?.[ownerPermission]) {
        return false;
      }
    }
  }

  // Explicit per-user allow (already passed context checks above)
  if (userOverride === true) return true;

  if (isFullAccess) return true;

  if (permissionCode.startsWith('sales:')) {
    if (hasModuleWriteAccess(user.moduleAccess, ['sales'])) return true;
    const roleKey = String(user.role || '').trim().toLowerCase();
    if (!user.customRoleId && SALES_BASE_WRITE_ROLES.has(roleKey) && !hasExplicitReadOnlyModule(user.moduleAccess, ['sales'])) {
      return true;
    }
  }

  if (!hasSupabaseAdminConfig || !supabaseAdmin) return false;

  // 1. If user has a custom role, check it (respecting is_active!)
  if (user.customRoleId) {
    const { data: roleData, error: roleError } = await supabaseAdmin
      .from('roles')
      .select('is_active, is_superuser, module_access, permissions, role_permissions ( permissions ( code ) )')
      .eq('id', user.customRoleId)
      .maybeSingle();
    if (!roleError && roleData && roleGrantsPermission(roleData, permissionCode)) {
      return true;
    }
    // Also check custom_roles table if customRoleId references migration-144 custom_roles
    const { data: legacyCustomRole } = await supabaseAdmin
      .from('custom_roles')
      .select('is_active, permissions')
      .eq('id', user.customRoleId)
      .maybeSingle();
    if (legacyCustomRole && legacyCustomRole.is_active !== false) {
      if ((legacyCustomRole.permissions as any)?.all === true) return true;
      const codes = extractRolePermissionCodes(legacyCustomRole);
      if (codes.includes(permissionCode) || (permissionCode.startsWith('sales:') && codes.includes('sales:write'))) return true;
    }
  }

  // 2. Check normalized user_roles table
  const { data: userRolesData, error: userRolesErr } = await supabaseAdmin
    .from('user_roles')
    .select('roles (is_active, is_superuser, module_access, permissions, role_permissions (permissions (code)))')
    .eq('user_id', user.id);

  if (!userRolesErr && Array.isArray(userRolesData)) {
    const matched = userRolesData.some((row: any) => {
      const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
      return roleGrantsPermission(role, permissionCode);
    });
    if (matched) return true;
  }

  // 3. Check multi-role / property-scoped user_role_assignments (migration 144)
  const { data: assignmentsData } = await supabaseAdmin
    .from('user_role_assignments')
    .select('expires_at, is_active, role_id')
    .eq('user_id', user.id)
    .eq('is_active', true);

  if (Array.isArray(assignmentsData) && assignmentsData.length > 0) {
    const now = Date.now();
    const activeRoleIds = assignmentsData
      .filter((a: any) => !a.expires_at || new Date(a.expires_at).getTime() > now)
      .map((a: any) => a.role_id)
      .filter(Boolean);
    if (activeRoleIds.length > 0) {
      const [{ data: assignedRoles }, { data: assignedCustomRoles }] = await Promise.all([
        supabaseAdmin
          .from('roles')
          .select('is_active, is_superuser, module_access, permissions, role_permissions (permissions (code))')
          .in('id', activeRoleIds),
        supabaseAdmin
          .from('custom_roles')
          .select('is_active, permissions')
          .in('id', activeRoleIds),
      ]);
      const matchedRoles = (assignedRoles || []).some((r: any) => roleGrantsPermission(r, permissionCode));
      if (matchedRoles) return true;
      const matchedCustom = (assignedCustomRoles || []).some((r: any) => {
        if (r.is_active === false) return false;
        if ((r.permissions as any)?.all === true) return true;
        const codes = extractRolePermissionCodes(r);
        return codes.includes(permissionCode) || (permissionCode.startsWith('sales:') && codes.includes('sales:write'));
      });
      if (matchedCustom) return true;
    }
  }

  // 4. Fallback: resolve standard base role by name in `roles` table
  // (covers newly created users whose `user_roles` join row was not seeded)
  const roleName = String(user.role || '').trim();
  if (roleName && roleName !== 'custom' && roleName !== 'member') {
    const { data: baseRole } = await supabaseAdmin
      .from('roles')
      .select('is_active, is_superuser, module_access, permissions, role_permissions (permissions (code))')
      .ilike('name', roleName)
      .maybeSingle();
    if (roleGrantsPermission(baseRole, permissionCode)) {
      return true;
    }
  }

  return false;
}

/**
 * Revoke user session
 * Checks cookie first, then Authorization: Bearer header as fallback
 */
export async function revokeRequestSession(req: express.Request) {
  let token = parseCookies(req.headers.cookie)[SESSION_COOKIE];

  // Fallback: check Authorization: Bearer header
  if (!token) {
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      token = authHeader.slice(7);
    }
  }

  if (!token) return;

  const tokenHash = hashToken(token);

  if (!hasSupabaseAdminConfig || !supabaseAdmin) return;

  await supabaseAdmin
    .from('user_sessions')
    .update({ revoked_at: new Date().toISOString() })
    .eq('token_hash', tokenHash);
}

/**
 * Clear session cookie from response
 */
export function clearSessionCookie(res: express.Response) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`);
}

// ----------------------------------------------------------------
// TOTP helpers (RFC 6238) — no external dependencies
// ----------------------------------------------------------------

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Decode(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (const char of cleaned) {
    const val = BASE32_ALPHABET.indexOf(char);
    bits += val.toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

function generateHotp(secret: Buffer, counter: bigint): string {
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(counter);
  const hmac = crypto.createHmac('sha1', secret).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code = ((hmac[offset] & 0x7f) << 24 |
                (hmac[offset + 1] & 0xff) << 16 |
                (hmac[offset + 2] & 0xff) << 8 |
                (hmac[offset + 3] & 0xff)) % 1_000_000;
  return code.toString().padStart(6, '0');
}

function generateTotp(secret: string, timeStepSeconds = 30, window = 1): string[] {
  const decoded = base32Decode(secret);
  const now = Math.floor(Date.now() / 1000);
  const currentStep = BigInt(Math.floor(now / timeStepSeconds));
  const codes: string[] = [];
  for (let i = -window; i <= window; i++) {
    codes.push(generateHotp(decoded, currentStep + BigInt(i)));
  }
  return codes;
}

/**
 * Verify a TOTP code against a base32-encoded secret.
 * Allows a small time window for clock drift.
 */
export function verifyTotp(secret: string | null | undefined, code: string): boolean {
  if (!secret || !/^\d{6}$/.test(code)) return false;
  return generateTotp(secret).includes(code);
}

/**
 * Set current user ID in session variable for audit triggers (Step 3.3)
 * This allows DB triggers to capture the actor for audit events
 */
export async function setAuditContext(userId: string): Promise<void> {
  if (hasSupabaseAdminConfig && supabaseAdmin) {
    await supabaseAdmin.rpc('set_config', { p_key: 'app.user_id', p_value: userId });
  }
}

/**
 * Set session token hash for RLS policies
 * This is required for tenant isolation policies to work correctly
 */
export async function setSessionContext(sessionTokenHash: string): Promise<void> {
  if (hasSupabaseAdminConfig && supabaseAdmin) {
    await supabaseAdmin.rpc('set_config', { p_key: 'app.session_token_hash', p_value: sessionTokenHash });
  }
}

/**
 * Set both audit context and session context for a request
 */
export async function setRequestContext(userId: string, sessionTokenHash: string): Promise<void> {
  await setAuditContext(userId);
  await setSessionContext(sessionTokenHash);
}

/**
 * Clear audit context (set to null)
 */
export async function clearAuditContext(): Promise<void> {
  if (hasSupabaseAdminConfig && supabaseAdmin) {
    await supabaseAdmin.rpc('set_config', { p_key: 'app.user_id', p_value: null });
  }
}

/**
 * Generate a new base32 MFA secret suitable for TOTP apps.
 */
export function generateMfaSecret(): string {
  const bytes = crypto.randomBytes(20);
  let secret = '';
  let bits = '';
  for (const byte of bytes) {
    bits += byte.toString(2).padStart(8, '0');
  }
  for (let i = 0; i < bits.length; i += 5) {
    if (i + 5 > bits.length) break;
    secret += BASE32_ALPHABET[parseInt(bits.slice(i, i + 5), 2)];
  }
  return secret;
}
