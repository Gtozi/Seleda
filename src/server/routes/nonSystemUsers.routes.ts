/**
 * Non-System Users Permission & Access Control Routes
 *
 * Manages identities and access control outside `system_users`:
 *  1. HR Employees without ERP system accounts (view, link, or provision system access)
 *  2. Guest Portal accounts (`guests` + `guest_sessions` + `preferences.portalAccess` capability flags)
 *  3. External / Physical Access Grants (`sec_access_grants` — contractors, temporary access, visitors)
 *
 * Mounted at /api/admin/non-system-users.
 */

import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { authenticate, requirePermission } from '../middleware/auth';
import { isAdminSubdomain } from '../middleware/subdomain';
import { hasSupabaseAdminConfig, supabaseAdmin } from '../supabaseAdmin';
import { writeAuditEvent, fetchPasswordPolicy } from '../services/sessionService';
import { mapSystemUserFromDb } from '../services/sharedServices';
import { validatePassword } from '../../lib/passwordPolicy';
import {
  resolveGuestPortalAccess,
  buildGuestPortalAccessUpdate,
  GUEST_CAPABILITY_META,
} from '../services/guestAccessPolicy';

const router = Router();
const guard = [authenticate, requirePermission('users:manage')];

function resolveScopedTenantId(req: any): string | null {
  if (req.user?.isSuperAdmin && isAdminSubdomain(req)) return null;
  return req.tenant?.id || req.user?.activeTenantId || null;
}

function dbNotConfigured(res: any) {
  return res.status(503).json({ error: 'Database not configured' });
}

// ── Overview: Employees, Guest Portal Users, External Access Grants ─────────

router.get('/overview', ...guard, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return dbNotConfigured(res);

  const tenantId = resolveScopedTenantId(req);

  // Resolve tenant system_users first so employee linking respects tenant scope
  let sysUsersQuery = supabaseAdmin
    .from('system_users')
    .select('id, name, email, role, role_description, department, status, linked_employee_id, property_id, custom_role_id');

  if (tenantId) {
    const { data: assignments } = await supabaseAdmin
      .from('tenant_user_assignments')
      .select('user_id')
      .eq('tenant_id', tenantId);
    const ids = (assignments || []).map((a: any) => a.user_id).filter(Boolean);
    sysUsersQuery = ids.length > 0 ? sysUsersQuery.in('id', ids) : sysUsersQuery.in('id', ['__none__']);
  }

  const [sysUsersRes, propsRes, empRes, guestsRes, guestSessionsRes, grantsRes, contractorsRes] = await Promise.all([
    sysUsersQuery.order('name'),
    supabaseAdmin.from('properties').select('id, property_name').order('property_name'),
    supabaseAdmin.from('employees').select('*').order('name').limit(500),
    supabaseAdmin
      .from('guests')
      .select('id, name, email, phone, status, loyalty_points, property_id, force_password_change, password_hash, last_login_at, preferences, created_at')
      .order('name')
      .limit(500),
    supabaseAdmin
      .from('guest_sessions')
      .select('id, guest_id, expires_at, last_activity, revoked_at')
      .is('revoked_at', null)
      .gt('expires_at', new Date().toISOString()),
    supabaseAdmin.from('sec_access_grants').select('*').order('created_at', { ascending: false }).limit(300),
    supabaseAdmin.from('transport_contractors').select('*').order('name').limit(200),
  ]);

  const systemUsers = sysUsersRes.data || [];
  const byEmployeeId = new Map<string, any>();
  const byEmail = new Map<string, any>();
  for (const su of systemUsers) {
    if (su.linked_employee_id) byEmployeeId.set(String(su.linked_employee_id), su);
    if (su.email) byEmail.set(String(su.email).trim().toLowerCase(), su);
  }

  const employees = (empRes.error ? [] : empRes.data || []).map((e: any) => {
    const linked = byEmployeeId.get(String(e.id)) || (e.email ? byEmail.get(String(e.email).trim().toLowerCase()) : null) || null;
    return {
      id: e.id,
      name: e.name,
      email: e.email || null,
      phone: e.phone || null,
      department: e.department || null,
      position: e.position || null,
      status: e.status || 'Active',
      propertyId: e.property_id || null,
      employmentType: e.employment_type || null,
      employeeNumber: e.employee_number || null,
      hasSystemAccess: Boolean(linked),
      linkedSystemUser: linked
        ? {
            id: linked.id,
            name: linked.name,
            email: linked.email,
            role: linked.role,
            roleDescription: linked.role_description || linked.role,
            status: linked.status,
          }
        : null,
    };
  });

  const activeSessionsByGuest = new Map<string, number>();
  for (const s of (guestSessionsRes.error ? [] : guestSessionsRes.data || [])) {
    activeSessionsByGuest.set(s.guest_id, (activeSessionsByGuest.get(s.guest_id) || 0) + 1);
  }

  const guests = (guestsRes.error ? [] : guestsRes.data || []).map((g: any) => ({
    id: g.id,
    name: g.name,
    email: g.email || null,
    phone: g.phone || null,
    status: g.status || 'Regular',
    loyaltyPoints: Number(g.loyalty_points) || 0,
    propertyId: g.property_id || null,
    hasCustomPassword: Boolean(g.password_hash),
    forcePasswordChange: Boolean(g.force_password_change),
    lastLoginAt: g.last_login_at || null,
    activeSessionCount: activeSessionsByGuest.get(g.id) || 0,
    portalAccess: resolveGuestPortalAccess(g.preferences),
  }));

  const accessGrants = grantsRes.error ? [] : grantsRes.data || [];
  const contractors = contractorsRes.error ? [] : contractorsRes.data || [];

  return res.json({
    employees,
    guests,
    accessGrants,
    contractors,
    properties: propsRes.data || [],
    guestCapabilityMeta: GUEST_CAPABILITY_META,
  });
});

// ── Provision a system_users account from an HR Employee ─────────────────

router.post('/employees/:employeeId/provision', ...guard, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return dbNotConfigured(res);

  const { employeeId } = req.params;
  const {
    email: bodyEmail,
    role = 'member',
    customRoleId = null,
    department,
    propertyId,
    password: rawPassword,
    allowedTabs = [],
    allowedSettings = {},
    forcePasswordChange = true,
  } = req.body || {};

  const { data: employee, error: empErr } = await supabaseAdmin
    .from('employees')
    .select('*')
    .eq('id', employeeId)
    .maybeSingle();
  if (empErr) return res.status(500).json({ error: empErr.message });
  if (!employee) return res.status(404).json({ error: 'Employee not found' });

  const email = String(bodyEmail || employee.email || '').trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'A valid email address is required to provision system access' });
  }

  if (!req.user?.isSuperAdmin && String(role).toLowerCase() === 'super_admin') {
    return res.status(403).json({ error: 'Cannot assign super_admin role' });
  }

  if (rawPassword) {
    const policy = await fetchPasswordPolicy();
    const pv = validatePassword(rawPassword, policy);
    if (!pv.valid) return res.status(400).json({ error: pv.errors.join('; ') });
  }

  // Check if a system user already exists for this employee or email
  const { data: existingUser } = await supabaseAdmin
    .from('system_users')
    .select('id, email')
    .or(`linked_employee_id.eq.${employeeId},email.eq.${email}`)
    .maybeSingle();
  if (existingUser) {
    return res.status(409).json({ error: `A system account already exists (${existingUser.email}). Use Link instead.` });
  }

  const generatedPassword = !rawPassword;
  const password = rawPassword || `Tmp-${crypto.randomBytes(4).toString('base64url')}`;
  const passwordHash = await bcrypt.hash(password, 10);
  const newId = `U-${Date.now()}`;
  const tenantId = resolveScopedTenantId(req);

  let authUserId: string | null = null;
  const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { name: employee.name, role },
  });
  if (authError) {
    if (authError.message.includes('already') || authError.message.includes('registered')) {
      const { data: existingAuth } = await supabaseAdmin
        .from('auth.users')
        .select('id')
        .eq('email', email)
        .maybeSingle();
      authUserId = existingAuth?.id || null;
    } else {
      return res.status(400).json({ error: `Auth user creation failed: ${authError.message}` });
    }
  } else {
    authUserId = authData.user.id;
  }

  let roleDesc = String(role);
  if (customRoleId) {
    const { data: cr } = await supabaseAdmin
      .from('roles')
      .select('display_name, role_label, name')
      .eq('id', customRoleId)
      .maybeSingle();
    if (cr) roleDesc = cr.role_label || cr.display_name || cr.name;
  }

  const resolvedDept = department !== undefined ? department : (employee.department || null);
  const userRow: Record<string, any> = {
    id: newId,
    name: employee.name,
    email,
    role,
    role_description: roleDesc,
    avatar_initials: employee.avatar_initials || employee.name?.slice(0, 2).toUpperCase() || 'U',
    status: employee.status === 'Active' ? 'Active' : 'Inactive',
    linked_employee_id: employee.id,
    property_id: propertyId || employee.property_id || null,
    username: employee.employee_number || email.split('@')[0],
    mobile_number: employee.phone || null,
    department: resolvedDept,
    custom_role_id: customRoleId || null,
    security_settings: {},
    data_restrictions: {},
    allowed_tabs: Array.isArray(allowedTabs) ? allowedTabs : [],
    allowed_settings: allowedSettings && typeof allowedSettings === 'object' ? allowedSettings : {},
    permission_matrix: {},
    password_hash: passwordHash,
    force_password_change: generatedPassword ? true : Boolean(forcePasswordChange),
    auth_user_id: authUserId,
  };

  let { data, error } = await supabaseAdmin
    .from('system_users')
    .insert(tenantId ? { ...userRow, tenant_id: tenantId } : userRow)
    .select()
    .single();
  if (error && tenantId && (error.code === '42703' || error.message?.includes('tenant_id'))) {
    ({ data, error } = await supabaseAdmin.from('system_users').insert(userRow).select().single());
  }
  if (error) return res.status(500).json({ error: error.message });

  if (tenantId) {
    await supabaseAdmin.from('tenant_user_assignments').upsert({
      user_id: newId,
      tenant_id: tenantId,
      is_default: true,
      is_super_admin: false,
      created_at: new Date().toISOString(),
    }, { onConflict: 'user_id,tenant_id' });
  }

  // Sync user_roles if base role matches a roles row
  if (role && role !== 'custom' && role !== 'member') {
    const { data: roleRow } = await supabaseAdmin.from('roles').select('id').ilike('name', role).maybeSingle();
    if (roleRow?.id) {
      try {
        await supabaseAdmin.from('user_roles').insert({ user_id: newId, role_id: roleRow.id });
      } catch {
        // non-fatal if role already linked or table constraint differs
      }
    }
  }

  // Sync employee email if employee didn't have one
  if (!employee.email) {
    await supabaseAdmin.from('employees').update({ email }).eq('id', employee.id);
  }

  await writeAuditEvent({
    req,
    user: req.user!,
    action: 'employee.provisioned_to_system_user',
    entityType: 'Employee',
    entityId: employee.id,
    module: 'admin',
    details: { systemUserId: newId, email, role, customRoleId, tenantId },
  });

  return res.status(201).json({
    success: true,
    user: mapSystemUserFromDb(data),
    temporaryPassword: generatedPassword ? password : undefined,
  });
});

// ── Link an existing system_users account to an HR Employee ──────────────

router.post('/employees/:employeeId/link', ...guard, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return dbNotConfigured(res);
  const { employeeId } = req.params;
  const { userId } = req.body || {};
  if (!userId) return res.status(400).json({ error: 'userId is required' });

  const tenantId = resolveScopedTenantId(req);
  if (tenantId) {
    const { data: membership } = await supabaseAdmin
      .from('tenant_user_assignments')
      .select('user_id')
      .eq('tenant_id', tenantId)
      .eq('user_id', userId)
      .maybeSingle();
    if (!membership) return res.status(404).json({ error: 'System user not found in this tenant' });
  }

  const { data, error } = await supabaseAdmin
    .from('system_users')
    .update({ linked_employee_id: employeeId })
    .eq('id', userId)
    .select()
    .single();
  if (error) return res.status(500).json({ error: error.message });

  await writeAuditEvent({
    req,
    user: req.user!,
    action: 'employee.linked_system_user',
    entityType: 'Employee',
    entityId: employeeId,
    module: 'admin',
    details: { userId },
  });
  return res.json({ success: true, user: mapSystemUserFromDb(data) });
});

// ── Guest Portal User Access & Capability Permissions ────────────────────

router.patch('/guests/:guestId/access', ...guard, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return dbNotConfigured(res);
  const { guestId } = req.params;
  const { enabled, blockedReason, permissions } = req.body || {};

  const { data: guest, error: fetchErr } = await supabaseAdmin
    .from('guests')
    .select('id, name, preferences')
    .eq('id', guestId)
    .maybeSingle();
  if (fetchErr) return res.status(500).json({ error: fetchErr.message });
  if (!guest) return res.status(404).json({ error: 'Guest not found' });

  const nextPreferences = buildGuestPortalAccessUpdate(
    guest.preferences,
    { enabled, blockedReason, permissions },
    req.user?.name || req.user?.email || req.user?.id || 'admin'
  );

  const { error: updErr } = await supabaseAdmin
    .from('guests')
    .update({ preferences: nextPreferences })
    .eq('id', guestId);
  if (updErr) return res.status(500).json({ error: updErr.message });

  // Suspending portal access immediately revokes all active guest sessions
  if (enabled === false) {
    await supabaseAdmin
      .from('guest_sessions')
      .update({ revoked_at: new Date().toISOString() })
      .eq('guest_id', guestId)
      .is('revoked_at', null);
  }

  const portalAccess = resolveGuestPortalAccess(nextPreferences);
  await writeAuditEvent({
    req,
    user: req.user!,
    action: 'guest.portal_access_updated',
    entityType: 'Guest',
    entityId: guestId,
    module: 'security',
    details: { guestName: guest.name, enabled: portalAccess.enabled, permissions: portalAccess.permissions },
  });

  return res.json({ success: true, guestId, portalAccess });
});

router.post('/guests/:guestId/revoke-sessions', ...guard, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return dbNotConfigured(res);
  const { guestId } = req.params;
  const { error } = await supabaseAdmin
    .from('guest_sessions')
    .update({ revoked_at: new Date().toISOString() })
    .eq('guest_id', guestId)
    .is('revoked_at', null);
  if (error) return res.status(500).json({ error: error.message });

  await writeAuditEvent({
    req,
    user: req.user!,
    action: 'guest.sessions_revoked',
    entityType: 'Guest',
    entityId: guestId,
    module: 'security',
  });
  return res.json({ success: true });
});

router.post('/guests/:guestId/reset-password', ...guard, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return dbNotConfigured(res);
  const { guestId } = req.params;

  const { error } = await supabaseAdmin
    .from('guests')
    .update({ password_hash: null, force_password_change: true, password_updated_at: null })
    .eq('id', guestId);
  if (error) return res.status(500).json({ error: error.message });

  await supabaseAdmin
    .from('guest_sessions')
    .update({ revoked_at: new Date().toISOString() })
    .eq('guest_id', guestId)
    .is('revoked_at', null);

  await writeAuditEvent({
    req,
    user: req.user!,
    action: 'guest.portal_password_reset',
    entityType: 'Guest',
    entityId: guestId,
    module: 'security',
  });
  return res.json({ success: true });
});

// ── External / Contractor / Non-System Access Grants (sec_access_grants) ──

router.post('/access-grants', ...guard, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return dbNotConfigured(res);
  const { propertyId, userRef, userName, accessType, role, zones, schedule, status, validFrom, validUntil } = req.body || {};
  if (!userName?.trim()) return res.status(400).json({ error: 'userName is required' });

  const id = `AGR-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const cleanZones = Array.isArray(zones) ? zones : [];
  const { data, error } = await supabaseAdmin
    .from('sec_access_grants')
    .insert({
      id,
      property_id: propertyId || null,
      user_ref: userRef || null,
      user_name: userName.trim(),
      access_type: accessType || 'Contractor Access',
      role: role || null,
      zones: cleanZones,
      door_count: cleanZones.length,
      schedule: schedule || 'business',
      status: status || 'Active',
      valid_from: validFrom || null,
      valid_until: validUntil || null,
    })
    .select()
    .single();
  if (error) return res.status(500).json({ error: error.message });

  await writeAuditEvent({
    req,
    user: req.user!,
    action: 'non_system.access_grant_created',
    entityType: 'AccessGrant',
    entityId: id,
    module: 'security',
    details: { userName, accessType, zones: cleanZones },
  });
  return res.status(201).json(data);
});

router.patch('/access-grants/:grantId', ...guard, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return dbNotConfigured(res);
  const { grantId } = req.params;
  const { status, zones, schedule, validFrom, validUntil, role, accessType } = req.body || {};
  const patch: Record<string, any> = {};
  if (typeof status === 'string') patch.status = status;
  if (Array.isArray(zones)) {
    patch.zones = zones;
    patch.door_count = zones.length;
  }
  if (typeof schedule === 'string') patch.schedule = schedule;
  if (validFrom !== undefined) patch.valid_from = validFrom || null;
  if (validUntil !== undefined) patch.valid_until = validUntil || null;
  if (role !== undefined) patch.role = role || null;
  if (typeof accessType === 'string') patch.access_type = accessType;

  const { data, error } = await supabaseAdmin
    .from('sec_access_grants')
    .update(patch)
    .eq('id', grantId)
    .select()
    .single();
  if (error) return res.status(500).json({ error: error.message });

  await writeAuditEvent({
    req,
    user: req.user!,
    action: 'non_system.access_grant_updated',
    entityType: 'AccessGrant',
    entityId: grantId,
    module: 'security',
    details: patch,
  });
  return res.json(data);
});

export default router;
