/**
 * Admin Routes
 * Super-admin only routes for platform management
 */

import { Router } from 'express';
import { authenticate, requirePermission } from '../middleware/auth';
import { extractRolePermissionCodes, userCan } from '../authHelpers';
import { hasSupabaseAdminConfig, supabaseAdmin } from '../supabaseAdmin';
import { writeAuditEvent, processApiIntegrationsOnRead, processApiIntegrationsOnWrite, invalidateTenantSessionSettingsCache } from '../services/sessionService';
import { getGlobalSettings, invalidateGlobalSettingsCache } from '../services/settingsService';
import { isValidTenantCode, invalidateTenantCache } from '../middleware/tenant';
import { isAdminSubdomain, BASE_DOMAIN } from '../middleware/subdomain';
import { normalizeCustomDomain, isValidCustomDomain } from '../../lib/subdomainParser';
import { syncDokployCustomDomain, type DokploySyncResult } from '../services/dokployService';
import { mergeTenantErpSettings } from './settings.routes';
import { invalidateTenantScopeCache, runWithTenantStore, getTenantStore } from '../services/tenantScope';
import { invalidateAdminConfigCache } from '../services/adminConfigService';
import {
  camelToSnakeRecord,
  snakeToCamelRecord,
  filterKnownColumns,
  mapSystemUserFromDb,
  enrichUserWithDerivedPermissions,
  fetchPasswordPolicy,
  ensurePendingAdminChangesTable,
  resolveTenantPortalFlags,
} from '../services/sharedServices';
import { userApiSchema, roleApiSchema } from '../../schemas/userSchema';
import { mergeLandingConfig } from '../../config/landingConfig';
import { processBackupJob, startBackupWorker } from '../services/backupService';
import { validatePassword } from '../../lib/passwordPolicy';
import { dispatchEmail, dispatchSMS } from '../services/salesMessageDispatch';
import {
  getEffectiveEmailConfig,
  maskEmailConfig,
  saveEmailConfig,
  getTenantEmailConfigForAdmin,
  saveTenantEmailConfig,
} from '../services/emailConfigService';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import cron from 'node-cron';

const router = Router();

startBackupWorker();

// Middleware to ensure only super-admins can access
const requireSuperAdmin = async (req: any, res: any, next: any) => {
  if (!req.user?.isSuperAdmin) {
    return res.status(403).json({ error: 'Super admin access required' });
  }
  next();
};

// Platform super-admins OR tenant admins holding settings:manage. Used for
// endpoints that serve both the SuperAdminPortal and the tenant ERP admin
// portal (e.g. /tenant-overview).
// Platform super-admins OR tenant admins holding users:manage / settings:manage.
const requireSuperAdminOrUsersManage = async (req: any, res: any, next: any) => {
  if (req.user?.isSuperAdmin) return next();
  try {
    const allowed = (await userCan(req.user, 'users:manage')) || (await userCan(req.user, 'settings:manage'));
    if (allowed) return next();
    return res.status(403).json({ error: 'Insufficient privileges', required: 'users:manage' });
  } catch (error) {
    console.error('Authorization middleware error:', error);
    return res.status(500).json({ error: 'Authorization error' });
  }
};

const requireSuperAdminOrSettingsManage = (req: any, res: any, next: any) => {
  if (req.user?.isSuperAdmin) return next();
  return requirePermission('settings:manage')(req, res, next);
};

// Get all tenants (super-admin only)
router.get('/tenants', authenticate, requireSuperAdmin, async (_req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }

  try {
    const { data: tenants, error } = await supabaseAdmin
      .from('tenants')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    res.json({ tenants: tenants || [] });
  } catch (error) {
    console.error('Error fetching tenants:', error);
    res.status(500).json({ error: 'Failed to fetch tenants' });
  }
});

// Create new tenant (super-admin only)
router.post('/tenants', authenticate, requireSuperAdmin, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }

  const { name, code, legalName, email, phone } = req.body || {};

  if (!name || !code) {
    return res.status(400).json({ error: 'Name and code are required' });
  }

  const normalizedCode = String(code).toLowerCase();
  if (!isValidTenantCode(normalizedCode)) {
    return res.status(400).json({
      error: 'Invalid tenant code — use lowercase letters, numbers and hyphens only (it becomes the <code>.seledabet.com subdomain); reserved names like admin/www are not allowed',
    });
  }

  try {
    const { data: tenant, error } = await supabaseAdmin
      .from('tenants')
      .insert({
        name,
        code: normalizedCode,
        legal_name: legalName || null,
        email: email || null,
        phone: phone || null,
        status: 'Active',
        settings: {},
      })
      .select()
      .single();

    if (error) {
      if (error.code === '23505') { // Unique violation
        return res.status(409).json({ error: 'Tenant code already exists' });
      }
      return res.status(500).json({ error: error.message });
    }

    await writeAuditEvent({
      req,
      user: req.user,
      action: 'tenant.create',
      entityType: 'tenant',
      entityId: tenant.id,
      module: 'admin',
      details: { name, code },
    });

    invalidateTenantCache(normalizedCode);
    res.status(201).json({ tenant });
  } catch (error) {
    console.error('Error creating tenant:', error);
    res.status(500).json({ error: 'Failed to create tenant' });
  }
});

// Update tenant (super-admin only)
router.patch('/tenants/:tenantId', authenticate, requireSuperAdmin, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }

  const { tenantId } = req.params;
  const { name, code, legalName, email, phone, status, settings } = req.body || {};

  if (code !== undefined) {
    const normalizedCode = String(code).toLowerCase();
    if (!isValidTenantCode(normalizedCode)) {
      return res.status(400).json({
        error: 'Invalid tenant code — use lowercase letters, numbers and hyphens only; reserved names like admin/www are not allowed',
      });
    }
  }

  try {
    const updates: any = { updated_at: new Date().toISOString() };
    if (name !== undefined) updates.name = name;
    if (code !== undefined) updates.code = String(code).toLowerCase();
    if (legalName !== undefined) updates.legal_name = legalName;
    if (email !== undefined) updates.email = email;
    if (phone !== undefined) updates.phone = phone;
    if (status !== undefined) updates.status = status;
    if (settings !== undefined) updates.settings = settings;

    const { data: tenant, error } = await supabaseAdmin
      .from('tenants')
      .update(updates)
      .eq('id', tenantId)
      .select()
      .single();

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    await writeAuditEvent({
      req,
      user: req.user,
      action: 'tenant.update',
      entityType: 'tenant',
      entityId: tenantId,
      module: 'admin',
      details: { updates },
    });

    invalidateTenantCache();
    invalidateTenantScopeCache();
    res.json({ tenant });
  } catch (error) {
    console.error('Error updating tenant:', error);
    res.status(500).json({ error: 'Failed to update tenant' });
  }
});

/** Delete backup JSON objects stored in Supabase Storage for a tenant's backup_jobs. */
async function cleanupTenantBackupStorage(tenantId: string): Promise<void> {
  if (!supabaseAdmin) return;
  try {
    const { data: jobs } = await supabaseAdmin
      .from('backup_jobs')
      .select('id, storage_path')
      .eq('tenant_id', tenantId);
    if (!jobs?.length) return;

    const bucket = supabaseAdmin.storage.from('backups');
    for (const job of jobs as any[]) {
      const prefix = String(job.storage_path || `${job.id}/`).replace(/\/+$/, '');
      const paths: string[] = [];
      for (const dir of [prefix, `${prefix}/tables`]) {
        const { data: files } = await bucket.list(dir, { limit: 1000 });
        for (const f of files || []) {
          if (f.id) paths.push(`${dir}/${f.name}`);
        }
      }
      if (paths.length) {
        await bucket.remove(paths).catch(() => {});
      }
    }
  } catch (err) {
    console.warn('[tenant delete] backup storage cleanup failed (non-fatal):', err);
  }
}

/** Fallback cleanup when migration 714's delete_tenant_completely RPC is not yet installed. */
async function deleteTenantFallback(tenantId: string): Promise<string[]> {
  if (!supabaseAdmin) return [];
  const [{ data: assignments }, { data: directUsers }] = await Promise.all([
    supabaseAdmin.from('tenant_user_assignments').select('user_id').eq('tenant_id', tenantId),
    supabaseAdmin.from('system_users').select('id').eq('tenant_id', tenantId),
  ]);
  const candidateIds = Array.from(new Set([
    ...(assignments || []).map((r: any) => String(r.user_id)),
    ...(directUsers || []).map((r: any) => String(r.id)),
  ]));

  const exclusiveIds: string[] = [];
  const authIdsToDelete: string[] = [];

  if (candidateIds.length > 0) {
    const [{ data: otherAssignments }, { data: users }] = await Promise.all([
      supabaseAdmin
        .from('tenant_user_assignments')
        .select('user_id, tenant_id, is_super_admin')
        .in('user_id', candidateIds),
      supabaseAdmin
        .from('system_users')
        .select('id, role, auth_user_id')
        .in('id', candidateIds),
    ]);

    const sharedOrSuper = new Set<string>();
    for (const a of otherAssignments || []) {
      if (a.tenant_id !== tenantId || a.is_super_admin) {
        sharedOrSuper.add(String(a.user_id));
      }
    }
    for (const u of users || []) {
      const uid = String(u.id);
      if (['super_admin', 'superadmin'].includes(String(u.role || '').toLowerCase())) {
        sharedOrSuper.add(uid);
      }
      if (!sharedOrSuper.has(uid)) {
        exclusiveIds.push(uid);
        if (u.auth_user_id) authIdsToDelete.push(String(u.auth_user_id));
      }
    }
  }

  const { error: purgeError } = await supabaseAdmin.rpc('purge_tenant_data', { p_tenant_id: tenantId });
  if (purgeError) throw new Error(`Failed to purge tenant data: ${purgeError.message}`);

  await supabaseAdmin.from('user_sessions').delete().or(`active_tenant_id.eq.${tenantId},tenant_id.eq.${tenantId}`);
  await supabaseAdmin.from('tenant_user_assignments').delete().eq('tenant_id', tenantId);

  if (exclusiveIds.length > 0) {
    for (const tbl of ['user_sessions', 'mfa_secrets', 'user_roles', 'user_role_assignments', 'organization_users', 'property_users', 'password_reset_requests', 'audit_events']) {
      await supabaseAdmin.from(tbl).delete().in('user_id', exclusiveIds);
    }
    await supabaseAdmin.from('system_users').delete().in('id', exclusiveIds);
  }

  const { error } = await supabaseAdmin.from('tenants').delete().eq('id', tenantId);
  if (error) throw new Error(error.message);
  return authIdsToDelete;
}

// Delete tenant (super-admin only)
router.delete('/tenants/:tenantId', authenticate, requireSuperAdmin, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }

  const { tenantId } = req.params;

  try {
    // Get tenant info for audit
    const { data: tenant } = await supabaseAdmin
      .from('tenants')
      .select('id, name, code, settings')
      .eq('id', tenantId)
      .single();

    if (!tenant) {
      return res.status(404).json({ error: 'Tenant not found' });
    }

    // 1. Remove any tenant backup objects in Supabase Storage before rows are purged
    await cleanupTenantBackupStorage(tenantId);

    // 2. Purge all tenant data, exclusive users, sessions, and the tenant row
    let authUserIdsToDelete: string[] = [];
    const { data: rpcRes, error: rpcErr } = await supabaseAdmin.rpc('delete_tenant_completely', {
      p_tenant_id: tenantId,
    });

    if (rpcErr) {
      const missingRpc = rpcErr.code === 'PGRST202' || /delete_tenant_completely/i.test(rpcErr.message || '');
      if (!missingRpc) {
        console.error('delete_tenant_completely failed:', rpcErr);
        return res.status(500).json({ error: `Failed to delete tenant: ${rpcErr.message}` });
      }
      authUserIdsToDelete = await deleteTenantFallback(tenantId);
    } else {
      const row = Array.isArray(rpcRes) ? rpcRes[0] : rpcRes;
      authUserIdsToDelete = Array.isArray(row?.deleted_auth_user_ids) ? row.deleted_auth_user_ids : [];
    }

    // 3. Remove exclusive Supabase Auth accounts if linked
    for (const authId of authUserIdsToDelete) {
      await supabaseAdmin.auth.admin.deleteUser(authId).catch((e) => {
        console.warn(`[tenant delete] auth.admin.deleteUser(${authId}) failed:`, e?.message);
      });
    }

    // 4. Write platform-level audit event outside any deleted tenant ALS scope
    await runWithTenantStore(() =>
      writeAuditEvent({
        req,
        user: req.user,
        action: 'tenant.delete',
        entityType: 'tenant',
        entityId: tenantId,
        module: 'admin',
        details: { tenantName: tenant.name, tenantCode: tenant.code },
      })
    );

    // 5. Drop the tenant's custom domain route/certificate from Dokploy
    const tenantCustomDomain = normalizeCustomDomain((tenant as any).settings?.portal?.customDomain);
    if (tenantCustomDomain) await syncDokployCustomDomain(tenantCustomDomain, null);

    invalidateTenantCache();
    invalidateTenantScopeCache(tenantId);
    invalidateAdminConfigCache();
    res.json({ success: true });
  } catch (error: any) {
    console.error('Error deleting tenant:', error);
    res.status(500).json({ error: error?.message || 'Failed to delete tenant' });
  }
});

// Get users for a specific tenant (super-admin only)
router.get('/tenants/:tenantId/users', authenticate, requireSuperAdmin, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }

  const { tenantId } = req.params;

  try {
    const { data: assignments, error } = await supabaseAdmin
      .from('tenant_user_assignments')
      .select('user_id, is_default, is_super_admin, system_users (id, name, email, role, status)')
      .eq('tenant_id', tenantId);

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    const users = (assignments || []).map((a: any) => ({
      ...a.system_users,
      isDefault: a.is_default,
      isSuperAdmin: a.is_super_admin,
    }));

    res.json({ users });
  } catch (error) {
    console.error('Error fetching tenant users:', error);
    res.status(500).json({ error: 'Failed to fetch users' });
  }
});

// Get ALL users from system_users, including those without tenant assignments (super-admin only)
router.get('/users/all', authenticate, requireSuperAdmin, async (_req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }

  try {
    // Get all users
    const { data: allUsers, error: usersError } = await supabaseAdmin
      .from('system_users')
      .select('id, name, email, username, role, status, created_at')
      .order('created_at', { ascending: false });

    if (usersError) {
      return res.status(500).json({ error: usersError.message });
    }

    // Get all tenant assignments
    const { data: assignments, error: assignError } = await supabaseAdmin
      .from('tenant_user_assignments')
      .select('user_id, tenant_id, is_default, is_super_admin, tenants (id, name, code)');

    if (assignError) {
      return res.status(500).json({ error: assignError.message });
    }

    // Map assignments by user_id
    const assignmentsByUser = new Map<string, any[]>();
    (assignments || []).forEach((a: any) => {
      if (!assignmentsByUser.has(a.user_id)) {
        assignmentsByUser.set(a.user_id, []);
      }
      assignmentsByUser.get(a.user_id)!.push({
        tenantId: a.tenant_id,
        tenantName: a.tenants?.name,
        tenantCode: a.tenants?.code,
        isDefault: a.is_default,
        isSuperAdmin: a.is_super_admin,
      });
    });

    // Combine users with their tenant assignments
    const usersWithTenants = (allUsers || []).map((user: any) => ({
      ...user,
      tenants: assignmentsByUser.get(user.id) || [],
      hasTenant: (assignmentsByUser.get(user.id) || []).length > 0,
    }));

    res.json({ users: usersWithTenants });
  } catch (error) {
    console.error('Error fetching all users:', error);
    res.status(500).json({ error: 'Failed to fetch users' });
  }
});

// Create a new user account and assign it to a tenant (super-admin only).
// Used by the Super Admin portal to give each tenant its own admin/staff
// login. The user must change the password on first login.
router.post('/tenants/:tenantId/users/create', authenticate, requireSuperAdmin, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }

  const { tenantId } = req.params;
  const { name, email, username, password, role = 'admin', isDefault = true, isSuperAdmin = false, mobileNumber, department } = req.body || {};

  if (!name || !email) {
    return res.status(400).json({ error: 'name and email are required' });
  }
  const normalizedEmail = String(email).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    return res.status(400).json({ error: 'A valid email is required' });
  }

  try {
    // Tenant must exist and be active
    const { data: tenant, error: tenantError } = await supabaseAdmin
      .from('tenants')
      .select('id, code, status')
      .eq('id', tenantId)
      .maybeSingle();
    if (tenantError) return res.status(500).json({ error: tenantError.message });
    if (!tenant) return res.status(404).json({ error: 'Tenant not found' });
    if (tenant.status !== 'Active') return res.status(400).json({ error: 'Tenant is not active' });

    // Email/username must be unique across system_users
    const { data: existing } = await supabaseAdmin
      .from('system_users')
      .select('id')
      .or(`email.eq.${normalizedEmail},username.eq.${String(username || '').trim() || '∅'}`)
      .limit(1);
    if (existing && existing.length > 0) {
      return res.status(409).json({ error: 'A user with this email or username already exists' });
    }

    // Generate a temporary password when none is supplied — returned once.
    const tempPassword = password || `Tmp-${crypto.randomBytes(6).toString('base64url')}!`;
    const passwordHash = await bcrypt.hash(tempPassword, 10);
    const userId = crypto.randomUUID();

    const { data: newUser, error: userError } = await supabaseAdmin
      .from('system_users')
      .insert({
        id: userId,
        name: String(name).trim(),
        email: normalizedEmail,
        username: username ? String(username).trim() : null,
        password_hash: passwordHash,
        role: String(role),
        status: 'Active',
        avatar_initials: String(name).trim().slice(0, 2).toUpperCase(),
        mobile_number: mobileNumber || null,
        department: department || null,
        force_password_change: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select('id, name, email, role, status')
      .single();

    if (userError) {
      return res.status(500).json({ error: userError.message });
    }

    // If this is the tenant's first/default user, make it the default tenant
    // for the account and clear other defaults.
    if (isDefault) {
      await supabaseAdmin
        .from('tenant_user_assignments')
        .update({ is_default: false })
        .eq('user_id', userId);
    }

    const { error: assignError } = await supabaseAdmin
      .from('tenant_user_assignments')
      .insert({
        user_id: userId,
        tenant_id: tenantId,
        is_default: isDefault,
        is_super_admin: isSuperAdmin === true,
        created_at: new Date().toISOString(),
      });

    if (assignError) {
      // Roll back the user so we don't leave an orphaned account.
      await supabaseAdmin.from('system_users').delete().eq('id', userId);
      return res.status(500).json({ error: assignError.message });
    }

    await writeAuditEvent({
      req,
      user: req.user,
      action: 'tenant.user_create',
      entityType: 'system_user',
      entityId: userId,
      module: 'admin',
      details: { tenantId, tenantCode: tenant.code, email: normalizedEmail, role, isSuperAdmin: isSuperAdmin === true },
    });

    res.status(201).json({
      user: newUser,
      tenantId,
      temporaryPassword: password ? undefined : tempPassword,
      mustChangePassword: true,
    });
  } catch (error) {
    console.error('Error creating tenant user:', error);
    res.status(500).json({ error: 'Failed to create user' });
  }
});

// Assign user to tenant (super-admin only)
router.post('/tenants/:tenantId/users', authenticate, requireSuperAdmin, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }

  const { tenantId } = req.params;
  const { userId, isDefault = false, isSuperAdmin = false } = req.body || {};

  if (!userId) {
    return res.status(400).json({ error: 'userId is required' });
  }

  try {
    const [{ data: tenant, error: tenantError }, { data: userRow, error: userError }] = await Promise.all([
      supabaseAdmin.from('tenants').select('id, status').eq('id', tenantId).maybeSingle(),
      supabaseAdmin.from('system_users').select('id').eq('id', userId).maybeSingle(),
    ]);

    if (tenantError) return res.status(500).json({ error: tenantError.message });
    if (!tenant) return res.status(404).json({ error: 'Tenant not found' });
    if (tenant.status !== 'Active') return res.status(400).json({ error: 'Tenant is not active' });
    if (userError) return res.status(500).json({ error: userError.message });
    if (!userRow) return res.status(404).json({ error: 'User not found' });

    // If setting as default, unset other defaults for this user
    if (isDefault) {
      await supabaseAdmin
        .from('tenant_user_assignments')
        .update({ is_default: false })
        .eq('user_id', userId);
    }

    const { data: assignment, error } = await supabaseAdmin
      .from('tenant_user_assignments')
      .upsert({
        user_id: userId,
        tenant_id: tenantId,
        is_default: isDefault,
        is_super_admin: isSuperAdmin,
      }, {
        onConflict: 'user_id,tenant_id',
      })
      .select()
      .single();

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    await writeAuditEvent({
      req,
      user: req.user,
      action: 'tenant.user_assign',
      entityType: 'tenant_user_assignment',
      entityId: assignment?.id || `${tenantId}:${userId}`,
      module: 'admin',
      details: { tenantId, userId, isDefault, isSuperAdmin },
    });

    res.status(201).json({ assignment });
  } catch (error) {
    console.error('Error assigning user to tenant:', error);
    res.status(500).json({ error: 'Failed to assign user' });
  }
});

// NOTE: `PATCH /api/admin/users/:id` is implemented in the tenant-scoped &
// permission-gated ERP Admin Routes section below (`requirePermission('users:manage')`),
// which allows both platform super-admins (globally on admin.*) and tenant admins
// (scoped to their tenant's members). Defining a `PATCH /users/:userId` route here
// previously shadowed `/users/:id` and caused 403 Forbidden for tenant admins.

// Remove user from tenant (super-admin only)
router.delete('/tenants/:tenantId/users/:userId', authenticate, requireSuperAdmin, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }

  const { tenantId, userId } = req.params;

  try {
    const { error } = await supabaseAdmin
      .from('tenant_user_assignments')
      .delete()
      .eq('tenant_id', tenantId)
      .eq('user_id', userId);

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    await writeAuditEvent({
      req,
      user: req.user,
      action: 'tenant.user_remove',
      entityType: 'tenant_user_assignment',
      entityId: `${tenantId}:${userId}`,
      module: 'admin',
      details: { tenantId, userId },
    });

    res.json({ success: true });
  } catch (error) {
    console.error('Error removing user from tenant:', error);
    res.status(500).json({ error: 'Failed to remove user' });
  }
});

// Delete a user: SuperAdmin on admin.* deletes globally; tenant admin removes
// the user from their tenant and only deletes system_users if no other tenants remain.
router.delete('/users/:userId', authenticate, requireSuperAdminOrUsersManage, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }

  const { userId } = req.params;

  if (userId === req.user?.id) {
    return res.status(400).json({ error: 'Cannot delete your own account' });
  }

  const tenantId = resolveScopedTenantId(req);

  try {
    const { data: targetUser, error: lookupError } = await supabaseAdmin
      .from('system_users')
      .select('id, email, name')
      .eq('id', userId)
      .maybeSingle();

    if (lookupError) {
      return res.status(500).json({ error: lookupError.message });
    }
    if (!targetUser) {
      return res.status(404).json({ error: 'User not found' });
    }

    if (tenantId) {
      const { data: membership } = await supabaseAdmin
        .from('tenant_user_assignments')
        .select('user_id')
        .eq('tenant_id', tenantId)
        .eq('user_id', userId)
        .maybeSingle();
      if (!membership) {
        return res.status(404).json({ error: 'User not found in this tenant' });
      }

      await supabaseAdmin
        .from('tenant_user_assignments')
        .delete()
        .eq('tenant_id', tenantId)
        .eq('user_id', userId);

      await supabaseAdmin
        .from('user_sessions')
        .delete()
        .eq('user_id', userId)
        .eq('active_tenant_id', tenantId);

      const { count: remaining } = await supabaseAdmin
        .from('tenant_user_assignments')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', userId);

      if ((remaining || 0) === 0) {
        await supabaseAdmin.from('user_sessions').delete().eq('user_id', userId);
        await supabaseAdmin.from('system_users').delete().eq('id', userId);
      }

      await writeAuditEvent({
        req,
        user: req.user,
        action: 'tenant.user_remove',
        entityType: 'system_user',
        entityId: userId,
        module: 'admin',
        details: { tenantId, email: targetUser.email, name: targetUser.name },
      });

      return res.json({ success: true });
    }

    // Platform-wide delete (SuperAdmin on admin subdomain)
    await supabaseAdmin
      .from('tenant_user_assignments')
      .delete()
      .eq('user_id', userId);

    await supabaseAdmin
      .from('user_sessions')
      .delete()
      .eq('user_id', userId);

    const { error } = await supabaseAdmin
      .from('system_users')
      .delete()
      .eq('id', userId);

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    await writeAuditEvent({
      req,
      user: req.user,
      action: 'user.delete',
      entityType: 'system_user',
      entityId: userId,
      module: 'admin',
      details: { userId, email: targetUser.email, name: targetUser.name },
    });

    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting user:', error);
    res.status(500).json({ error: 'Failed to delete user' });
  }
});

const buildEffectiveGlobalToggles = (globalSettings: Record<string, any> | null | undefined) => {
  const effective: Record<string, boolean> = { ...(globalSettings?.module_toggles || {}) };
  if (globalSettings?.public_booking_enabled === false) effective.public_booking = false;
  if (globalSettings?.guest_portal_enabled === false) effective.guest = false;
  return effective;
};

const mapPlatformSettingsRow = (row: Record<string, any> | null | undefined) => ({
  maintenanceMode: Boolean(row?.maintenance_mode),
  maintenanceMessage: row?.maintenance_message || '',
  publicBookingEnabled: row?.public_booking_enabled ?? true,
  guestPortalEnabled: row?.guest_portal_enabled ?? true,
  sessionTimeout: Number(row?.session_timeout) || 0,
  maxConcurrentSessions: Number(row?.max_concurrent_sessions) || 3,
  passwordComplexity: (['low', 'medium', 'high'].includes(row?.password_complexity) ? row?.password_complexity : 'medium') as 'low' | 'medium' | 'high',
  forceMfa: Boolean(row?.force_mfa),
  strictPasswordRotation: Boolean(row?.strict_password_rotation),
  backupFrequency: (['daily', 'weekly', 'manual'].includes(row?.backup_frequency) ? row?.backup_frequency : 'daily') as 'daily' | 'weekly' | 'manual',
  systemLogLevel: (['info', 'detailed', 'debug'].includes(row?.system_log_level) ? row?.system_log_level : 'info') as 'info' | 'detailed' | 'debug',
  erpLogo: row?.erp_logo || row?.hotel_logo || '',
  erpName: row?.erp_name || 'SELEDA',
  erpFavicon: row?.erp_favicon || '',
  updatedAt: row?.updated_at || null,
});

// Get module toggles for a tenant (super-admin only)
router.get('/tenants/:tenantId/module-toggles', authenticate, requireSuperAdmin, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }

  const { tenantId } = req.params;

  try {
    const [{ data: tenant, error }, globalSettings] = await Promise.all([
      supabaseAdmin
        .from('tenants')
        .select('settings')
        .eq('id', tenantId)
        .single(),
      getGlobalSettings(),
    ]);

    if (error || !tenant) {
      return res.status(404).json({ error: 'Tenant not found' });
    }

    const moduleToggles = tenant.settings?.moduleToggles || {};
    const flags = resolveTenantPortalFlags(globalSettings, tenant.settings);
    res.json({
      moduleToggles,
      globalToggles: buildEffectiveGlobalToggles(globalSettings),
      portalSettings: flags.portalSettings,
      effectivePortalFlags: {
        publicPortalEnabled: flags.publicPortalEnabled,
        publicBookingEnabled: flags.publicBookingEnabled,
        guestPortalEnabled: flags.guestPortalEnabled,
      },
    });
  } catch (error) {
    console.error('Error fetching module toggles:', error);
    res.status(500).json({ error: 'Failed to fetch module toggles' });
  }
});

// Update module toggles for a tenant (super-admin only)
router.patch('/tenants/:tenantId/module-toggles', authenticate, requireSuperAdmin, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }

  const { tenantId } = req.params;
  const { moduleToggles, portalSettings, touchedKeys } = req.body || {};

  if (!moduleToggles || typeof moduleToggles !== 'object') {
    return res.status(400).json({ error: 'moduleToggles object is required' });
  }

  try {
    const [{ data: tenant, error: fetchError }, globalSettings] = await Promise.all([
      supabaseAdmin
        .from('tenants')
        .select('settings')
        .eq('id', tenantId)
        .single(),
      getGlobalSettings(),
    ]);

    if (fetchError || !tenant) {
      return res.status(404).json({ error: 'Tenant not found' });
    }

    const currentSettings = tenant.settings || {};
    const updatedPortal: Record<string, any> = { ...(currentSettings.portal || {}) };
    if (portalSettings && typeof portalSettings === 'object') {
      if (portalSettings.enabled !== undefined) {
        updatedPortal.enabled = Boolean(portalSettings.enabled);
      }
      if (portalSettings.customDomain !== undefined) {
        const domain = normalizeCustomDomain(portalSettings.customDomain);
        if (!domain) delete updatedPortal.customDomain;
        else {
          if (!isValidCustomDomain(domain, BASE_DOMAIN)) {
            return res.status(400).json({ error: `Invalid custom domain "${domain}". Use a full hostname like www.your-hotel.com (not a ${BASE_DOMAIN} address).` });
          }
          const { data: clash } = await supabaseAdmin
            .from('tenants')
            .select('id, name')
            .neq('id', tenantId)
            .eq('settings->portal->>customDomain', domain)
            .limit(1);
          if (clash?.length) {
            return res.status(409).json({ error: `Custom domain "${domain}" is already used by tenant "${clash[0].name}".` });
          }
          updatedPortal.customDomain = domain;
        }
      }
    }
    const previousCustomDomain = normalizeCustomDomain(currentSettings.portal?.customDomain);
    const nextCustomDomain = normalizeCustomDomain(updatedPortal.customDomain);

    // Keep portal booking/guest flags aligned with their moduleToggles keys
    if (typeof moduleToggles.public_booking === 'boolean') {
      updatedPortal.publicBookingEnabled = moduleToggles.public_booking;
    } else {
      delete updatedPortal.publicBookingEnabled;
    }
    if (typeof moduleToggles.guest === 'boolean') {
      updatedPortal.guestPortalEnabled = moduleToggles.guest;
    } else {
      delete updatedPortal.guestPortalEnabled;
    }

    const updatedAdminToggles: Record<string, boolean> = { ...(currentSettings.adminModuleToggles || {}) };
    if (Array.isArray(touchedKeys)) {
      for (const k of touchedKeys) {
        if (typeof k === 'string' && moduleToggles[k] !== false) {
          delete updatedAdminToggles[k];
        }
      }
    }
    for (const [k, v] of Object.entries(moduleToggles)) {
      if (v === true) delete updatedAdminToggles[k];
    }

    const updatedSettings = {
      ...currentSettings,
      moduleToggles,
      adminModuleToggles: updatedAdminToggles,
      portal: updatedPortal,
    };

    const { data: updatedTenant, error: updateError } = await supabaseAdmin
      .from('tenants')
      .update({
        settings: updatedSettings,
        updated_at: new Date().toISOString(),
      })
      .eq('id', tenantId)
      .select()
      .single();

    if (updateError) {
      if (updateError.code === '23505') {
        return res.status(409).json({ error: `Custom domain "${nextCustomDomain}" is already used by another tenant.` });
      }
      return res.status(500).json({ error: updateError.message });
    }

    const dokployDomainSync: DokploySyncResult = await syncDokployCustomDomain(previousCustomDomain, nextCustomDomain);

    await writeAuditEvent({
      req,
      user: req.user,
      action: 'tenant.module_toggles_update',
      entityType: 'tenant',
      entityId: tenantId,
      module: 'admin',
      details: { moduleToggles, portal: updatedPortal, dokployDomainSync },
    });

    invalidateTenantCache();
    invalidateTenantScopeCache(tenantId);

    const flags = resolveTenantPortalFlags(globalSettings, updatedSettings);
    res.json({
      tenant: updatedTenant,
      moduleToggles,
      portalSettings: flags.portalSettings,
      dokployDomainSync,
      effectivePortalFlags: {
        publicPortalEnabled: flags.publicPortalEnabled,
        publicBookingEnabled: flags.publicBookingEnabled,
        guestPortalEnabled: flags.guestPortalEnabled,
      },
    });
  } catch (error) {
    console.error('Error updating module toggles:', error);
    res.status(500).json({ error: 'Failed to update module toggles' });
  }
});

// Get platform statistics (super-admin only)
router.get('/stats', authenticate, requireSuperAdmin, async (_req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }

  try {
    // Get tenant count
    const { count: tenantCount } = await supabaseAdmin
      .from('tenants')
      .select('*', { count: 'exact', head: true });

    // Get active tenant count
    const { count: activeTenantCount } = await supabaseAdmin
      .from('tenants')
      .select('*', { count: 'exact', head: true })
      .eq('status', 'Active');

    // Get total user count
    const { count: userCount } = await supabaseAdmin
      .from('system_users')
      .select('*', { count: 'exact', head: true });

    // Get total property count
    const { count: propertyCount } = await supabaseAdmin
      .from('properties')
      .select('*', { count: 'exact', head: true });

    res.json({
      stats: {
        totalTenants: tenantCount || 0,
        activeTenants: activeTenantCount || 0,
        totalUsers: userCount || 0,
        totalProperties: propertyCount || 0,
      },
    });
  } catch (error) {
    console.error('Error fetching platform stats:', error);
    res.status(500).json({ error: 'Failed to fetch statistics' });
  }
});

// ── Tenant & Property hierarchy ─────────────────────────────────────────
// Powers Admin → Tenant & Property (PropertyManager / OrganizationHierarchyManager).
// Organizations are platform-level entities; properties are tenant-scoped via
// the ALS interceptor (insert stamps tenant_id, update/delete stay in-tenant).

const FOOTPRINT_METRICS: { portal: string; metric: string; table: string }[] = [
  { portal: 'Front Office', metric: 'Rooms', table: 'rooms' },
  { portal: 'Front Office', metric: 'Reservations', table: 'reservations' },
  { portal: 'Front Office', metric: 'Guests', table: 'guests' },
  { portal: 'Front Office', metric: 'Folios', table: 'folios' },
  { portal: 'Housekeeping', metric: 'Tasks', table: 'housekeeping_task_mgmt' },
  { portal: 'Housekeeping', metric: 'Guest Requests', table: 'guest_requests' },
  { portal: 'F&B', metric: 'Outlets', table: 'outlets' },
  { portal: 'F&B', metric: 'Menu Items', table: 'menu_items' },
  { portal: 'Spa & Wellness', metric: 'Appointments', table: 'spa_appointments' },
  { portal: 'Engineering', metric: 'Work Requests', table: 'work_requests' },
  { portal: 'Banquets & Events', metric: 'Events', table: 'banquet_events' },
  { portal: 'Finance', metric: 'Journal Entries', table: 'journal_entries' },
  { portal: 'HR', metric: 'Employees', table: 'employees' },
  { portal: 'Inventory', metric: 'Items', table: 'inventory_items' },
  { portal: 'Transport', metric: 'Requests', table: 'transport_requests' },
];

// Organizations support nullable tenant_id (migration 713): TENANT_NULL_OK_TABLES
// allows reading legacy NULL-tenant_id rows alongside tenant-owned rows.
// Any org whose tenant_id matches the active tenant is always visible (even
// before any properties are created under it); legacy NULL-tenant_id orgs are
// restricted to those that own at least one property in the current tenant.
const orgsVisibleInScope = async (orgs: any[]): Promise<any[]> => {
  const store = getTenantStore();
  if (!store?.scope || !orgs.length) return orgs;
  const tenantId = store.scope.tenantId;
  const hasLegacyNullOrg = orgs.some((o: any) => !o.tenant_id);
  let propOrgIds = new Set<string>();
  if (hasLegacyNullOrg) {
    const { data: props } = await supabaseAdmin!
      .from('properties')
      .select('organization_id')
      .not('organization_id', 'is', null);
    propOrgIds = new Set((props || []).map((p: any) => p.organization_id));
  }
  return orgs.filter((o: any) =>
    o.tenant_id ? o.tenant_id === tenantId : propOrgIds.has(o.id)
  );
};

// Live org → property tree plus per-property row counts across every portal.
// Serves both the platform SuperAdminPortal (super-admin, admin subdomain)
// and the tenant ERP admin portal (settings:manage).
router.get('/tenant-overview', authenticate, requireSuperAdminOrSettingsManage, async (_req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  try {
    const [orgsRes, propsRes] = await Promise.all([
      supabaseAdmin.from('organizations').select('*').order('org_name'),
      supabaseAdmin.from('properties').select('*').order('property_name'),
    ]);
    if (orgsRes.error) return res.status(500).json({ error: orgsRes.error.message });
    if (propsRes.error) return res.status(500).json({ error: propsRes.error.message });

    const properties = propsRes.data || [];

    // Footprint counts run outside the request ALS scope: some portal tables
    // are outlet-keyed in the interceptor, and we want raw per-property counts.
    // The properties list itself is already tenant-filtered, so this stays
    // correctly scoped.
    const footprints = await runWithTenantStore(async () => {
      const map: Record<string, any[]> = {};
      await Promise.all(properties.map(async (p: any) => {
        map[p.id] = await Promise.all(FOOTPRINT_METRICS.map(async (m) => {
          const { count, error } = await supabaseAdmin!
            .from(m.table)
            .select('id', { count: 'exact', head: true })
            .eq('property_id', p.id);
          return { portal: m.portal, metric: m.metric, table: m.table, count: error ? null : (count ?? 0) };
        }));
      }));
      return map;
    });

    res.json({ organizations: await orgsVisibleInScope(orgsRes.data || []), properties, footprints });
  } catch (error) {
    console.error('Error fetching tenant overview:', error);
    res.status(500).json({ error: 'Failed to fetch tenant overview' });
  }
});

// NOTE: org/property write routes live in the tenant section below
// (POST/PATCH /organizations, POST/PATCH /properties with settings:manage +
// audit events). Earlier super-admin duplicates were removed — Express
// first-match meant they shadowed the permission-based handlers.

router.delete('/organizations/:id', authenticate, requirePermission('settings:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { id } = req.params;

  // Count properties platform-wide (outside the ALS tenant scope): an org
  // shared with other tenants must not look empty to a tenant-scoped caller.
  const propCount = await runWithTenantStore(async () => {
    const { count } = await supabaseAdmin!
      .from('properties')
      .select('*', { count: 'exact', head: true })
      .eq('organization_id', id);
    return count || 0;
  });

  if (propCount > 0) {
    return res.status(400).json({ error: 'Cannot delete organization with existing properties. Migrate properties first.' });
  }

  const { error } = await supabaseAdmin.from('organizations').delete().eq('id', id);
  if (error) return res.status(500).json({ error: error.message });
  await writeAuditEvent({ req, user: req.user!, action: 'org.deleted', entityType: 'Organization', entityId: id, module: 'admin' });
  res.json({ success: true });
});

// ── Tenant Data Export / Import / Delete ─────────────────────────────────

const TENANT_DATA_TABLES = [
  'properties', 'room_types', 'rooms', 'seasons', 'rate_plans', 'packages',
  'yield_policies', 'rms_promotions', 'corporate_accounts', 'guests',
  'reservations', 'chart_of_accounts', 'folios', 'folio_lines', 'folio_payments',
  'cashier_shifts', 'group_profiles', 'group_bookings', 'group_blocks',
  'pre_registrations', 'guest_services', 'guest_requests',
  'guest_communications', 'guest_feedback', 'lost_found', 'mobile_check_ins',
  'digital_keys', 'guest_notifications', 'guest_faqs', 'guest_payment_methods',
  'loyalty_transactions', 'public_testimonials',
  'housekeeping_task_mgmt', 'hk_linen_stock', 'hk_amenity_stock',
  'housekeeping_maintenance_issues', 'housekeeping_communication_messages',
  'outlets', 'fb_kds_stations', 'menu_items', 'ingredients', 'recipes',
  'fb_room_service_menu_items', 'orders', 'fb_room_service_orders',
  'fb_table_reservations',
  'uinv_stores', 'uinv_items', 'uinv_stock_balances', 'uinv_stock_ledger',
  'inventory_items', 'inventory_suppliers', 'inventory_grns',
  'inventory_stock_movements', 'vendors',
  'eng_technicians', 'spare_parts', 'pm_schedules', 'work_requests', 'work_orders',
  'accounting_periods', 'bank_accounts', 'ap_vendors', 'ap_bills',
  'journal_entries', 'journal_lines', 'fixed_assets', 'admin_tax_rules',
  'employees', 'sales_leads', 'sales_proposals', 'sales_contracts',
  'banquet_venues', 'banquet_events',
  'spa_treatments', 'spa_therapists', 'spa_rooms', 'spa_appointments',
  'transport_config_items', 'transport_vehicles', 'transport_drivers',
  'transport_requests', 'airport_shuttle_requests', 'sec_incidents',
  'admin_departments', 'admin_feature_flags', 'admin_devices',
];

const NO_TENANT_COL_TABLES = new Set<string>();

async function fetchPublicTableColumns(tables: string[]): Promise<Record<string, string[]>> {
  const result: Record<string, string[]> = {};
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

  if (supabaseUrl && serviceRoleKey) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      const resp = await fetch(`${supabaseUrl}/rest/v1/`, {
        signal: ctrl.signal,
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
          Accept: 'application/openapi+json',
        },
      });
      clearTimeout(timer);
      if (resp.ok) {
        const spec: any = await resp.json();
        const defs = spec?.definitions || {};
        for (const table of tables) {
          const props = defs[table]?.properties;
          if (props && typeof props === 'object') {
            result[table] = Object.keys(props);
          }
        }
      }
    } catch (err) {
      console.warn('[admin/export] OpenAPI schema lookup failed, falling back to row sampling:', err);
    }
  }

  if (supabaseAdmin) {
    for (const table of tables) {
      if (result[table]?.length) continue;
      const { data, error } = await supabaseAdmin.from(table).select('*').limit(1);
      if (!error && Array.isArray(data) && data.length > 0) {
        result[table] = Object.keys(data[0]);
      } else if (!error) {
        result[table] = NO_TENANT_COL_TABLES.has(table) ? ['id'] : ['id', 'tenant_id'];
      }
    }
  }

  return result;
}

// Export all data for a tenant (table-by-table JSON dump, optionally with column schemas)
router.get('/tenants/:tenantId/export', authenticate, requireSuperAdmin, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const { tenantId } = req.params;
  const includeSchema = req.query.includeSchema === '1' || req.query.includeSchema === 'true';

  try {
    const exportData: Record<string, any[]> = {};
    for (const table of TENANT_DATA_TABLES) {
      if (NO_TENANT_COL_TABLES.has(table)) {
        exportData[table] = [];
        continue;
      }
      const { data, error } = await supabaseAdmin
        .from(table)
        .select('*')
        .eq('tenant_id', tenantId);
      if (!error && data) exportData[table] = data;
    }

    const payload: Record<string, any> = {
      tenantId,
      exportedAt: new Date().toISOString(),
      tables: exportData,
    };

    if (includeSchema) {
      payload.tableColumns = await fetchPublicTableColumns(TENANT_DATA_TABLES);
    }

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename=tenant-${tenantId}-${Date.now()}.json`);
    res.json(payload);
  } catch (error) {
    console.error('Export failed:', error);
    res.status(500).json({ error: 'Export failed' });
  }
});

// Delete all data for a tenant (dangerous - for cleanup before import)
router.delete('/tenants/:tenantId/data', authenticate, requireSuperAdmin, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const { tenantId } = req.params;

  try {
    const { data: tenant, error: lookupError } = await supabaseAdmin
      .from('tenants')
      .select('id, name, code')
      .eq('id', tenantId)
      .maybeSingle();

    if (lookupError) {
      return res.status(500).json({ error: lookupError.message });
    }
    if (!tenant) {
      return res.status(404).json({ error: 'Tenant not found' });
    }

    await cleanupTenantBackupStorage(tenantId);

    const { error: purgeError } = await supabaseAdmin.rpc('purge_tenant_data', {
      p_tenant_id: tenantId,
    });

    if (purgeError) {
      console.error('purge_tenant_data failed:', purgeError);
      return res.status(500).json({ error: `Failed to purge tenant data: ${purgeError.message}` });
    }

    await writeAuditEvent({
      req,
      user: req.user,
      action: 'tenant.data_purge',
      entityType: 'tenant',
      entityId: tenantId,
      module: 'admin',
      details: { tenantCode: tenant.code, tenantName: tenant.name },
    });

    invalidateTenantCache();
    invalidateTenantScopeCache(tenantId);
    invalidateAdminConfigCache();
    res.json({ success: true, message: 'All tenant data deleted successfully' });
  } catch (error) {
    console.error('Delete failed:', error);
    res.status(500).json({ error: 'Delete failed' });
  }
});

// Import tenant data from JSON export or Excel workbook payload
router.post('/tenants/:tenantId/import', authenticate, requireSuperAdmin, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const { tenantId } = req.params;
  const { data } = req.body || {};

  if (!data || typeof data !== 'object' || !data.tables) {
    return res.status(400).json({ error: 'Invalid import data format' });
  }

  try {
    const tables = data.tables as Record<string, any[]>;
    let imported = 0;
    const errors: string[] = [];

    // Ensure referenced organization exists if properties are being imported
    if (Array.isArray(tables.properties) && tables.properties.length > 0) {
      const orgIds = Array.from(new Set(tables.properties.map((p: any) => p.organization_id).filter(Boolean)));
      for (const orgId of orgIds) {
        const { data: existingOrg } = await supabaseAdmin
          .from('organizations')
          .select('id')
          .eq('id', orgId)
          .maybeSingle();
        if (!existingOrg) {
          const { data: tenantRow } = await supabaseAdmin
            .from('tenants')
            .select('name, code')
            .eq('id', tenantId)
            .maybeSingle();
          await supabaseAdmin.from('organizations').insert({
            id: orgId,
            org_name: tenantRow?.name || 'Imported Organization',
            org_code: (tenantRow?.code || 'ORG').toUpperCase().slice(0, 16),
            is_active: true,
          });
        }
      }
    }

    // Warn on unknown sheets (ignoring documentation sheets like Instructions)
    for (const table of Object.keys(tables)) {
      if (table === 'Instructions' || table === 'README') continue;
      if (!TENANT_DATA_TABLES.includes(table)) {
        errors.push(`Skipped unknown table: ${table}`);
      }
    }

    // Upsert in dependency order so parent tables always land before child tables
    for (const table of TENANT_DATA_TABLES) {
      const rows = tables[table];
      if (!Array.isArray(rows) || rows.length === 0) continue;

      const payload = NO_TENANT_COL_TABLES.has(table)
        ? rows
        : rows.map((r: any) => ({ ...r, tenant_id: tenantId }));

      const { error } = await supabaseAdmin
        .from(table)
        .upsert(payload);
      if (error) {
        errors.push(`${table}: ${error.message}`);
      } else {
        imported += rows.length;
      }
    }

    invalidateTenantScopeCache(tenantId);
    res.json({ success: true, imported, errors });
  } catch (error) {
    console.error('Import failed:', error);
    res.status(500).json({ error: 'Import failed' });
  }
});

// Get platform-wide global settings (super-admin only)
router.get('/platform-settings', authenticate, requireSuperAdmin, async (_req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }

  try {
    const { data, error } = await supabaseAdmin
      .from('global_settings')
      .select('*')
      .limit(1)
      .maybeSingle();

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    res.json({ settings: mapPlatformSettingsRow(data) });
  } catch (error) {
    console.error('Error fetching platform settings:', error);
    res.status(500).json({ error: 'Failed to fetch platform settings' });
  }
});

// Update platform-wide global settings (super-admin only)
router.patch('/platform-settings', authenticate, requireSuperAdmin, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }

  const body = req.body || {};
  const rawUpdates: Record<string, any> = {};

  if (body.maintenanceMode !== undefined) rawUpdates.maintenance_mode = Boolean(body.maintenanceMode);
  if (body.maintenanceMessage !== undefined) {
    rawUpdates.maintenance_message = typeof body.maintenanceMessage === 'string'
      ? body.maintenanceMessage.trim()
      : '';
  }
  if (body.publicBookingEnabled !== undefined) rawUpdates.public_booking_enabled = Boolean(body.publicBookingEnabled);
  if (body.guestPortalEnabled !== undefined) rawUpdates.guest_portal_enabled = Boolean(body.guestPortalEnabled);
  if (body.forceMfa !== undefined) rawUpdates.force_mfa = Boolean(body.forceMfa);
  if (body.strictPasswordRotation !== undefined) rawUpdates.strict_password_rotation = Boolean(body.strictPasswordRotation);

  if (body.sessionTimeout !== undefined) {
    const val = Number(body.sessionTimeout);
    if (!Number.isInteger(val) || val < 0 || val > 43200) {
      return res.status(400).json({ error: 'sessionTimeout must be an integer between 0 and 43200 minutes' });
    }
    rawUpdates.session_timeout = val;
  }

  if (body.maxConcurrentSessions !== undefined) {
    const val = Number(body.maxConcurrentSessions);
    if (!Number.isInteger(val) || val < 1 || val > 50) {
      return res.status(400).json({ error: 'maxConcurrentSessions must be an integer between 1 and 50' });
    }
    rawUpdates.max_concurrent_sessions = val;
  }

  if (body.passwordComplexity !== undefined) {
    if (!['low', 'medium', 'high'].includes(body.passwordComplexity)) {
      return res.status(400).json({ error: 'passwordComplexity must be low, medium, or high' });
    }
    rawUpdates.password_complexity = body.passwordComplexity;
  }

  if (body.backupFrequency !== undefined) {
    if (!['daily', 'weekly', 'manual'].includes(body.backupFrequency)) {
      return res.status(400).json({ error: 'backupFrequency must be daily, weekly, or manual' });
    }
    rawUpdates.backup_frequency = body.backupFrequency;
  }

  if (body.systemLogLevel !== undefined) {
    if (!['info', 'detailed', 'debug'].includes(body.systemLogLevel)) {
      return res.status(400).json({ error: 'systemLogLevel must be info, detailed, or debug' });
    }
    rawUpdates.system_log_level = body.systemLogLevel;
  }

  if (body.erpLogo !== undefined) {
    rawUpdates.erp_logo = typeof body.erpLogo === 'string' ? body.erpLogo.trim() : '';
  }

  if (body.erpName !== undefined) {
    rawUpdates.erp_name = typeof body.erpName === 'string' ? body.erpName.trim() : '';
  }

  if (body.erpFavicon !== undefined) {
    rawUpdates.erp_favicon = typeof body.erpFavicon === 'string' ? body.erpFavicon.trim() : '';
  }

  try {
    const filteredUpdates = await filterKnownColumns(rawUpdates);
    if (body.erpLogo !== undefined && filteredUpdates.erp_logo === undefined) {
      const fallback = await filterKnownColumns({ hotel_logo: rawUpdates.erp_logo });
      if (fallback.hotel_logo !== undefined) filteredUpdates.hotel_logo = fallback.hotel_logo;
    }
    if (Object.keys(filteredUpdates).length === 0) {
      return res.status(400).json({ error: 'No valid platform settings provided' });
    }

    const { data: existing, error: lookupError } = await supabaseAdmin
      .from('global_settings')
      .select('id')
      .limit(1)
      .maybeSingle();

    if (lookupError) {
      console.error('[platform-settings] Lookup error:', lookupError);
      return res.status(500).json({ error: lookupError.message });
    }

    const targetId = existing?.id || crypto.randomUUID();
    const nowIso = new Date().toISOString();
    const metaColumns = await filterKnownColumns({
      updated_at: nowIso,
      updated_by: req.user?.id || null,
      ...(existing ? {} : { created_at: nowIso, created_by: req.user?.id || null }),
    });
    const payload = { ...filteredUpdates, ...metaColumns };

    const query = existing
      ? supabaseAdmin.from('global_settings').update(payload).eq('id', targetId).select('*').single()
      : supabaseAdmin.from('global_settings').insert({ id: targetId, ...payload }).select('*').single();

    const { data: updated, error } = await query;
    if (error) {
      console.error('[platform-settings] Save error:', error);
      return res.status(500).json({ error: error.message });
    }

    invalidateGlobalSettingsCache();
    invalidateTenantSessionSettingsCache();

    await writeAuditEvent({
      req,
      user: req.user,
      action: 'platform.settings_update',
      entityType: 'global_settings',
      entityId: targetId,
      module: 'admin',
      details: { updatedFields: Object.keys(filteredUpdates) },
    });

    res.json({ settings: mapPlatformSettingsRow(updated) });
  } catch (error) {
    console.error('Error updating platform settings:', error);
    res.status(500).json({ error: 'Failed to update platform settings' });
  }
});

// ═══════════════════════════════════════════════════════════════
// ERP ADMIN ROUTES — Tenant-scoped, permission-gated
// (Restored from pre-multi-tenant refactor)
// ═══════════════════════════════════════════════════════════════

// ── Users ──────────────────────────────────────────────────────

async function syncUserPrimaryRole(userId: string, roleName: string | undefined | null) {
  if (!supabaseAdmin || !userId || !roleName) return;
  const trimmed = String(roleName).trim();
  if (!trimmed || trimmed === 'custom' || trimmed === 'member' || trimmed === 'guest') return;
  try {
    const { data: roleRow } = await supabaseAdmin
      .from('roles')
      .select('id')
      .ilike('name', trimmed)
      .maybeSingle();
    if (!roleRow?.id) return;
    const { data: existing } = await supabaseAdmin
      .from('user_roles')
      .select('role_id')
      .eq('user_id', userId)
      .eq('role_id', roleRow.id)
      .maybeSingle();
    if (!existing) {
      await supabaseAdmin.from('user_roles').insert({ user_id: userId, role_id: roleRow.id });
    }
  } catch (e) {
    console.warn('[admin] syncUserPrimaryRole warning (non-fatal):', e);
  }
}

router.get('/users', authenticate, requirePermission('users:manage'), async (req, res) => {
  if (hasSupabaseAdminConfig && supabaseAdmin) {
    const tenantId = resolveScopedTenantId(req);
    let query = supabaseAdmin.from('system_users').select('*').order('name');
    if (tenantId) {
      const { data: assignments, error: assignErr } = await supabaseAdmin
        .from('tenant_user_assignments')
        .select('user_id')
        .eq('tenant_id', tenantId);
      if (assignErr) return res.status(500).json({ error: assignErr.message });
      const userIds = (assignments || []).map((a: any) => a.user_id).filter(Boolean);
      if (userIds.length === 0) return res.json({ users: [] });
      query = query.in('id', userIds);
    }
    const { data, error } = await query;
    if (error) return res.status(500).json({ error: error.message });
    const mapped = (data || []).map(mapSystemUserFromDb);
    const enriched = await Promise.all(mapped.map(u => enrichUserWithDerivedPermissions(u)));
    return res.json({ users: enriched });
  }
  return res.status(503).json({ error: 'Database not configured' });
});

router.post('/users', authenticate, requirePermission('users:manage'), async (req, res) => {
  try {
    const validation = userApiSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({ error: 'Validation failed', details: validation.error.flatten() });
    }

    const body = validation.data;
    if (body.password) {
      const policy = await fetchPasswordPolicy();
      const passwordValidation = validatePassword(body.password, policy);
      if (!passwordValidation.valid) return res.status(400).json({ error: passwordValidation.errors.join('; ') });
    }
    if (!hasSupabaseAdminConfig || !supabaseAdmin) {
      return res.status(503).json({ error: 'Database not configured' });
    }

    const newId = body.id || `U-${Date.now()}`;
    // No hardcoded fallback — generate a one-time password and return it so the
    // admin can share it; force_password_change makes the user replace it.
    const generatedPassword = !body.password;
    const password = body.password || `Tmp-${crypto.randomBytes(4).toString('base64url')}`;
    const newHash = await bcrypt.hash(password, 10);

    // 1. Create auth user via Supabase Auth Admin API (proper password hashing for GoTrue)
    let authUserId: string | null = null;
    let createdAuthUserId: string | null = null;
    const normalizedEmail = String(body.email).toLowerCase();
    const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email: normalizedEmail,
      password,
      email_confirm: true,
      user_metadata: { name: body.full_name, role: body.role },
    });

    if (authError) {
      if (authError.message.includes('already') || authError.message.includes('registered')) {
        const { data: existingRow } = await supabaseAdmin
          .from('system_users')
          .select('auth_user_id')
          .eq('email', normalizedEmail)
          .maybeSingle();
        authUserId = existingRow?.auth_user_id || null;
      } else {
        return res.status(400).json({ error: `Auth user creation failed: ${authError.message}` });
      }
    } else {
      authUserId = authData.user.id;
      createdAuthUserId = authData.user.id;
    }

    const rollbackCreatedAuthUser = async () => {
      if (!createdAuthUserId || !supabaseAdmin) return;
      try {
        await supabaseAdmin.auth.admin.deleteUser(createdAuthUserId);
      } catch {
        // best-effort cleanup
      }
    };

    // 2. Create system_users record
    const customRoleId = body.custom_role_id || null;
    let roleDesc = body.role;
    if (customRoleId) {
      try {
        const { data: roleData } = await supabaseAdmin.from('custom_roles')
          .select('display_name, role_label, name').eq('id', customRoleId).maybeSingle();
        if (roleData) roleDesc = roleData.role_label || roleData.display_name || roleData.name;
      } catch (e) { console.error('Failed to fetch custom role:', e); }
    }
    const tenantId = resolveScopedTenantId(req);
    const userRow: Record<string, any> = {
      id: newId, name: body.full_name, email: normalizedEmail,
      role: body.role, role_description: roleDesc,
      avatar_initials: body.full_name?.slice(0, 2).toUpperCase() || 'U',
      status: body.is_active ? 'Active' : 'Inactive',
      linked_employee_id: body.linked_employee_id || null,
      property_id: body.property_id || null,
      username: body.username || null,
      mobile_number: body.mobile_number || null, department: body.department || null,
      custom_role_id: customRoleId, security_settings: {}, data_restrictions: body.data_restrictions || {},
      allowed_tabs: body.allowed_tabs || [], allowed_settings: body.allowed_settings || {},
      permission_matrix: body.permission_matrix || {}, password_hash: newHash,
      force_password_change: generatedPassword ? true : (body.force_password_change ?? true),
      auth_user_id: authUserId,
    };
    let { data, error } = await supabaseAdmin
      .from('system_users')
      .upsert(tenantId ? { ...userRow, tenant_id: tenantId } : userRow)
      .select()
      .single();
    if (error && tenantId && (error.code === '42703' || error.message?.includes('tenant_id'))) {
      ({ data, error } = await supabaseAdmin.from('system_users').upsert(userRow).select().single());
    }
    if (error) {
      await rollbackCreatedAuthUser();
      if (error.code === '23505') {
        return res.status(409).json({ error: 'A user with this email or username already exists.' });
      }
      if (error.code === '23503') {
        return res.status(400).json({ error: `Invalid reference on user creation: ${error.message}` });
      }
      return res.status(500).json({ error: error.message });
    }

    // Bind newly created user to the caller's tenant so they can sign in on this subdomain
    if (tenantId) {
      const { error: assignErr } = await supabaseAdmin.from('tenant_user_assignments').upsert({
        user_id: newId,
        tenant_id: tenantId,
        is_default: true,
        is_super_admin: false,
        created_at: new Date().toISOString(),
      }, { onConflict: 'user_id,tenant_id' });
      if (assignErr) {
        await supabaseAdmin.from('system_users').delete().eq('id', newId);
        await rollbackCreatedAuthUser();
        return res.status(500).json({ error: assignErr.message });
      }
    }

    await syncUserPrimaryRole(newId, body.role);
    await writeAuditEvent({ req, user: req.user!, action: 'user.created', entityType: 'User', entityId: newId, module: 'admin', details: { name: body.full_name, email: normalizedEmail, role: body.role, tenantId } });
    return res.json({ success: true, user: mapSystemUserFromDb(data), temporaryPassword: generatedPassword ? password : undefined });
  } catch (err: any) {
    console.error('[admin] POST /users failed:', err);
    return res.status(500).json({ error: err?.message || 'Failed to create user' });
  }
});

router.patch('/users/:id', authenticate, requirePermission('users:manage'), async (req, res) => {
  const targetId = req.params.id;
  const partialUserSchema = userApiSchema.partial();
  const validation = partialUserSchema.safeParse(req.body);
  if (!validation.success) {
    return res.status(400).json({ error: 'Validation failed', details: validation.error.flatten() });
  }

  const updates = validation.data;
  // `status` is not part of userApiSchema (Zod strips unknown keys), so read it
  // from the raw body. Frontend callers send lifecycle statuses like 'Active',
  // 'Suspended', 'Locked' — map them onto system_users.status directly.
  const USER_STATUSES = ['Active', 'Pending', 'Inactive', 'Suspended', 'Locked'];
  const rawStatus = typeof req.body?.status === 'string' ? req.body.status.trim() : undefined;
  let normalizedStatus: string | undefined;
  if (rawStatus !== undefined) {
    normalizedStatus = USER_STATUSES.find(s => s.toLowerCase() === rawStatus.toLowerCase());
    if (!normalizedStatus) {
      return res.status(400).json({ error: `Invalid status '${rawStatus}'. Must be one of: ${USER_STATUSES.join(', ')}` });
    }
  }
  if (req.user!.id === targetId && ((normalizedStatus && normalizedStatus !== 'Active') || updates.is_active === false)) {
    return res.status(400).json({ error: 'You cannot deactivate or lock your own account' });
  }
  if (req.user!.id === targetId) {
    const privilegedFields: (keyof typeof updates)[] = ['role', 'custom_role_id', 'allowed_tabs', 'allowed_settings', 'permission_matrix', 'module_access', 'data_restrictions'];
    const attemptedPrivilegeChange = privilegedFields.some(f => updates[f] !== undefined);
    if (attemptedPrivilegeChange) {
      await writeAuditEvent({
        req, user: req.user!, action: 'privilege.escalation_blocked',
        entityType: 'User', entityId: targetId, module: 'security', outcome: 'denied',
        details: { attemptedFields: privilegedFields.filter(f => updates[f] !== undefined) }
      });
      for (const f of privilegedFields) delete updates[f];
    }
  }
  if (updates.password) {
    const policy = await fetchPasswordPolicy();
    const pv = validatePassword(updates.password, policy);
    if (!pv.valid) return res.status(400).json({ error: pv.errors.join('; ') });
  }
  if (hasSupabaseAdminConfig && supabaseAdmin) {
    const tenantId = resolveScopedTenantId(req);
    if (tenantId) {
      const { data: membership } = await supabaseAdmin
        .from('tenant_user_assignments')
        .select('user_id')
        .eq('tenant_id', tenantId)
        .eq('user_id', targetId)
        .maybeSingle();
      if (!membership) {
        return res.status(404).json({ error: 'User not found in this tenant' });
      }
    }
    if (!req.user?.isSuperAdmin && updates.role && String(updates.role).toLowerCase() === 'super_admin') {
      return res.status(403).json({ error: 'Cannot assign super_admin role' });
    }
    const payload: any = {};
    if (updates.full_name !== undefined) payload.name = updates.full_name;
    else if (typeof req.body?.name === 'string' && req.body.name.trim()) payload.name = req.body.name.trim();
    if (updates.email !== undefined) payload.email = String(updates.email).toLowerCase();
    if (updates.role !== undefined) { payload.role = updates.role; payload.role_description = updates.role; }
    if (updates.custom_role_id !== undefined) {
      payload.custom_role_id = updates.custom_role_id || null;
      if (updates.custom_role_id) {
        try {
          const { data: roleData } = await supabaseAdmin.from('custom_roles')
            .select('display_name, role_label, name').eq('id', updates.custom_role_id).maybeSingle();
          if (roleData) payload.role_description = roleData.role_label || roleData.display_name || roleData.name;
        } catch (e) { console.error('Failed to fetch custom role for role_description:', e); }
      }
    }
    if (updates.is_active !== undefined) payload.status = updates.is_active ? 'Active' : 'Inactive';
    if (normalizedStatus !== undefined) {
      payload.status = normalizedStatus;
      // Reactivating clears lockout state so the user can sign in immediately.
      if (normalizedStatus === 'Active') {
        payload.failed_login_count = 0;
        payload.locked_until = null;
        payload.mfa_locked_until = null;
        payload.failed_mfa_count = 0;
      }
    }
    if (updates.username !== undefined) payload.username = updates.username || null;
    if (updates.mobile_number !== undefined) payload.mobile_number = updates.mobile_number || null;
    if (updates.department !== undefined) payload.department = updates.department || null;
    if (updates.linked_employee_id !== undefined) payload.linked_employee_id = updates.linked_employee_id || null;
    if (updates.property_id !== undefined) payload.property_id = updates.property_id || null;
    if (updates.allowed_tabs !== undefined) payload.allowed_tabs = updates.allowed_tabs;
    if (updates.allowed_settings !== undefined) payload.allowed_settings = updates.allowed_settings;
    if (updates.permission_matrix !== undefined) payload.permission_matrix = updates.permission_matrix;
    if (updates.data_restrictions !== undefined) payload.data_restrictions = updates.data_restrictions;
    if (updates.password) {
      payload.password_hash = await bcrypt.hash(updates.password, 10);
      payload.force_password_change = false;
      payload.password_updated_at = new Date().toISOString();
    }
    if (Object.keys(payload).length === 0) {
      return res.status(400).json({ error: 'Nothing to update' });
    }
    const { data, error } = await supabaseAdmin.from('system_users').update(payload).eq('id', targetId).select().maybeSingle();
    if (error) return res.status(500).json({ error: error.message });
    if (!data) return res.status(404).json({ error: 'User not found' });
    if (updates.role) await syncUserPrimaryRole(targetId, updates.role);
    await writeAuditEvent({ req, user: req.user!, action: 'user.updated', entityType: 'User', entityId: targetId, module: 'admin', details: { updates: Object.keys(payload) } });
    return res.json({ success: true, user: mapSystemUserFromDb(data) });
  }
  return res.status(503).json({ error: 'Database not configured' });
});

// ── Roles ──────────────────────────────────────────────────────

const ROLE_SELECT = 'id, name, display_name, description, is_superuser, is_system, is_active, category, department, role_label, parent_role_id, module_access, permissions, role_permissions ( permissions ( code ) )';

router.get('/roles', authenticate, requirePermission('roles:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const tenantId = resolveScopedTenantId(req);
  const runQuery = (withTenantCol: boolean) => {
    const selectCols = withTenantCol ? `${ROLE_SELECT}, tenant_id` : ROLE_SELECT;
    let query = supabaseAdmin!.from('roles').select(selectCols).order('name');
    if (!req.user?.isSuperAdmin) {
      query = query.eq('is_superuser', false);
    }
    if (withTenantCol && tenantId) {
      query = query.or(`tenant_id.is.null,tenant_id.eq.${tenantId}`);
    }
    return query;
  };

  let { data, error } = await runQuery(true);
  if (error && (error.code === '42703' || error.message?.includes('tenant_id'))) {
    ({ data, error } = await runQuery(false));
  }
  if (error) return res.status(500).json({ error: error.message });

  // Count unique users holding each role (via custom_role_id, user_roles, or base role name)
  const roleMemberSets = new Map<string, Set<string>>();
  const baseRoleMemberSets = new Map<string, Set<string>>();
  const addMember = (map: Map<string, Set<string>>, key: string, userId: string) => {
    if (!key || !userId) return;
    let set = map.get(key);
    if (!set) {
      set = new Set<string>();
      map.set(key, set);
    }
    set.add(userId);
  };
  try {
    let usersQ = supabaseAdmin.from('system_users').select('id, role, custom_role_id');
    let scopedIds: string[] | null = null;
    if (tenantId) {
      const { data: assignments } = await supabaseAdmin
        .from('tenant_user_assignments')
        .select('user_id')
        .eq('tenant_id', tenantId);
      scopedIds = (assignments || []).map((a: any) => a.user_id).filter(Boolean);
      usersQ = scopedIds.length > 0 ? usersQ.in('id', scopedIds) : usersQ.in('id', ['__none__']);
    }
    const [{ data: usersList }, { data: urList }] = await Promise.all([
      usersQ,
      scopedIds
        ? (scopedIds.length > 0
            ? supabaseAdmin.from('user_roles').select('user_id, role_id').in('user_id', scopedIds)
            : Promise.resolve({ data: [] as any[] }))
        : supabaseAdmin.from('user_roles').select('user_id, role_id'),
    ]);
    for (const u of usersList || []) {
      if (u.custom_role_id) addMember(roleMemberSets, u.custom_role_id, u.id);
      if (u.role) addMember(baseRoleMemberSets, String(u.role).trim().toLowerCase(), u.id);
    }
    for (const ur of urList || []) {
      if (ur.role_id && ur.user_id) addMember(roleMemberSets, ur.role_id, ur.user_id);
    }
  } catch { /* non-fatal */ }

  const roles = (data || []).map((r: any) => {
    const isSystem = Boolean(r.is_system || r.is_superuser);
    const rbacCodes = extractRolePermissionCodes(r);
    const combined = new Set<string>([
      ...(roleMemberSets.get(r.id) || []),
      ...(baseRoleMemberSets.get(String(r.name || '').trim().toLowerCase()) || []),
    ]);
    return {
      id: r.id,
      name: r.name,
      display_name: r.display_name || r.name,
      displayName: r.display_name || r.name,
      description: r.description || '',
      isSystem,
      isSuperuser: r.is_superuser || false,
      isActive: r.is_active !== false,
      isReadOnly: isSystem && !req.user?.isSuperAdmin,
      source: isSystem ? 'server' : 'custom',
      category: r.category || 'custom',
      department: r.department || null,
      roleLabel: r.role_label || null,
      parentRoleId: r.parent_role_id || null,
      tenantId: r.tenant_id || null,
      moduleAccess: r.module_access || {},
      permissions: r.permissions || {},
      rbacPermissionCodes: rbacCodes,
      userCount: combined.size,
    };
  });
  return res.json({ roles });
});

// List users assigned to a role (plus available users in scope)
router.get('/roles/:id/members', authenticate, requirePermission('roles:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const roleId = req.params.id;
  const tenantId = resolveScopedTenantId(req);

  const { data: roleRow, error: roleErr } = await supabaseAdmin
    .from('roles')
    .select('id, name, display_name, is_system, is_superuser')
    .eq('id', roleId)
    .maybeSingle();
  if (roleErr) return res.status(500).json({ error: roleErr.message });
  if (!roleRow) return res.status(404).json({ error: 'Role not found' });

  let usersQ = supabaseAdmin
    .from('system_users')
    .select('id, name, email, role, role_description, department, status, custom_role_id, linked_employee_id')
    .order('name');
  let scopedIds: string[] | null = null;
  if (tenantId) {
    const { data: assignments } = await supabaseAdmin
      .from('tenant_user_assignments')
      .select('user_id')
      .eq('tenant_id', tenantId);
    scopedIds = (assignments || []).map((a: any) => a.user_id).filter(Boolean);
    usersQ = scopedIds.length > 0 ? usersQ.in('id', scopedIds) : usersQ.in('id', ['__none__']);
  }

  const [{ data: usersData, error: uErr }, { data: urData }] = await Promise.all([
    usersQ,
    supabaseAdmin.from('user_roles').select('user_id').eq('role_id', roleId),
  ]);
  if (uErr) return res.status(500).json({ error: uErr.message });

  const urSet = new Set((urData || []).map((r: any) => r.user_id));
  const roleNameLower = String(roleRow.name || '').trim().toLowerCase();

  const members: any[] = [];
  const availableUsers: any[] = [];
  for (const u of usersData || []) {
    const sources: string[] = [];
    if (u.custom_role_id === roleId) sources.push('custom_role');
    if (urSet.has(u.id)) sources.push('user_roles');
    if (u.role && String(u.role).trim().toLowerCase() === roleNameLower) sources.push('base_role');

    const item = {
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      roleDescription: u.role_description || u.role,
      department: u.department,
      status: u.status,
      linkedEmployeeId: u.linked_employee_id || null,
      assignmentSources: sources,
    };
    if (sources.length > 0) members.push(item);
    else availableUsers.push(item);
  }

  return res.json({ role: roleRow, members, availableUsers });
});

router.post('/roles/:id/members', authenticate, requirePermission('roles:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const roleId = req.params.id;
  const { userId, mode = 'secondary' } = req.body || {};
  if (!userId) return res.status(400).json({ error: 'userId is required' });

  const tenantId = resolveScopedTenantId(req);
  if (tenantId) {
    const { data: membership } = await supabaseAdmin
      .from('tenant_user_assignments')
      .select('user_id')
      .eq('tenant_id', tenantId)
      .eq('user_id', userId)
      .maybeSingle();
    if (!membership) return res.status(404).json({ error: 'User not found in this tenant' });
  }

  const { data: roleRow } = await supabaseAdmin
    .from('roles')
    .select('id, name, display_name, role_label, is_superuser, is_system')
    .eq('id', roleId)
    .maybeSingle();
  if (!roleRow) return res.status(404).json({ error: 'Role not found' });
  if (roleRow.is_superuser && !req.user?.isSuperAdmin) {
    return res.status(403).json({ error: 'Only Super Admin can assign superuser roles' });
  }

  if (mode === 'primary_custom' && !roleRow.is_system) {
    const { error: updErr } = await supabaseAdmin
      .from('system_users')
      .update({
        role: 'custom',
        custom_role_id: roleId,
        role_description: roleRow.role_label || roleRow.display_name || roleRow.name,
      })
      .eq('id', userId);
    if (updErr) return res.status(500).json({ error: updErr.message });
  } else {
    const { data: existing } = await supabaseAdmin
      .from('user_roles')
      .select('role_id')
      .eq('user_id', userId)
      .eq('role_id', roleId)
      .maybeSingle();
    if (!existing) {
      const { error: insErr } = await supabaseAdmin.from('user_roles').insert({ user_id: userId, role_id: roleId });
      if (insErr) return res.status(500).json({ error: insErr.message });
    }
  }

  await writeAuditEvent({
    req,
    user: req.user!,
    action: 'role.member_added',
    entityType: 'Role',
    entityId: roleId,
    module: 'admin',
    details: { userId, mode },
  });
  return res.json({ success: true });
});

router.delete('/roles/:id/members/:userId', authenticate, requirePermission('roles:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { id: roleId, userId } = req.params;
  if (req.user?.id === userId) {
    return res.status(403).json({ error: 'Cannot remove yourself from a role' });
  }

  await supabaseAdmin.from('user_roles').delete().eq('user_id', userId).eq('role_id', roleId);

  const { data: userRow } = await supabaseAdmin
    .from('system_users')
    .select('id, custom_role_id')
    .eq('id', userId)
    .maybeSingle();
  if (userRow?.custom_role_id === roleId) {
    await supabaseAdmin
      .from('system_users')
      .update({ custom_role_id: null, role: 'member', role_description: 'member' })
      .eq('id', userId);
  }

  await writeAuditEvent({
    req,
    user: req.user!,
    action: 'role.member_removed',
    entityType: 'Role',
    entityId: roleId,
    module: 'admin',
    details: { userId },
  });
  return res.json({ success: true });
});

// Clone an existing role (system or custom) into a new editable custom role
router.post('/roles/:id/clone', authenticate, requirePermission('roles:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const sourceId = req.params.id;
  const { name, displayName, description } = req.body || {};
  const { data: src, error: fetchErr } = await supabaseAdmin
    .from('roles')
    .select(ROLE_SELECT)
    .eq('id', sourceId)
    .maybeSingle();
  if (fetchErr) return res.status(500).json({ error: fetchErr.message });
  if (!src) return res.status(404).json({ error: 'Source role not found' });

  const tenantId = resolveScopedTenantId(req);
  const newRoleId = `ROLE-${Date.now()}`;
  const cloneName = String(name || `${src.name}_custom_${Date.now().toString().slice(-4)}`).trim();
  const cloneDisplay = String(displayName || `${src.display_name || src.name} (Custom)`).trim();
  const baseRow: Record<string, any> = {
    id: newRoleId,
    name: cloneName,
    display_name: cloneDisplay,
    description: description ?? src.description ?? `Cloned from ${src.display_name || src.name}`,
    is_superuser: false,
    is_system: false,
    is_active: true,
    category: src.category || 'custom',
    department: src.department || null,
    role_label: src.role_label || cloneDisplay,
    parent_role_id: src.id,
    module_access: src.module_access || {},
    permissions: src.permissions || {},
  };

  let { data, error } = await supabaseAdmin
    .from('roles')
    .insert(tenantId ? { ...baseRow, tenant_id: tenantId } : baseRow)
    .select()
    .single();
  if (error && tenantId && (error.code === '42703' || error.message?.includes('tenant_id'))) {
    ({ data, error } = await supabaseAdmin.from('roles').insert(baseRow).select().single());
  }
  if (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'A role with this name already exists' });
    return res.status(500).json({ error: error.message });
  }

  const codes = extractRolePermissionCodes(src);
  if (codes.length > 0) {
    await syncRolePermissions(newRoleId, codes, supabaseAdmin, (data as any)?.tenant_id ?? tenantId);
  }
  await writeAuditEvent({ req, user: req.user!, action: 'role.cloned', entityType: 'Role', entityId: newRoleId, module: 'admin', details: { sourceRoleId: sourceId, cloneName, tenantId } });
  return res.status(201).json({ success: true, role: data });
});

router.post('/roles', authenticate, requirePermission('roles:manage'), async (req, res) => {
  const validation = roleApiSchema.safeParse(req.body);
  if (!validation.success) {
    return res.status(400).json({ error: 'Validation failed', details: validation.error.flatten() });
  }
  const body = validation.data;
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }

  if (!req.user?.isSuperAdmin && (body.is_superuser || body.isSystemRole)) {
    return res.status(403).json({ error: 'Only Super Admin can create system or superuser roles' });
  }

  const tenantId = resolveScopedTenantId(req);
  const roleId = body.id || `ROLE-${Date.now()}`;
  const displayName = (body.displayName || '').trim() || body.name;
  const baseRow: Record<string, any> = {
    id: roleId,
    name: body.name.trim(),
    display_name: displayName,
    description: body.description || '',
    is_superuser: body.is_superuser || false,
    is_system: req.user?.isSuperAdmin ? Boolean(body.isSystemRole) : false,
    is_active: body.is_active !== false,
    category: body.category || 'custom',
    department: body.department || null,
    role_label: body.roleLabel || null,
    parent_role_id: body.parentRoleId || null,
    module_access: body.moduleAccess || {},
    permissions: body.permissions || {},
  };

  let { data, error } = await supabaseAdmin
    .from('roles')
    .insert(tenantId ? { ...baseRow, tenant_id: tenantId } : baseRow)
    .select()
    .single();

  if (error && tenantId && (error.code === '42703' || error.message?.includes('tenant_id'))) {
    ({ data, error } = await supabaseAdmin.from('roles').insert(baseRow).select().single());
  }
  if (error) {
    if (error.code === '23505') {
      return res.status(409).json({ error: 'A role with this name or ID already exists' });
    }
    return res.status(500).json({ error: error.message });
  }

  const permCodes = Array.isArray(body.rbacPermissionCodes)
    ? body.rbacPermissionCodes
    : Array.isArray(body.permissions)
      ? body.permissions
      : body.permissions && typeof body.permissions === 'object'
        ? (Object.values(body.permissions).flat() as string[])
        : undefined;

  if (permCodes !== undefined) {
    const syncErr = await syncRolePermissions(roleId, permCodes, supabaseAdmin, (data as any)?.tenant_id ?? tenantId);
    if (syncErr) {
      return res.status(500).json({ error: `Role created, but failed to sync permissions: ${syncErr}` });
    }
  }

  await writeAuditEvent({ req, user: req.user!, action: 'role.created', entityType: 'Role', entityId: roleId, module: 'admin', details: { name: body.name, displayName, tenantId } });
  return res.status(201).json({ success: true, role: data });
});

router.patch('/roles/:id', authenticate, requirePermission('roles:manage'), async (req, res) => {
  const roleId = req.params.id;
  const partialRoleSchema = roleApiSchema.partial();
  const validation = partialRoleSchema.safeParse(req.body);
  if (!validation.success) {
    return res.status(400).json({ error: 'Validation failed', details: validation.error.flatten() });
  }
  const updates = validation.data;
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }

  const tenantId = resolveScopedTenantId(req);
  let { data: existingRole, error: fetchErr } = await supabaseAdmin
    .from('roles')
    .select('id, is_superuser, is_system, tenant_id')
    .eq('id', roleId)
    .maybeSingle();

  if (fetchErr && (fetchErr.code === '42703' || fetchErr.message?.includes('tenant_id'))) {
    ({ data: existingRole, error: fetchErr } = await supabaseAdmin
      .from('roles')
      .select('id, is_superuser, is_system')
      .eq('id', roleId)
      .maybeSingle() as any);
  }
  if (fetchErr) return res.status(500).json({ error: fetchErr.message });
  if (!existingRole) return res.status(404).json({ error: 'Role not found' });

  if (!req.user?.isSuperAdmin) {
    if (existingRole.is_superuser || existingRole.is_system || updates.is_superuser) {
      return res.status(403).json({ error: 'System and superuser roles are managed by Super Admin' });
    }
    if (tenantId && existingRole.tenant_id !== undefined && existingRole.tenant_id !== tenantId) {
      return res.status(403).json({ error: 'Cannot modify a role belonging to another tenant' });
    }
  }

  const payload: any = {};
  if (updates.name !== undefined) payload.name = updates.name.trim();
  if (updates.displayName !== undefined) {
    payload.display_name = updates.displayName.trim() || updates.name?.trim();
  } else if (updates.name !== undefined && req.body.display_name !== undefined) {
    payload.display_name = String(req.body.display_name).trim() || updates.name.trim();
  }
  if (updates.description !== undefined) payload.description = updates.description;
  if (updates.department !== undefined) payload.department = updates.department || null;
  if (updates.roleLabel !== undefined) payload.role_label = updates.roleLabel || null;
  if (updates.parentRoleId !== undefined) payload.parent_role_id = updates.parentRoleId || null;
  if (updates.category !== undefined) payload.category = updates.category;
  if (updates.moduleAccess !== undefined) payload.module_access = updates.moduleAccess;
  if (updates.permissions !== undefined) payload.permissions = updates.permissions;
  if (updates.is_superuser !== undefined) payload.is_superuser = updates.is_superuser;
  if (updates.is_active !== undefined) payload.is_active = updates.is_active;

  const { data, error } = await supabaseAdmin.from('roles').update(payload).eq('id', roleId).select().single();
  if (error) return res.status(500).json({ error: error.message });

  if (updates.rbacPermissionCodes !== undefined || updates.permissions !== undefined) {
    const permCodes: string[] = updates.rbacPermissionCodes !== undefined
      ? updates.rbacPermissionCodes
      : Array.isArray(updates.permissions)
        ? updates.permissions
        : (Object.values(updates.permissions || {}).flat() as string[]);
    const syncErr = await syncRolePermissions(roleId, permCodes, supabaseAdmin, (existingRole as any).tenant_id ?? tenantId);
    if (syncErr) {
      return res.status(500).json({ error: `Role updated, but failed to sync permissions: ${syncErr}` });
    }
  }

  await writeAuditEvent({ req, user: req.user!, action: 'role.updated', entityType: 'Role', entityId: roleId, module: 'admin', details: { updates: Object.keys(payload) } });
  return res.json({ success: true, role: data });
});

router.delete('/roles/:id', authenticate, requirePermission('roles:manage'), async (req, res) => {
  const roleId = req.params.id;
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }

  const tenantId = resolveScopedTenantId(req);
  let { data: existingRole, error: fetchErr } = await supabaseAdmin
    .from('roles')
    .select('id, is_superuser, is_system, tenant_id')
    .eq('id', roleId)
    .maybeSingle();

  if (fetchErr && (fetchErr.code === '42703' || fetchErr.message?.includes('tenant_id'))) {
    ({ data: existingRole, error: fetchErr } = await supabaseAdmin
      .from('roles')
      .select('id, is_superuser, is_system')
      .eq('id', roleId)
      .maybeSingle() as any);
  }
  if (fetchErr) return res.status(500).json({ error: fetchErr.message });
  if (!existingRole) return res.status(404).json({ error: 'Role not found' });

  if (!req.user?.isSuperAdmin) {
    if (existingRole.is_superuser || existingRole.is_system) {
      return res.status(403).json({ error: 'System and superuser roles cannot be deleted by tenant admins' });
    }
    if (tenantId && existingRole.tenant_id !== undefined && existingRole.tenant_id !== tenantId) {
      return res.status(403).json({ error: 'Cannot delete a role belonging to another tenant' });
    }
  }

  await supabaseAdmin.from('role_permissions').delete().eq('role_id', roleId);
  const { error } = await supabaseAdmin.from('roles').delete().eq('id', roleId);
  if (error) return res.status(500).json({ error: error.message });
  await writeAuditEvent({ req, user: req.user!, action: 'role.deleted', entityType: 'Role', entityId: roleId, module: 'admin' });
  return res.json({ success: true });
});

// ── Permissions ──────────────────────────────────────────────

router.get('/permissions', authenticate, requirePermission('roles:manage'), async (_req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { data, error } = await supabaseAdmin.from('permissions').select('id, code, module, description').order('module').order('code');
  if (error) return res.status(500).json({ error: error.message });
  return res.json({ permissions: data || [] });
});

// Sync custom role permissions to the roles/role_permissions tables for RBAC
async function syncRolePermissions(roleId: string, permissionCodes: string[], supa: any, tenantId?: string | null): Promise<string | null> {
  const uniqueCodes = Array.from(new Set((permissionCodes || []).filter(Boolean)));
  let rpRows: { role_id: string; permission_id: string; tenant_id?: string }[] = [];

  if (uniqueCodes.length > 0) {
    const { data: perms, error: lookupErr } = await supa
      .from('permissions')
      .select('id, code')
      .in('code', uniqueCodes);
    if (lookupErr) return lookupErr.message;
    rpRows = (perms || []).map((p: any) => ({
      role_id: roleId,
      permission_id: p.id,
      ...(tenantId ? { tenant_id: tenantId } : {}),
    }));
  }

  const { error: delErr } = await supa.from('role_permissions').delete().eq('role_id', roleId);
  if (delErr) return delErr.message;

  if (rpRows.length > 0) {
    let { error: insErr } = await supa.from('role_permissions').insert(rpRows);
    if (insErr && tenantId && (insErr.code === '42703' || insErr.message?.includes('tenant_id'))) {
      ({ error: insErr } = await supa.from('role_permissions').insert(
        rpRows.map(({ role_id, permission_id }) => ({ role_id, permission_id }))
      ));
    }
    if (insErr) return insErr.message;
  }
  return null;
}

// ── User Effective Permissions & Granular Overrides ──────────────────────────

router.get('/users/:userId/effective-permissions', authenticate, requirePermission('users:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { userId } = req.params;
  const tenantId = resolveScopedTenantId(req);
  if (tenantId) {
    const { data: membership } = await supabaseAdmin
      .from('tenant_user_assignments')
      .select('user_id')
      .eq('tenant_id', tenantId)
      .eq('user_id', userId)
      .maybeSingle();
    if (!membership) return res.status(404).json({ error: 'User not found in this tenant' });
  }

  const { data: dbUser, error } = await supabaseAdmin
    .from('system_users')
    .select('*')
    .eq('id', userId)
    .maybeSingle();
  if (error) return res.status(500).json({ error: error.message });
  if (!dbUser) return res.status(404).json({ error: 'User not found' });

  const mapped = mapSystemUserFromDb(dbUser);
  const enriched = await enrichUserWithDerivedPermissions(mapped);

  // Fetch assigned roles from user_roles + base role + custom role + sessions
  const [userRolesRes, sessionsRes, propertiesRes] = await Promise.all([
    supabaseAdmin
      .from('user_roles')
      .select('role_id, roles (id, name, description, is_system, is_superuser, role_permissions (permissions (code)))')
      .eq('user_id', userId),
    supabaseAdmin
      .from('user_sessions')
      .select('id, created_at, expires_at, ip_address, user_agent, revoked_at')
      .eq('user_id', userId)
      .is('revoked_at', null)
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false }),
    supabaseAdmin.from('properties').select('id, property_name').order('property_name'),
  ]);

  let customRole: any = null;
  if (dbUser.custom_role_id) {
    const { data: cr } = await supabaseAdmin
      .from('custom_roles')
      .select('id, name, display_name, department, is_system_role, is_active, module_access, permissions')
      .eq('id', dbUser.custom_role_id)
      .maybeSingle();
    if (cr) customRole = cr;
  }

  let baseRole: any = null;
  if (dbUser.role && dbUser.role !== 'custom' && dbUser.role !== 'member') {
    const { data: br } = await supabaseAdmin
      .from('roles')
      .select('id, name, description, is_system, is_superuser, role_permissions (permissions (code))')
      .ilike('name', dbUser.role)
      .maybeSingle();
    if (br) baseRole = br;
  }

  // Build permission attribution map: code -> { allowed, source }
  const permissionSources: Record<string, { allowed: boolean; source: string }> = {};
  const recordFromRole = (role: any, sourceLabel: string) => {
    if (!role || role.is_active === false) return;
    for (const code of extractRolePermissionCodes(role)) {
      if (!permissionSources[code]) {
        permissionSources[code] = { allowed: true, source: sourceLabel };
      }
    }
  };

  recordFromRole(baseRole, `base_role:${baseRole?.display_name || baseRole?.name || dbUser.role}`);
  recordFromRole(customRole, `custom_role:${customRole?.display_name || customRole?.name || dbUser.custom_role_id}`);
  for (const row of userRolesRes.data || []) {
    const role = Array.isArray((row as any).roles) ? (row as any).roles[0] : (row as any).roles;
    recordFromRole(role, `assigned_role:${role?.display_name || role?.name || (row as any).role_id}`);
  }

  // Apply explicit user overrides (allowed_settings + permission_matrix)
  const overrides: Record<string, boolean> = {
    ...(dbUser.allowed_settings || {}),
    ...(dbUser.permission_matrix || {}),
  };
  for (const [code, val] of Object.entries(overrides)) {
    if (typeof val === 'boolean') {
      permissionSources[code] = {
        allowed: val,
        source: val ? 'user_allow' : 'user_deny',
      };
    }
  }

  return res.json({
    user: enriched,
    baseRole: baseRole ? { id: baseRole.id, name: baseRole.name, displayName: baseRole.display_name || baseRole.name, isSuperuser: baseRole.is_superuser } : null,
    customRole: customRole ? { id: customRole.id, name: customRole.name, displayName: customRole.display_name || customRole.name, isActive: customRole.is_active !== false } : null,
    assignedRoles: (userRolesRes.data || []).map((row: any) => {
      const r = Array.isArray(row.roles) ? row.roles[0] : row.roles;
      return {
        roleId: row.role_id,
        name: r?.name || row.role_id,
        displayName: r?.display_name || r?.name || row.role_id,
        department: r?.department || null,
        isSystem: Boolean(r?.is_system || r?.is_superuser),
      };
    }),
    overrides,
    permissionSources,
    activeSessions: sessionsRes.data || [],
    properties: propertiesRes.data || [],
  });
});

router.put('/users/:userId/permissions', authenticate, requirePermission('users:manage'), async (req, res) => {
  try {
    if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    const { userId } = req.params;
    if (req.user!.id === userId) {
      return res.status(403).json({ error: 'Cannot modify your own permissions' });
    }
    const tenantId = resolveScopedTenantId(req);
    if (tenantId) {
      const { data: membership } = await supabaseAdmin
        .from('tenant_user_assignments')
        .select('user_id')
        .eq('tenant_id', tenantId)
        .eq('user_id', userId)
        .maybeSingle();
      if (!membership) return res.status(404).json({ error: 'User not found in this tenant' });
    }

    const {
      allowedTabs,
      allowedSettings,
      permissionMatrix,
      moduleAccess,
      dataRestrictions,
      propertyId,
      customRoleId,
    } = req.body || {};

    const payload: Record<string, any> = {};
    if (Array.isArray(allowedTabs)) payload.allowed_tabs = allowedTabs;
    if (allowedSettings && typeof allowedSettings === 'object') payload.allowed_settings = allowedSettings;
    if (permissionMatrix && typeof permissionMatrix === 'object') payload.permission_matrix = permissionMatrix;
    if (propertyId !== undefined) payload.property_id = propertyId || null;
    if (customRoleId !== undefined) payload.custom_role_id = customRoleId || null;

    // `system_users` does not have a top-level `module_access` column; persist
    // per-user module overrides inside `data_restrictions.moduleAccess`.
    if ((dataRestrictions && typeof dataRestrictions === 'object') || (moduleAccess && typeof moduleAccess === 'object')) {
      let existingRestrictions: Record<string, any> = {};
      if (!dataRestrictions || typeof dataRestrictions !== 'object') {
        const { data: existingUser } = await supabaseAdmin
          .from('system_users')
          .select('data_restrictions')
          .eq('id', userId)
          .maybeSingle();
        if (existingUser?.data_restrictions && typeof existingUser.data_restrictions === 'object') {
          existingRestrictions = existingUser.data_restrictions;
        }
      }
      const nextRestrictions: Record<string, any> = {
        ...existingRestrictions,
        ...(dataRestrictions && typeof dataRestrictions === 'object' ? dataRestrictions : {}),
      };
      if (moduleAccess && typeof moduleAccess === 'object') {
        nextRestrictions.moduleAccess = moduleAccess;
      }
      payload.data_restrictions = nextRestrictions;
    }

    if (Object.keys(payload).length === 0) {
      return res.status(400).json({ error: 'No permission fields provided' });
    }

    const { data, error } = await supabaseAdmin
      .from('system_users')
      .update(payload)
      .eq('id', userId)
      .select()
      .single();
    if (error) return res.status(500).json({ error: error.message });

    await writeAuditEvent({
      req,
      user: req.user!,
      action: 'user.permissions_updated',
      entityType: 'User',
      entityId: userId,
      module: 'admin',
      details: { updatedFields: Object.keys(payload) },
    });

    const enriched = await enrichUserWithDerivedPermissions(mapSystemUserFromDb(data));
    return res.json({ success: true, user: enriched });
  } catch (err: any) {
    console.error('[admin] PUT /users/:userId/permissions failed:', err);
    return res.status(500).json({ error: err?.message || 'Failed to update user permissions' });
  }
});

router.post('/users/:userId/revoke-sessions', authenticate, requirePermission('users:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { userId } = req.params;
  const tenantId = resolveScopedTenantId(req);
  if (tenantId) {
    const { data: membership } = await supabaseAdmin
      .from('tenant_user_assignments')
      .select('user_id')
      .eq('tenant_id', tenantId)
      .eq('user_id', userId)
      .maybeSingle();
    if (!membership) return res.status(404).json({ error: 'User not found in this tenant' });
  }
  const { error } = await supabaseAdmin
    .from('user_sessions')
    .update({ revoked_at: new Date().toISOString() })
    .eq('user_id', userId)
    .is('revoked_at', null);
  if (error) return res.status(500).json({ error: error.message });
  await writeAuditEvent({ req, user: req.user!, action: 'user.sessions_revoked', entityType: 'User', entityId: userId, module: 'security' });
  return res.json({ success: true });
});

// ── User Role Assignments ────────────────────────────────────────

router.post('/users/:userId/roles', authenticate, requirePermission('roles:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { roleId, propertyId, organizationId, expiresAt } = req.body;
  if (!roleId) return res.status(400).json({ error: 'roleId is required' });
  const tenantId = resolveScopedTenantId(req);
  if (tenantId) {
    const { data: membership } = await supabaseAdmin
      .from('tenant_user_assignments')
      .select('user_id')
      .eq('tenant_id', tenantId)
      .eq('user_id', req.params.userId)
      .maybeSingle();
    if (!membership) return res.status(404).json({ error: 'User not found in this tenant' });
  }
  if (!req.user?.isSuperAdmin) {
    const { data: roleRow } = await supabaseAdmin.from('roles').select('is_superuser').eq('id', roleId).maybeSingle();
    if (roleRow?.is_superuser) return res.status(403).json({ error: 'Only Super Admin can assign superuser roles' });
  }
  try {
    // Prefer canonical `user_roles` (TEXT user_id & TEXT role_id)
    const { data: roleExists } = await supabaseAdmin.from('roles').select('id').eq('id', roleId).maybeSingle();
    if (roleExists) {
      const { data: existingUr } = await supabaseAdmin
        .from('user_roles')
        .select('role_id')
        .eq('user_id', req.params.userId)
        .eq('role_id', roleId)
        .maybeSingle();
      if (!existingUr) {
        const { error: urErr } = await supabaseAdmin
          .from('user_roles')
          .insert({ user_id: req.params.userId, role_id: roleId });
        if (urErr) return res.status(500).json({ error: urErr.message });
      }
      await writeAuditEvent({ req, user: req.user!, action: 'role.assigned', entityType: 'UserRole', entityId: `${req.params.userId}:${roleId}`, module: 'admin', details: { userId: req.params.userId, roleId, propertyId, organizationId } });
      return res.json({ success: true, assignmentId: `${req.params.userId}:${roleId}` });
    }

    // Fallback for UUID custom_roles via assign_role_to_user RPC
    const { data, error } = await supabaseAdmin.rpc('assign_role_to_user', {
      p_user_id: req.params.userId, p_role_id: roleId,
      p_property_id: propertyId || null, p_organization_id: organizationId || null,
      p_assigned_by: req.user?.id || null, p_expires_at: expiresAt || null
    });
    if (error) return res.status(500).json({ error: error.message });
    await writeAuditEvent({ req, user: req.user!, action: 'role.assigned', entityType: 'UserRoleAssignment', entityId: data, module: 'admin', details: { userId: req.params.userId, roleId, propertyId, organizationId } });
    return res.json({ success: true, assignmentId: data });
  } catch (err: any) { return res.status(500).json({ error: err.message }); }
});

router.delete('/users/:userId/roles/:roleId', authenticate, requirePermission('roles:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { userId, roleId } = req.params;
  if (req.user!.id === userId) {
    return res.status(403).json({ error: 'Cannot remove your own roles' });
  }
  const tenantId = resolveScopedTenantId(req);
  if (tenantId) {
    const { data: membership } = await supabaseAdmin
      .from('tenant_user_assignments')
      .select('user_id')
      .eq('tenant_id', tenantId)
      .eq('user_id', userId)
      .maybeSingle();
    if (!membership) return res.status(404).json({ error: 'User not found in this tenant' });
  }
  await supabaseAdmin.from('user_roles').delete().eq('user_id', userId).eq('role_id', roleId);
  await supabaseAdmin.from('user_role_assignments').delete().eq('user_id', userId).eq('role_id', roleId);
  await writeAuditEvent({ req, user: req.user!, action: 'role.unassigned', entityType: 'UserRole', entityId: `${userId}:${roleId}`, module: 'admin', details: { userId, roleId } });
  return res.json({ success: true });
});

// ── Module Registry ──────────────────────────────────────────────

// Read-only permission catalog — kept at authenticate-only because
// PermissionChecklist embeds it in non-RBAC screens (e.g. POSOutletManagement)
// whose users may not hold roles:manage.
router.get('/module-registry', authenticate, async (_req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  try {
    const { data, error } = await supabaseAdmin.rpc('get_module_registry');
    if (error) return res.status(500).json({ error: error.message });
    return res.json(data || {});
  } catch (err: any) { return res.status(500).json({ error: err.message }); }
});

router.get('/modules', authenticate, requirePermission('roles:manage'), async (_req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { data, error } = await supabaseAdmin.from('modules').select('*').order('department').order('sort_order');
  if (error) return res.status(500).json({ error: error.message });
  return res.json({ modules: data || [] });
});

router.post('/modules', authenticate, requireSuperAdmin, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { id, department, label, icon, description, sortOrder } = req.body;
  if (!id || !label) return res.status(400).json({ error: 'id and label are required' });
  const { data, error } = await supabaseAdmin.from('modules').upsert({
    id, department: department || 'general', label, icon: icon || '📦',
    description: description || '', sort_order: sortOrder || 0, is_active: true,
  }).select().single();
  if (error) return res.status(500).json({ error: error.message });
  await writeAuditEvent({ req, user: req.user!, action: 'module.created', entityType: 'Module', entityId: id, module: 'admin', details: { label, department } });
  return res.json({ module: data });
});

router.patch('/modules/:id', authenticate, requireSuperAdmin, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { label, icon, description, department, sortOrder, isActive } = req.body;
  const updates: any = { updated_at: new Date().toISOString() };
  if (label !== undefined) updates.label = label;
  if (icon !== undefined) updates.icon = icon;
  if (description !== undefined) updates.description = description;
  if (department !== undefined) updates.department = department;
  if (sortOrder !== undefined) updates.sort_order = sortOrder;
  if (isActive !== undefined) updates.is_active = isActive;
  const { data, error } = await supabaseAdmin.from('modules').update(updates).eq('id', req.params.id).select().single();
  if (error) return res.status(500).json({ error: error.message });
  await writeAuditEvent({ req, user: req.user!, action: 'module.updated', entityType: 'Module', entityId: req.params.id, module: 'admin', details: updates });
  return res.json({ module: data });
});

router.delete('/modules/:id', authenticate, requireSuperAdmin, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { error } = await supabaseAdmin.from('modules').delete().eq('id', req.params.id);
  if (error) return res.status(500).json({ error: error.message });
  await writeAuditEvent({ req, user: req.user!, action: 'module.deleted', entityType: 'Module', entityId: req.params.id, module: 'admin' });
  return res.json({ success: true });
});

// ── Organizations (ERP-level) ────────────────────────────────────

const _pick = (...vals: any[]) => vals.find(v => v !== undefined);
const _nul = (v: any) => (v === '' ? null : v);

const _orgUpdates = (b: any) => {
  const u: any = {};
  const map: Record<string, any> = {
    org_name: _pick(b.orgName, b.name), org_code: _pick(b.orgCode, b.code), description: b.description,
    contact_email: _pick(b.contactEmail, b.email), contact_phone: _pick(b.contactPhone, b.phone),
    billing_address: _pick(b.billingAddress, typeof b.address === 'object' ? b.address : undefined),
    is_active: _pick(b.isActive, b.is_active), logo_url: _pick(b.logoUrl, b.logo_url),
  };
  for (const [k, v] of Object.entries(map)) if (v !== undefined) u[k] = k === 'is_active' || k === 'billing_address' ? v : _nul(v);
  return u;
};

const _propertyUpdates = (b: any) => {
  const u: any = {};
  const map: Record<string, any> = {
    organization_id: _pick(b.organizationId, b.orgId, b.organization_id), property_name: _pick(b.propertyName, b.name),
    property_code: _pick(b.propertyCode, b.code), property_type: _pick(b.propertyType, b.property_type),
    star_rating: b.starRating ?? b.star_rating, address: typeof b.address === 'object' ? b.address : undefined,
    timezone: b.timezone, currency_code: _pick(b.currencyCode, b.currency),
    contact_email: _pick(b.contactEmail, b.email), contact_phone: _pick(b.contactPhone, b.phone),
    is_active: _pick(b.isActive, b.is_active), location_lat: b.locationLat, location_lng: b.locationLng,
  };
  for (const [k, v] of Object.entries(map)) if (v !== undefined) u[k] = k === 'is_active' || k === 'address' ? v : _nul(v);
  return u;
};

router.get('/organizations', authenticate, requirePermission('settings:manage'), async (_req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { data, error } = await supabaseAdmin.from('organizations').select('*').order('org_name');
  if (error) return res.status(500).json({ error: error.message });
  return res.json({ organizations: await orgsVisibleInScope(data || []) });
});

router.post('/organizations', authenticate, requirePermission('settings:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const u = _orgUpdates(req.body);
  if (!u.org_name || !u.org_code) return res.status(400).json({ error: 'name and code are required' });
  const { data, error } = await supabaseAdmin.from('organizations').insert(u).select().single();
  if (error) return res.status(500).json({ error: error.message });
  await writeAuditEvent({ req, user: req.user!, action: 'org.created', entityType: 'Organization', entityId: data.id, module: 'admin' });
  return res.json({ organization: data });
});

router.patch('/organizations/:id', authenticate, requirePermission('settings:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const updates = { ..._orgUpdates(req.body), updated_at: new Date().toISOString() };
  const { data, error } = await supabaseAdmin.from('organizations').update(updates).eq('id', req.params.id).select().single();
  if (error) return res.status(500).json({ error: error.message });
  await writeAuditEvent({ req, user: req.user!, action: 'org.updated', entityType: 'Organization', entityId: req.params.id, module: 'admin' });
  return res.json({ organization: data });
});

// ── Properties (ERP-level) ───────────────────────────────────────

router.get('/properties', authenticate, requirePermission('settings:manage'), async (_req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { data, error } = await supabaseAdmin.from('properties').select('*, organizations(*)').order('property_name');
  if (error) return res.status(500).json({ error: error.message });
  return res.json({ properties: data || [] });
});

router.post('/properties', authenticate, requirePermission('settings:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const u = _propertyUpdates(req.body);
  if (!u.property_name || !u.property_code || !u.organization_id) return res.status(400).json({ error: 'organization, name and code are required' });
  const { data, error } = await supabaseAdmin.from('properties').insert(u).select().single();
  if (error) return res.status(500).json({ error: error.message });
  await writeAuditEvent({ req, user: req.user!, action: 'property.created', entityType: 'Property', entityId: data.id, module: 'admin' });
  return res.json({ property: data });
});

router.patch('/properties/:id', authenticate, requirePermission('settings:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const updates = { ..._propertyUpdates(req.body), updated_at: new Date().toISOString() };
  // Merge address JSONB so partial updates never clobber other keys.
  if (updates.address) {
    const { data: existing } = await supabaseAdmin.from('properties').select('address').eq('id', req.params.id).single();
    updates.address = { ...(existing?.address || {}), ...updates.address };
  }
  const { data, error } = await supabaseAdmin.from('properties').update(updates).eq('id', req.params.id).select().single();
  if (error) return res.status(500).json({ error: error.message });
  await writeAuditEvent({ req, user: req.user!, action: 'property.updated', entityType: 'Property', entityId: req.params.id, module: 'admin' });
  return res.json({ property: data });
});

// Live per-property footprint across every portal
const PORTAL_FOOTPRINT_ERP: { portal: string; metric: string; table: string }[] = [
  { portal: 'Front Office', metric: 'Rooms', table: 'rooms' },
  { portal: 'Front Office', metric: 'Room Types', table: 'room_types' },
  { portal: 'Front Office', metric: 'Reservations', table: 'reservations' },
  { portal: 'Front Office', metric: 'Guests', table: 'guests' },
  { portal: 'Front Office', metric: 'Guest Requests', table: 'guest_requests' },
  { portal: 'Front Office', metric: 'Rate Plans', table: 'rate_plans' },
  { portal: 'Front Office', metric: 'Packages', table: 'packages' },
  { portal: 'Housekeeping', metric: 'Tasks', table: 'housekeeping_task_mgmt' },
  { portal: 'Housekeeping', metric: 'Linen Stock', table: 'hk_linen_stock' },
  { portal: 'Housekeeping', metric: 'Setup Areas', table: 'hk_property_setup' },
  { portal: 'Food & Beverage', metric: 'Outlets', table: 'outlets' },
  { portal: 'Food & Beverage', metric: 'Menu Items', table: 'menu_items' },
  { portal: 'Food & Beverage', metric: 'Tables', table: 'fb_tables' },
  { portal: 'Food & Beverage', metric: 'Staff', table: 'fb_staff' },
  { portal: 'Food & Beverage', metric: 'Table Reservations', table: 'fb_table_reservations' },
  { portal: 'Spa', metric: 'Treatment Rooms', table: 'spa_rooms' },
  { portal: 'Spa', metric: 'Appointments', table: 'spa_appointments' },
  { portal: 'Engineering', metric: 'Technicians', table: 'eng_technicians' },
  { portal: 'Engineering', metric: 'Room Issues', table: 'eng_room_issues' },
  { portal: 'Engineering', metric: 'Generators', table: 'eng_generators' },
  { portal: 'Banquet', metric: 'Events', table: 'banquet_events' },
  { portal: 'Finance', metric: 'Folios', table: 'folios' },
  { portal: 'Finance', metric: 'Journal Entries', table: 'journal_entries' },
  { portal: 'HR', metric: 'Employees', table: 'employees' },
  { portal: 'Inventory', metric: 'Inventory Items', table: 'inventory_items' },
];

const erpPropertyFootprint = (propertyId: string) => Promise.all(PORTAL_FOOTPRINT_ERP.map(async m => {
  const { count, error } = await supabaseAdmin!.from(m.table).select('*', { count: 'exact', head: true }).eq('property_id', propertyId);
  return { ...m, count: error ? null : (count ?? 0) };
}));

router.get('/properties/:id/footprint', authenticate, requirePermission('settings:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  return res.json({ footprint: await erpPropertyFootprint(req.params.id) });
});

// ── Settings ───────────────────────────────────────────────────

const COMPLEXITY_RANK: Record<string, number> = { low: 1, medium: 2, high: 3 };

function resolveScopedTenantId(req: any): string | null {
  if (req.user?.isSuperAdmin && isAdminSubdomain(req)) return null;
  return req.tenant?.id || req.user?.activeTenantId || null;
}

router.get('/settings', authenticate, requirePermission('settings:update'), async (req, res) => {
  if (hasSupabaseAdminConfig && supabaseAdmin) {
    const rawData = await getGlobalSettings();
    if (!rawData) return res.json({ settings: {} });

    const tenantId = resolveScopedTenantId(req);
    let data: Record<string, any> = { ...rawData };
    if (tenantId) {
      let tenantSettings: Record<string, any> | null = req.tenant?.id === tenantId ? (req.tenant?.settings || null) : null;
      if (!tenantSettings) {
        const { data: tRow } = await supabaseAdmin.from('tenants').select('settings').eq('id', tenantId).maybeSingle();
        tenantSettings = tRow?.settings || null;
      }
      data = mergeTenantErpSettings(rawData, tenantSettings);
    }

    const encryptedIntegrations = data.encrypted_api_integrations || data.api_integrations;
    data.api_integrations = processApiIntegrationsOnRead(encryptedIntegrations);
    if (data.encrypted_api_integrations) data.encrypted_api_integrations = undefined;
    return res.json({ settings: snakeToCamelRecord(data) });
  }
  return res.status(503).json({ error: 'Database not configured' });
});

router.patch('/settings', authenticate, requirePermission('settings:update'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }

  const tenantId = resolveScopedTenantId(req);
  const updates = await filterKnownColumns(camelToSnakeRecord(req.body || {}));

  // Tenant-scoped admin: persist overrides inside tenants.settings within
  // SuperAdmin boundaries; never mutate platform-wide global_settings.
  if (tenantId) {
    const [{ data: tenantRow, error: fetchErr }, rawGlobal] = await Promise.all([
      supabaseAdmin.from('tenants').select('id, settings').eq('id', tenantId).maybeSingle(),
      getGlobalSettings(),
    ]);
    if (fetchErr) return res.status(500).json({ error: fetchErr.message });
    if (!tenantRow) return res.status(404).json({ error: 'Tenant not found' });

    const currentSettings: Record<string, any> = tenantRow.settings || {};
    const flags = resolveTenantPortalFlags(rawGlobal, currentSettings);
    const nextAdminToggles: Record<string, boolean> = { ...(currentSettings.adminModuleToggles || {}) };
    const nextErpSettings: Record<string, any> = { ...(currentSettings.erpSettings || {}) };

    // 1. Clamp moduleToggles to SuperAdmin's boundary
    if (updates.module_toggles && typeof updates.module_toggles === 'object') {
      for (const [k, v] of Object.entries(updates.module_toggles)) {
        if (typeof v !== 'boolean') continue;
        // If SuperAdmin locked this key off, tenant admin cannot re-enable it.
        nextAdminToggles[k] = flags.superAdminLockedToggles[k] ? false : v;
      }
      delete updates.module_toggles;
    }

    // 2. Clamp public_booking_enabled & guest_portal_enabled to SuperAdmin boundary
    if (updates.public_booking_enabled !== undefined) {
      nextAdminToggles.public_booking = flags.superAdminLockedToggles.public_booking
        ? false
        : Boolean(updates.public_booking_enabled);
      delete updates.public_booking_enabled;
    }
    if (updates.guest_portal_enabled !== undefined) {
      nextAdminToggles.guest = flags.superAdminLockedToggles.guest
        ? false
        : Boolean(updates.guest_portal_enabled);
      delete updates.guest_portal_enabled;
    }

    // 3. Enforce SuperAdmin security & platform boundaries on remaining fields
    const globalForceMfa = Boolean(rawGlobal?.force_mfa);
    const globalStrictRotation = Boolean(rawGlobal?.strict_password_rotation);
    const globalMinComplexity = COMPLEXITY_RANK[rawGlobal?.password_complexity] ? rawGlobal!.password_complexity : 'medium';
    const globalMaxTimeout = Number(rawGlobal?.session_timeout) || 0;

    if (updates.force_mfa !== undefined && globalForceMfa) {
      updates.force_mfa = true;
    }
    if (updates.strict_password_rotation !== undefined && globalStrictRotation) {
      updates.strict_password_rotation = true;
    }
    if (updates.password_complexity !== undefined) {
      if ((COMPLEXITY_RANK[updates.password_complexity] || 0) < COMPLEXITY_RANK[globalMinComplexity]) {
        updates.password_complexity = globalMinComplexity;
      }
    }
    if (updates.session_timeout !== undefined) {
      const parsed = Math.round(Number(updates.session_timeout));
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 43200) {
        return res.status(400).json({ error: 'sessionTimeout must be between 0 and 43200 minutes' });
      }
      updates.session_timeout = globalMaxTimeout > 0
        ? Math.min(parsed > 0 ? parsed : globalMaxTimeout, globalMaxTimeout)
        : parsed;
    }
    if (updates.api_integrations) {
      try {
        updates.encrypted_api_integrations = processApiIntegrationsOnWrite(updates.api_integrations);
        updates.api_integrations = [];
      } catch (e) { console.error('[CRYPTO] Failed to encrypt API integrations on write:', e); }
    }

    // Never allow tenant admin to override platform-locked maintenance mode if platform is in maintenance
    if (rawGlobal?.maintenance_mode && updates.maintenance_mode === false) {
      updates.maintenance_mode = true;
    }

    for (const [k, v] of Object.entries(updates)) {
      if (v !== undefined) nextErpSettings[k] = v;
    }

    const updatedSettings = {
      ...currentSettings,
      adminModuleToggles: nextAdminToggles,
      erpSettings: nextErpSettings,
    };

    const { error: updateErr } = await supabaseAdmin
      .from('tenants')
      .update({ settings: updatedSettings, updated_at: new Date().toISOString() })
      .eq('id', tenantId);
    if (updateErr) return res.status(500).json({ error: updateErr.message });

    invalidateTenantCache();
    invalidateTenantScopeCache(tenantId);
    invalidateTenantSessionSettingsCache(tenantId);

    await writeAuditEvent({
      req, user: req.user!, action: 'tenant.settings_updated',
      entityType: 'Tenant', entityId: tenantId, module: 'admin',
      details: { updates: Object.keys(updates), toggleUpdates: Object.keys(nextAdminToggles) },
    });

    const merged = mergeTenantErpSettings(rawGlobal || {}, updatedSettings);
    const encryptedIntegrations = merged.encrypted_api_integrations || merged.api_integrations;
    merged.api_integrations = processApiIntegrationsOnRead(encryptedIntegrations);
    if (merged.encrypted_api_integrations) merged.encrypted_api_integrations = undefined;
    return res.json({ success: true, settings: snakeToCamelRecord(merged) });
  }

  // Platform-wide global_settings update (SuperAdmin on admin subdomain)
  if (updates.session_timeout !== undefined) {
    const parsed = Math.round(Number(updates.session_timeout));
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 43200) {
      return res.status(400).json({ error: 'sessionTimeout must be between 0 and 43200 minutes' });
    }
    updates.session_timeout = parsed;
  }
  if (updates.api_integrations) {
    try {
      const encrypted = processApiIntegrationsOnWrite(updates.api_integrations);
      updates.encrypted_api_integrations = encrypted;
      updates.api_integrations = [];
    } catch (e) { console.error('[CRYPTO] Failed to encrypt API integrations on write:', e); }
  }
  const { data: existing } = await supabaseAdmin.from('global_settings').select('id').maybeSingle();
  if (existing) {
    const { data, error } = await supabaseAdmin.from('global_settings').update({
      ...updates, updated_at: new Date().toISOString(), updated_by: req.user!.id
    }).eq('id', existing.id).select().single();
    if (error) return res.status(500).json({ error: error.message });
    invalidateGlobalSettingsCache();
    invalidateTenantSessionSettingsCache();
    await writeAuditEvent({ req, user: req.user!, action: 'settings.updated', entityType: 'GlobalSettings', entityId: existing.id, module: 'admin', details: { updates: Object.keys(updates) } });
    return res.json({ success: true, settings: data ? snakeToCamelRecord(data) : {} });
  } else {
    const newId = crypto.randomUUID();
    const { data, error } = await supabaseAdmin.from('global_settings').insert({
      id: newId, ...updates, created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(), created_by: req.user!.id, updated_by: req.user!.id
    }).select().single();
    if (error) return res.status(500).json({ error: error.message });
    invalidateGlobalSettingsCache();
    await writeAuditEvent({ req, user: req.user!, action: 'settings.created', entityType: 'GlobalSettings', entityId: newId, module: 'admin', details: { updates: Object.keys(updates) } });
    return res.json({ success: true, settings: data ? snakeToCamelRecord(data) : {} });
  }
});

// ── Pending Admin Changes — Executive Governance Approval Queue ──

router.get('/pending-changes', authenticate, requirePermission('settings:update'), async (_req, res) => {
  if (hasSupabaseAdminConfig && supabaseAdmin) {
    let { data, error } = await supabaseAdmin.from('pending_admin_changes').select('*').order('submitted_at', { ascending: false });
    if (error && error.code === '42P01') {
      await ensurePendingAdminChangesTable();
      const result = await supabaseAdmin.from('pending_admin_changes').select('*').order('submitted_at', { ascending: false });
      data = result.data; error = result.error;
    }
    if (error) return res.status(500).json({ error: error.message });
    const mapped = (data || []).map((r: any) => ({
      id: r.id, title: r.title, description: r.description,
      changeType: r.change_type, submittedAt: r.submitted_at,
      submittedBy: r.submitted_by, status: r.status, payload: r.payload,
    }));
    return res.json({ changes: mapped });
  }
  return res.status(503).json({ error: 'Database not configured' });
});

router.post('/pending-changes', authenticate, async (req, res) => {
  const body = req.body || {};
  if (!body.id || !body.title || !body.changeType || !body.payload) {
    return res.status(400).json({ error: 'id, title, changeType, and payload are required' });
  }
  if (hasSupabaseAdminConfig && supabaseAdmin) {
    const row = {
      id: body.id, title: body.title, description: body.description || '',
      change_type: body.changeType, submitted_at: body.submittedAt || new Date().toISOString(),
      submitted_by: body.submittedBy || req.user!.name || req.user!.email,
      status: 'Pending', payload: body.payload,
    };
    let result = await supabaseAdmin.from('pending_admin_changes').insert(row);
    if (result.error && result.error.code === '42P01') {
      await ensurePendingAdminChangesTable();
      result = await supabaseAdmin.from('pending_admin_changes').insert(row);
    }
    if (result.error) return res.status(500).json({ error: result.error.message });
    return res.json({ success: true });
  }
  return res.status(503).json({ error: 'Database not configured' });
});

router.patch('/pending-changes/:id', authenticate, requirePermission('settings:update'), async (req, res) => {
  const changeId = req.params.id;
  const { status } = req.body || {};
  if (status !== 'Approved' && status !== 'Declined') {
    return res.status(400).json({ error: 'status must be Approved or Declined' });
  }
  if (hasSupabaseAdminConfig && supabaseAdmin) {
    let result = await supabaseAdmin.from('pending_admin_changes').update({ status }).eq('id', changeId);
    if (result.error && result.error.code === '42P01') {
      await ensurePendingAdminChangesTable();
      result = await supabaseAdmin.from('pending_admin_changes').update({ status }).eq('id', changeId);
    }
    if (result.error) return res.status(500).json({ error: result.error.message });
    await writeAuditEvent({ req, user: req.user, action: `admin_change.${status.toLowerCase()}`, module: 'governance', details: { changeId, status } });
    return res.json({ success: true });
  }
  return res.status(503).json({ error: 'Database not configured' });
});

// ── Backups ──────────────────────────────────────────────────────

router.get('/backups', authenticate, requirePermission('settings:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const status = req.query.status as string;
  let query = supabaseAdmin.from('backup_jobs').select('*').order('initiated_at', { ascending: false }).limit(50);
  if (status) query = query.eq('status', status);
  const { data, error } = await query;
  if (error) return res.status(500).json({ error: error.message });
  return res.json({ backups: data || [] });
});

router.post('/backups/create', authenticate, requirePermission('settings:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { backupType, storageLocation, metadata } = req.body;
  if (!backupType) return res.status(400).json({ error: 'backupType is required' });
  const { data, error } = await supabaseAdmin.rpc('create_backup_job', {
    p_backup_type: backupType, p_storage_location: storageLocation || 'supabase',
    p_initiated_by: null,
    p_metadata: { ...(metadata || {}), requestedBy: req.user?.id || null, requestedByName: (req.user as any)?.name || null }
  });
  if (error) return res.status(500).json({ error: error.message });
  await writeAuditEvent({ req, user: req.user!, action: 'backup.created', entityType: 'BackupJob', entityId: data, module: 'admin', details: { backupType, storageLocation } });
  processBackupJob(data).catch(e => console.error('[BackupWorker] immediate run failed:', e?.message));
  return res.json({ success: true, backupId: data });
});

router.get('/backups/:id/download', authenticate, requirePermission('settings:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { data: job, error: jobErr } = await supabaseAdmin.from('backup_jobs').select('id, status, storage_path').eq('id', req.params.id).maybeSingle();
  if (jobErr) return res.status(500).json({ error: jobErr.message });
  if (!job) return res.status(404).json({ error: 'Backup job not found' });
  if (job.status !== 'completed' || !job.storage_path) return res.status(400).json({ error: 'Backup is not completed or has no stored artifact' });
  const manifestPath = job.storage_path.endsWith('/') ? job.storage_path + 'manifest.json' : job.storage_path + '/manifest.json';
  const { data: signed, error: signErr } = await supabaseAdmin.storage.from('backups').createSignedUrl(manifestPath, 3600);
  if (signErr || !signed) return res.status(500).json({ error: signErr?.message || 'Failed to create download URL' });
  return res.json({ url: signed.signedUrl, path: manifestPath, expiresIn: 3600 });
});

router.get('/backups/statistics', authenticate, requirePermission('settings:manage'), async (_req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { data, error } = await supabaseAdmin.from('backup_jobs').select('status, backup_size_bytes, initiated_at').order('initiated_at', { ascending: false }).limit(5000);
  if (error) return res.status(500).json({ error: error.message });
  const rows = data || [];
  const completed = rows.filter(r => r.status === 'completed');
  const sizes = completed.map(r => Number(r.backup_size_bytes) || 0);
  const totalSize = sizes.reduce((a, b) => a + b, 0);
  return res.json({ statistics: {
    total_backups: rows.length, successful_backups: completed.length,
    failed_backups: rows.filter(r => r.status === 'failed').length,
    active_backups: rows.filter(r => r.status === 'running' || r.status === 'pending').length,
    total_size_bytes: totalSize, avg_backup_size_bytes: completed.length ? Math.round(totalSize / completed.length) : 0,
    last_backup_time: rows[0]?.initiated_at || null, last_backup_status: rows[0]?.status || null,
  }});
});

router.get('/backups/restorations', authenticate, requirePermission('settings:manage'), async (_req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { data, error } = await supabaseAdmin.from('backup_restorations').select('*, backup_jobs(backup_type, initiated_at)').order('initiated_at', { ascending: false }).limit(50);
  if (error) return res.status(500).json({ error: error.message });
  return res.json({ restorations: data || [] });
});

router.post('/backups/:id/restore', authenticate, requirePermission('settings:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { data: job, error: jobErr } = await supabaseAdmin.from('backup_jobs').select('id, status, backup_type').eq('id', req.params.id).maybeSingle();
  if (jobErr) return res.status(500).json({ error: jobErr.message });
  if (!job) return res.status(404).json({ error: 'Backup job not found' });
  if (job.status !== 'completed') return res.status(400).json({ error: 'Only completed backups can be restored' });
  const { data, error } = await supabaseAdmin.from('backup_restorations').insert({
    backup_job_id: job.id, status: 'pending', initiated_by: null,
    metadata: { requestedBy: req.user?.id || null, backupType: job.backup_type, ...(req.body?.metadata || {}) },
  }).select().single();
  if (error) return res.status(500).json({ error: error.message });
  await writeAuditEvent({ req, user: req.user!, action: 'backup.restore_requested', entityType: 'BackupRestoration', entityId: data.id, module: 'admin', details: { backupJobId: job.id, backupType: job.backup_type } });
  return res.json({ success: true, restoration: data });
});

router.post('/backups/cleanup', authenticate, requirePermission('settings:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { data, error } = await supabaseAdmin.rpc('cleanup_old_backups', { p_retention_days: req.body.retentionDays || 30 });
  if (error) return res.status(500).json({ error: error.message });
  return res.json({ success: true, deletedCount: data });
});

router.get('/backup-schedules', authenticate, requirePermission('settings:manage'), async (_req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { data, error } = await supabaseAdmin.from('backup_schedules').select('*').order('created_at', { ascending: false });
  if (error) return res.status(500).json({ error: error.message });
  return res.json({ schedules: data || [] });
});

router.post('/backup-schedules', authenticate, requirePermission('settings:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { scheduleName, backupType, cronSchedule, retentionDays, storageLocation } = req.body;
  if (!scheduleName || !backupType || !cronSchedule) return res.status(400).json({ error: 'scheduleName, backupType, and cronSchedule are required' });
  const { data, error } = await supabaseAdmin.rpc('create_backup_schedule', {
    p_schedule_name: scheduleName, p_backup_type: backupType, p_cron_schedule: cronSchedule,
    p_retention_days: retentionDays || 30, p_storage_location: storageLocation || 'supabase', p_created_by: null
  });
  if (error) return res.status(500).json({ error: error.message });
  await writeAuditEvent({ req, user: req.user!, action: 'backup_schedule.created', entityType: 'BackupSchedule', entityId: data, module: 'admin', details: { scheduleName, backupType, cronSchedule } });
  return res.json({ success: true, scheduleId: data });
});

router.patch('/backup-schedules/:id', authenticate, requirePermission('settings:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { cronSchedule, retentionDays, storageLocation, isActive } = req.body;
  const updates: any = { updated_at: new Date().toISOString() };
  if (cronSchedule !== undefined) updates.cron_schedule = cronSchedule;
  if (retentionDays !== undefined) updates.retention_days = retentionDays;
  if (storageLocation !== undefined) updates.storage_location = storageLocation;
  if (isActive !== undefined) updates.is_active = isActive;
  const { data, error } = await supabaseAdmin.from('backup_schedules').update(updates).eq('id', req.params.id).select().single();
  if (error) return res.status(500).json({ error: error.message });
  return res.json({ schedule: data });
});

router.delete('/backup-schedules/:id', authenticate, requirePermission('settings:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { error } = await supabaseAdmin.from('backup_schedules').delete().eq('id', req.params.id);
  if (error) return res.status(500).json({ error: error.message });
  return res.json({ success: true });
});

// ── Data Exports ──────────────────────────────────────────────────

const EXPORT_DATASETS: Record<string, { table: string; label: string }> = {
  guests: { table: 'guests', label: 'Guest Profiles' },
  rooms: { table: 'rooms', label: 'Rooms' },
  room_types: { table: 'room_types', label: 'Room Types' },
  reservations: { table: 'reservations', label: 'Reservations' },
  inventory: { table: 'inventory_items', label: 'Inventory Items' },
  folios: { table: 'folios', label: 'Folios' },
  audit_events: { table: 'audit_events', label: 'Audit Events' },
};

router.get('/exports/summary', authenticate, requirePermission('settings:manage'), async (_req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const entries = await Promise.all(Object.entries(EXPORT_DATASETS).map(async ([key, ds]) => {
    try {
      const { count, error } = await supabaseAdmin!.from(ds.table).select('*', { count: 'exact', head: true });
      return [key, { label: ds.label, table: ds.table, count: error ? 0 : (count || 0) }] as const;
    } catch { return [key, { label: ds.label, table: ds.table, count: 0 }] as const; }
  }));
  return res.json({ datasets: Object.fromEntries(entries) });
});

router.get('/exports/:dataset', authenticate, requirePermission('settings:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const ds = EXPORT_DATASETS[req.params.dataset];
  if (!ds) return res.status(404).json({ error: 'Unknown export dataset' });
  const limit = Math.min(Math.max(parseInt(req.query.limit as string) || 5000, 1), 20000);
  const { data, error, count } = await supabaseAdmin.from(ds.table).select('*', { count: 'exact' }).limit(limit);
  if (error) return res.status(500).json({ error: error.message });
  const total = count ?? (data || []).length;
  return res.json({
    dataset: req.params.dataset, label: ds.label, table: ds.table,
    rows: data || [], count: total, returned: (data || []).length,
    truncated: total > (data || []).length, exportedAt: new Date().toISOString(),
  });
});

// ── API Key Management ─────────────────────────────────────────────

router.get('/api-keys', authenticate, requirePermission('settings:manage'), async (_req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { data, error } = await supabaseAdmin.from('api_keys').select('id, key_prefix, name, scopes, rate_limit, created_by, created_at, expires_at, last_used, disabled').order('created_at', { ascending: false });
  if (error) return res.status(500).json({ error: error.message });
  return res.json({ keys: data || [] });
});

router.post('/api-keys', authenticate, requirePermission('settings:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { name, scopes, rateLimit, expiresAt } = req.body;
  if (!name) return res.status(400).json({ error: 'name is required' });
  const rawKey = `seleda_${crypto.randomUUID().replace(/-/g, '')}${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const keyHash = crypto.createHash('sha256').update(rawKey).digest('hex');
  const keyPrefix = rawKey.slice(0, 12);
  const { data, error } = await supabaseAdmin.from('api_keys').insert({
    key_hash: keyHash, key_prefix: keyPrefix, name, scopes: scopes || [],
    rate_limit: rateLimit || 100, created_by: req.user?.id || null, expires_at: expiresAt || null,
  }).select('id, key_prefix, name, scopes, rate_limit, created_at, expires_at, disabled').single();
  if (error) return res.status(500).json({ error: error.message });
  await writeAuditEvent({ req, user: req.user!, action: 'apikey.created', entityType: 'ApiKey', entityId: data.id, module: 'admin' });
  return res.json({ key: data, rawKey });
});

router.patch('/api-keys/:id', authenticate, requirePermission('settings:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { name, scopes, rateLimit, disabled, expiresAt } = req.body;
  const updates: any = {};
  if (name !== undefined) updates.name = name;
  if (scopes !== undefined) updates.scopes = scopes;
  if (rateLimit !== undefined) updates.rate_limit = rateLimit;
  if (disabled !== undefined) updates.disabled = disabled;
  if (expiresAt !== undefined) updates.expires_at = expiresAt;
  const { data, error } = await supabaseAdmin.from('api_keys').update(updates).eq('id', req.params.id).select('id, key_prefix, name, scopes, rate_limit, created_at, expires_at, last_used, disabled').single();
  if (error) return res.status(500).json({ error: error.message });
  await writeAuditEvent({ req, user: req.user!, action: 'apikey.updated', entityType: 'ApiKey', entityId: req.params.id, module: 'admin' });
  return res.json({ key: data });
});

// ── Scheduler ────────────────────────────────────────────────────

router.get('/scheduler/jobs', authenticate, requirePermission('settings:manage'), async (_req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const [jobsRes, runs24h, failed24h] = await Promise.all([
    supabaseAdmin.from('scheduled_jobs').select('*').order('name'),
    supabaseAdmin.from('job_runs').select('*', { count: 'exact', head: true }).gte('created_at', since24h),
    supabaseAdmin.from('job_runs').select('*', { count: 'exact', head: true }).eq('status', 'failed').gte('created_at', since24h),
  ]);
  if (jobsRes.error) return res.status(500).json({ error: jobsRes.error.message });
  const jobs = jobsRes.data || [];
  return res.json({ jobs, stats: {
    total: jobs.length, active: jobs.filter(j => j.enabled).length,
    disabled: jobs.filter(j => !j.enabled).length,
    runs24h: runs24h.count || 0, failed24h: failed24h.count || 0,
  }});
});

router.post('/scheduler/jobs', authenticate, requirePermission('settings:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { name, type, scheduleCron, config, enabled = true } = req.body || {};
  if (!name || !type || !scheduleCron) return res.status(400).json({ error: 'name, type, and scheduleCron are required' });
  if (!cron.validate(String(scheduleCron))) return res.status(400).json({ error: 'Invalid cron expression' });
  const { data, error } = await supabaseAdmin
    .from('scheduled_jobs')
    .insert({ name: String(name).trim(), type: String(type).trim(), schedule_cron: String(scheduleCron).trim(), config: config || {}, enabled: Boolean(enabled) })
    .select()
    .single();
  if (error) return res.status(500).json({ error: error.message });
  await writeAuditEvent({ req, user: req.user!, action: 'job.created', entityType: 'ScheduledJob', entityId: data.id, module: 'admin', details: { name: data.name, type: data.type } });
  return res.status(201).json({ job: data });
});

router.patch('/scheduler/jobs/:id', authenticate, requirePermission('settings:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { name, scheduleCron, config, enabled } = req.body;
  if (scheduleCron !== undefined && !cron.validate(String(scheduleCron))) return res.status(400).json({ error: 'Invalid cron expression' });
  const updates: any = {};
  if (name !== undefined) updates.name = name;
  if (scheduleCron !== undefined) updates.schedule_cron = scheduleCron;
  if (config !== undefined) updates.config = config;
  if (enabled !== undefined) updates.enabled = enabled;
  const { data, error } = await supabaseAdmin.from('scheduled_jobs').update(updates).eq('id', req.params.id).select().single();
  if (error) return res.status(500).json({ error: error.message });
  await writeAuditEvent({ req, user: req.user!, action: 'job.updated', entityType: 'ScheduledJob', entityId: req.params.id, module: 'admin' });
  return res.json({ job: data });
});

router.delete('/scheduler/jobs/:id', authenticate, requirePermission('settings:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { error } = await supabaseAdmin.from('scheduled_jobs').delete().eq('id', req.params.id);
  if (error) return res.status(500).json({ error: error.message });
  await writeAuditEvent({ req, user: req.user!, action: 'job.deleted', entityType: 'ScheduledJob', entityId: req.params.id, module: 'admin' });
  return res.json({ success: true });
});

router.post('/scheduler/jobs/:id/trigger', authenticate, requirePermission('settings:manage'), async (req, res) => {
  try {
    const { triggerJobManually } = require('../scheduler');
    const result = await triggerJobManually(req.params.id);
    await writeAuditEvent({ req, user: req.user!, action: 'job.triggered', entityType: 'ScheduledJob', entityId: req.params.id, module: 'admin' });
    return res.json(result);
  } catch (err: any) { return res.status(500).json({ error: err.message }); }
});

router.get('/scheduler/jobs/:id/runs', authenticate, requirePermission('settings:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { data, error } = await supabaseAdmin.from('job_runs').select('*').eq('job_id', req.params.id).order('created_at', { ascending: false }).limit(50);
  if (error) return res.status(500).json({ error: error.message });
  return res.json({ runs: data || [] });
});

// ── Compliance Center ──────────────────────────────────────────────

router.get('/compliance/consent-logs', authenticate, requirePermission('settings:manage'), async (_req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { data, error } = await supabaseAdmin.from('consent_logs').select('*').order('timestamp', { ascending: false }).limit(100);
  if (error) return res.status(500).json({ error: error.message });
  return res.json({ logs: data || [] });
});

router.get('/compliance/retention-policies', authenticate, requirePermission('settings:manage'), async (_req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { data, error } = await supabaseAdmin.from('data_retention_policies').select('*').order('table_name');
  if (error) return res.status(500).json({ error: error.message });
  return res.json({ policies: data || [] });
});

router.patch('/compliance/retention-policies/:id', authenticate, requirePermission('settings:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { retentionDays, action, enabled } = req.body;
  const updates: any = {};
  if (retentionDays !== undefined) updates.retention_days = retentionDays;
  if (action !== undefined) updates.action = action;
  if (enabled !== undefined) updates.enabled = enabled;
  const { data, error } = await supabaseAdmin.from('data_retention_policies').update(updates).eq('id', req.params.id).select().single();
  if (error) return res.status(500).json({ error: error.message });
  return res.json({ policy: data });
});

router.post('/compliance/pii-export', authenticate, requirePermission('settings:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { targetEntity } = req.body;
  if (!targetEntity) return res.status(400).json({ error: 'targetEntity is required' });
  const [guests, reservations, folios, folioLines] = await Promise.all([
    supabaseAdmin.from('guests').select('*').eq('id', targetEntity).single(),
    supabaseAdmin.from('reservations').select('*').eq('guest_id', targetEntity),
    supabaseAdmin.from('folios').select('*').eq('owner_id', targetEntity),
    supabaseAdmin.from('folio_lines').select('*').eq('reservation_id', targetEntity),
  ]);
  const exportData = { guest: guests.data, reservations: reservations.data, folios: folios.data, folioLines: folioLines.data, exportedAt: new Date().toISOString() };
  await supabaseAdmin.from('pii_export_requests').insert({ requested_by: req.user?.id || null, target_entity: targetEntity, status: 'completed', exported_at: new Date().toISOString() });
  await writeAuditEvent({ req, user: req.user!, action: 'pii.exported', entityType: 'Guest', entityId: targetEntity, module: 'compliance' });
  return res.json({ success: true, data: exportData });
});

router.post('/compliance/pii-erasure', authenticate, requirePermission('settings:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { targetEntity } = req.body;
  if (!targetEntity) return res.status(400).json({ error: 'targetEntity is required' });
  const { error: guestError } = await supabaseAdmin.from('guests').update({
    first_name: '[ANONYMIZED]', last_name: '[ANONYMIZED]', email: null, phone: null, address: null, passport_number: null, nationality: null,
  }).eq('id', targetEntity);
  if (guestError) return res.status(500).json({ error: guestError.message });
  await supabaseAdmin.from('pii_erasure_requests').insert({ requested_by: req.user?.id || null, target_entity: targetEntity, status: 'completed', erased_at: new Date().toISOString() });
  await writeAuditEvent({ req, user: req.user!, action: 'pii.erased', entityType: 'Guest', entityId: targetEntity, module: 'compliance' });
  return res.json({ success: true });
});

router.get('/compliance/requests', authenticate, requirePermission('settings:manage'), async (_req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const [exports, erasures] = await Promise.all([
    supabaseAdmin.from('pii_export_requests').select('*').order('created_at', { ascending: false }).limit(50),
    supabaseAdmin.from('pii_erasure_requests').select('*').order('created_at', { ascending: false }).limit(50),
  ]);
  return res.json({ exports: exports.data || [], erasures: erasures.data || [] });
});

// ── Health Monitoring ──────────────────────────────────────────────

router.get('/health/error-logs', authenticate, requirePermission('settings:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const level = req.query.level as string || 'all';
  let query = supabaseAdmin.from('error_logs').select('*').order('timestamp', { ascending: false }).limit(100);
  if (level !== 'all') query = query.eq('level', level);
  const { data, error } = await query;
  if (error) return res.status(500).json({ error: error.message });
  return res.json({ logs: data || [] });
});

// DB stats: live census of every relation exposed by PostgREST
const DB_STATS_TTL_MS = 10 * 60_000;
const DB_RELATIONS_TTL_MS = 5 * 60_000;
const DB_STATS_DEADLINE_MS = 90_000;
const DB_STATS_CONCURRENCY = 12;
let dbStatsCache: { at: number; payload: any } | null = null;
let dbRelationsCache: { at: number; names: string[] } | null = null;

async function listPublicRelations(): Promise<string[]> {
  const now = Date.now();
  if (dbRelationsCache && now - dbRelationsCache.at < DB_RELATIONS_TTL_MS) return dbRelationsCache.names;
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const specRes = await fetch(`${supabaseUrl}/rest/v1/`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
  });
  if (!specRes.ok) throw new Error(`Schema spec request failed (${specRes.status})`);
  const spec = await specRes.json();
  const names = Object.keys(spec.paths || {})
    .filter(p => !p.startsWith('/rpc/'))
    .map(p => decodeURIComponent(p.slice(1)))
    .filter(Boolean);
  dbRelationsCache = { at: Date.now(), names };
  return names;
}

router.get('/health/db-stats', authenticate, requireSuperAdmin, async (_req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  if (dbStatsCache && Date.now() - dbStatsCache.at < DB_STATS_TTL_MS) return res.json(dbStatsCache.payload);
  try {
    const relations = await listPublicRelations();
    const counts: Record<string, number> = {};
    const deadline = Date.now() + DB_STATS_DEADLINE_MS;
    let cursor = 0;
    await Promise.all(Array.from({ length: DB_STATS_CONCURRENCY }, async () => {
      while (cursor < relations.length && Date.now() < deadline) {
        const name = relations[cursor++];
        try {
          const { count, error } = await supabaseAdmin!.from(name).select('*', { count: 'exact', head: true });
          if (!error) counts[name] = count || 0;
        } catch { /* skip */ }
      }
    }));
    const counted = Object.keys(counts).length;
    const payload = {
      tableCounts: counts, totalTables: relations.length, countedTables: counted,
      partial: counted < relations.length, generatedAt: new Date().toISOString(),
    };
    dbStatsCache = { at: Date.now(), payload };
    return res.json(payload);
  } catch (err: any) { return res.status(500).json({ error: err?.message || 'Failed to load database stats' }); }
});

router.get('/health/job-failures', authenticate, requirePermission('settings:manage'), async (_req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
  const { data, error } = await supabaseAdmin.from('job_runs').select('*, scheduled_jobs(name)').eq('status', 'failed').order('created_at', { ascending: false }).limit(20);
  if (error) return res.status(500).json({ error: error.message });
  return res.json({ failedJobs: data || [] });
});

// ── Password Reset Requests (staff self-service queue) ─────────────
// Staff submit via POST /api/auth/forgot-password; tenant admins review and
// approve here. Approving issues a temporary password with
// force_password_change = true so the staff member must set a real password
// at first login (ForcedPasswordChangeScreen).

// Tenant whose queue the caller may manage: subdomain tenant wins, else the
// caller's active tenant.
function callerTenantId(req: any): string | null {
  return req.tenant?.id || req.user?.activeTenantId || null;
}

// Enrich reset-request rows with requester + resolver user info.
async function enrichResetRequests(rows: any[]) {
  const requests = rows || [];
  const userIds = [...new Set(requests.flatMap((r: any) => [r.user_id, r.resolved_by].filter(Boolean)))];
  const { data: users } = userIds.length
    ? await supabaseAdmin!.from('system_users').select('id, name, email, username, role').in('id', userIds)
    : { data: [] };
  const userById = new Map((users || []).map((u: any) => [u.id, u]));
  return requests.map((r: any) => ({
    ...r,
    user: userById.get(r.user_id) || null,
    resolvedBy: r.resolved_by ? userById.get(r.resolved_by) || null : null,
  }));
}

// Shared approve flow: issue a temporary password (force_password_change),
// dispatch via the configured providers, mark the request fulfilled.
// Returns { ok:false, status, error } on failure or { ok:true, tempPassword, delivery }.
async function approveResetRequest(
  request: any,
  method: string,
  req: any
): Promise<{ ok: boolean; status?: number; error?: string; tempPassword?: string; delivery?: any }> {
  const { data: user } = await supabaseAdmin!
    .from('system_users')
    .select('id, name, email, username, mobile_number, status')
    .eq('id', request.user_id)
    .maybeSingle();
  if (!user) return { ok: false, status: 404, error: 'User not found' };
  if (user.status !== 'Active') {
    return { ok: false, status: 400, error: `Cannot reset password for a ${user.status} account` };
  }

  // Tenant name for the message — request.tenant_id is authoritative since
  // platform approvals happen on the admin subdomain (no req.tenant).
  let tenantName = req.tenant?.name || '';
  if (!tenantName && request.tenant_id) {
    const { data: t } = await supabaseAdmin!
      .from('tenants')
      .select('name')
      .eq('id', request.tenant_id)
      .maybeSingle();
    tenantName = t?.name || '';
  }

  // Temporary password — the user is forced to replace it on first login.
  const tempPassword = `Tmp-${crypto.randomBytes(4).toString('base64url')}`;
  const passwordHash = await bcrypt.hash(tempPassword, 10);
  const { error: updateError } = await supabaseAdmin!
    .from('system_users')
    .update({
      password_hash: passwordHash,
      password_updated_at: new Date().toISOString(),
      force_password_change: true,
      failed_login_count: 0,
      locked_until: null,
      password_reset_token: null,
      password_reset_expires: null,
    })
    .eq('id', user.id);
  if (updateError) return { ok: false, status: 500, error: updateError.message };

  // Dispatch via configured providers. 'manual' skips delivery — the admin
  // copies the returned tempPassword and sends it themselves.
  const delivery: Record<string, any> = { method };
  const message = `Your temporary ${tenantName ? `${tenantName} ` : ''}ERP password is: ${tempPassword}. You will be required to set a new password when you sign in.`;

  if (method === 'email' || method === 'both') {
    if (user.email) {
      delivery.email = await dispatchEmail(
        `Temporary password — ${tenantName || 'ERP'}`,
        `<p>${message}</p><p style="color:#64748b;font-size:12px">If you did not request this, contact your administrator.</p>`,
        [user.email],
        request.tenant_id || req.tenant?.id || null,
      );
    } else {
      delivery.email = { provider: 'none', delivered: 0, failed: 0, reason: 'user has no email' };
    }
  }
  if (method === 'sms' || method === 'both') {
    if (user.mobile_number) {
      delivery.sms = await dispatchSMS(message, [user.mobile_number]);
    } else {
      delivery.sms = { provider: 'none', delivered: 0, failed: 0, reason: 'user has no mobile number' };
    }
  }

  const { error: resolveError } = await supabaseAdmin!
    .from('password_reset_requests')
    .update({
      status: 'fulfilled',
      resolved_at: new Date().toISOString(),
      resolved_by: req.user!.id,
      delivery_method: method,
      delivery_result: delivery,
    })
    .eq('id', request.id);
  if (resolveError) console.error('Failed to mark reset request fulfilled:', resolveError);

  await writeAuditEvent({
    req,
    user: req.user!,
    action: 'password.reset_request_approved',
    entityType: 'password_reset_request',
    entityId: request.id,
    module: 'admin',
    details: { userId: user.id, method, delivery, audience: request.audience || 'tenant' },
  });

  return { ok: true, tempPassword, delivery };
}

// Shared cancel flow.
async function cancelResetRequest(requestId: string, req: any): Promise<{ ok: boolean; status?: number; error?: string }> {
  const { error } = await supabaseAdmin!
    .from('password_reset_requests')
    .update({
      status: 'cancelled',
      resolved_at: new Date().toISOString(),
      resolved_by: req.user!.id,
    })
    .eq('id', requestId);
  if (error) return { ok: false, status: 500, error: error.message };

  await writeAuditEvent({
    req,
    user: req.user!,
    action: 'password.reset_request_cancelled',
    entityType: 'password_reset_request',
    entityId: requestId,
    module: 'admin',
  });
  return { ok: true };
}

function parseDeliveryMethod(body: any): string {
  return ['email', 'sms', 'both', 'manual'].includes(body?.method) ? body.method : 'both';
}

// ── Tenant queue (tenant admins, users:manage) ─────────────────────

router.get('/password-reset-requests', authenticate, requirePermission('users:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const tenantId = callerTenantId(req);
  if (!tenantId) return res.json({ requests: [] });

  try {
    const { data: rows, error } = await supabaseAdmin
      .from('password_reset_requests')
      .select('*')
      .eq('tenant_id', tenantId)
      .eq('audience', 'tenant')
      .order('requested_at', { ascending: false })
      .limit(200);
    if (error) return res.status(500).json({ error: error.message });
    res.json({ requests: await enrichResetRequests(rows || []) });
  } catch (error) {
    console.error('Error listing password reset requests:', error);
    res.status(500).json({ error: 'Failed to load password reset requests' });
  }
});

router.post('/password-reset-requests/:id/approve', authenticate, requirePermission('users:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const tenantId = callerTenantId(req);
  if (!tenantId) return res.status(400).json({ error: 'No tenant context' });

  try {
    const { data: request, error: fetchError } = await supabaseAdmin
      .from('password_reset_requests')
      .select('*')
      .eq('id', req.params.id)
      .eq('tenant_id', tenantId)
      .eq('audience', 'tenant')
      .maybeSingle();
    if (fetchError || !request) return res.status(404).json({ error: 'Request not found' });
    if (request.status !== 'pending') {
      return res.status(409).json({ error: `Request already ${request.status}` });
    }

    const result = await approveResetRequest(request, parseDeliveryMethod(req.body), req);
    if (!result.ok) return res.status(result.status || 500).json({ error: result.error });
    res.json({ success: true, tempPassword: result.tempPassword, delivery: result.delivery });
  } catch (error) {
    console.error('Error approving password reset request:', error);
    res.status(500).json({ error: 'Failed to approve password reset request' });
  }
});

router.post('/password-reset-requests/:id/cancel', authenticate, requirePermission('users:manage'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const tenantId = callerTenantId(req);
  if (!tenantId) return res.status(400).json({ error: 'No tenant context' });

  try {
    const { data: request } = await supabaseAdmin
      .from('password_reset_requests')
      .select('id, status')
      .eq('id', req.params.id)
      .eq('tenant_id', tenantId)
      .eq('audience', 'tenant')
      .maybeSingle();
    if (!request) return res.status(404).json({ error: 'Request not found' });
    if (request.status !== 'pending') {
      return res.status(409).json({ error: `Request already ${request.status}` });
    }

    const result = await cancelResetRequest(request.id, req);
    if (!result.ok) return res.status(result.status || 500).json({ error: result.error });
    res.json({ success: true });
  } catch (error) {
    console.error('Error cancelling password reset request:', error);
    res.status(500).json({ error: 'Failed to cancel password reset request' });
  }
});

// ── Platform queue (platform super-admins on admin.<domain>) ───────
// Admin-role users' reset requests land here — their own tenant admins may
// be the reason they can't sign in.

// The platform queue is cross-tenant: lift the ALS tenant scope installed by
// resolveTenant/authenticate so the supabaseAdmin interceptor doesn't filter
// rows down to the caller's active tenant.
const bypassTenantScope = (_req: any, _res: any, next: any) => {
  const store = getTenantStore();
  if (store) store.scope = null;
  next();
};

router.get('/platform-password-reset-requests', authenticate, requireSuperAdmin, bypassTenantScope, async (_req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }

  try {
    const { data: rows, error } = await supabaseAdmin
      .from('password_reset_requests')
      .select('*')
      .eq('audience', 'platform')
      .order('requested_at', { ascending: false })
      .limit(200);
    if (error) return res.status(500).json({ error: error.message });
    res.json({ requests: await enrichResetRequests(rows || []) });
  } catch (error) {
    console.error('Error listing platform password reset requests:', error);
    res.status(500).json({ error: 'Failed to load password reset requests' });
  }
});

router.post('/platform-password-reset-requests/:id/approve', authenticate, requireSuperAdmin, bypassTenantScope, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }

  try {
    const { data: request, error: fetchError } = await supabaseAdmin
      .from('password_reset_requests')
      .select('*')
      .eq('id', req.params.id)
      .eq('audience', 'platform')
      .maybeSingle();
    if (fetchError || !request) return res.status(404).json({ error: 'Request not found' });
    if (request.status !== 'pending') {
      return res.status(409).json({ error: `Request already ${request.status}` });
    }

    const result = await approveResetRequest(request, parseDeliveryMethod(req.body), req);
    if (!result.ok) return res.status(result.status || 500).json({ error: result.error });
    res.json({ success: true, tempPassword: result.tempPassword, delivery: result.delivery });
  } catch (error) {
    console.error('Error approving platform password reset request:', error);
    res.status(500).json({ error: 'Failed to approve password reset request' });
  }
});

router.post('/platform-password-reset-requests/:id/cancel', authenticate, requireSuperAdmin, bypassTenantScope, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }

  try {
    const { data: request } = await supabaseAdmin
      .from('password_reset_requests')
      .select('id, status')
      .eq('id', req.params.id)
      .eq('audience', 'platform')
      .maybeSingle();
    if (!request) return res.status(404).json({ error: 'Request not found' });
    if (request.status !== 'pending') {
      return res.status(409).json({ error: `Request already ${request.status}` });
    }

    const result = await cancelResetRequest(request.id, req);
    if (!result.ok) return res.status(result.status || 500).json({ error: result.error });
    res.json({ success: true });
  } catch (error) {
    console.error('Error cancelling platform password reset request:', error);
    res.status(500).json({ error: 'Failed to cancel password reset request' });
  }
});

// ── Public Website (www.seledabet.com) Management ───────────────────────
// Super-admins on admin.seledabet.com manage landing page content, pricing,
// contact details, and incoming ERP subscription leads from www.seledabet.com.

router.get('/website/config', authenticate, requireSuperAdmin, async (_req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  try {
    const { data, error } = await supabaseAdmin
      .from('global_settings')
      .select('*')
      .limit(1)
      .maybeSingle();
    if (error) return res.status(500).json({ error: error.message });

    const rawLanding = (data?.landing_config && typeof data.landing_config === 'object')
      ? data.landing_config
      : {};
    const config = mergeLandingConfig({
      ...rawLanding,
      contactEmail: rawLanding.contactEmail || data?.contact_email || undefined,
      contactPhone: rawLanding.contactPhone || data?.contact_phone || undefined,
      contactAddress: rawLanding.contactAddress || data?.custom_hotel_address || undefined,
    });
    res.json({
      config,
      erpName: data?.erp_name || 'SELEDA',
      erpLogo: data?.erp_logo || data?.hotel_logo || '',
      updatedAt: data?.updated_at || null,
    });
  } catch (error) {
    console.error('Error fetching website config:', error);
    res.status(500).json({ error: 'Failed to fetch website configuration' });
  }
});

router.patch('/website/config', authenticate, requireSuperAdmin, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const incoming = req.body?.config ?? req.body;
  if (!incoming || typeof incoming !== 'object') {
    return res.status(400).json({ error: 'config object is required' });
  }

  try {
    const normalized = mergeLandingConfig(incoming);
    const updatePayload: Record<string, any> = {
      landing_config: normalized,
      contact_email: normalized.contactEmail,
      contact_phone: normalized.contactPhone,
      custom_hotel_address: normalized.contactAddress,
      updated_at: new Date().toISOString(),
      updated_by: req.user!.id,
    };

    const { data: existing } = await supabaseAdmin
      .from('global_settings')
      .select('id')
      .limit(1)
      .maybeSingle();

    let result;
    if (existing?.id) {
      result = await supabaseAdmin
        .from('global_settings')
        .update(updatePayload)
        .eq('id', existing.id)
        .select('*')
        .single();
    } else {
      result = await supabaseAdmin
        .from('global_settings')
        .insert({
          id: crypto.randomUUID(),
          ...updatePayload,
          created_at: new Date().toISOString(),
          created_by: req.user!.id,
        })
        .select('*')
        .single();
    }

    if (result.error) {
      return res.status(500).json({
        error: result.error.message.includes('landing_config')
          ? 'Database migration 656_landing_page_config.sql must be applied first.'
          : result.error.message,
      });
    }

    invalidateGlobalSettingsCache();
    await writeAuditEvent({
      req,
      user: req.user!,
      action: 'website.config_updated',
      entityType: 'GlobalSettings',
      entityId: result.data.id,
      module: 'admin',
      details: { planCount: normalized.plans.length, moduleCount: normalized.modules.length },
    });

    res.json({
      success: true,
      config: mergeLandingConfig(result.data.landing_config),
      updatedAt: result.data.updated_at,
    });
  } catch (error) {
    console.error('Error updating website config:', error);
    res.status(500).json({ error: 'Failed to update website configuration' });
  }
});

const LEAD_STAGES = new Set(['Prospect', 'Contacted', 'Qualified', 'Proposal', 'Won', 'Lost']);
const LEAD_PRIORITIES = new Set(['Low', 'Medium', 'High']);

router.get('/website/leads', authenticate, requireSuperAdmin, bypassTenantScope, async (_req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  try {
    const { data, error } = await supabaseAdmin
      .from('sales_leads')
      .select('*')
      .is('tenant_id', null)
      .eq('source', 'Website')
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) return res.status(500).json({ error: error.message });
    res.json({ leads: data || [] });
  } catch (error) {
    console.error('Error fetching website leads:', error);
    res.status(500).json({ error: 'Failed to fetch website subscription leads' });
  }
});

router.patch('/website/leads/:id', authenticate, requireSuperAdmin, bypassTenantScope, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const { id } = req.params;
  const { stage, priority, notes } = req.body || {};
  const updates: Record<string, any> = { updated_at: new Date().toISOString() };

  if (stage !== undefined) {
    if (!LEAD_STAGES.has(stage)) return res.status(400).json({ error: 'Invalid stage' });
    updates.stage = stage;
  }
  if (priority !== undefined) {
    if (!LEAD_PRIORITIES.has(priority)) return res.status(400).json({ error: 'Invalid priority' });
    updates.priority = priority;
  }
  if (notes !== undefined) {
    updates.notes = typeof notes === 'string' ? notes.slice(0, 2000) : null;
  }

  try {
    const { data, error } = await supabaseAdmin
      .from('sales_leads')
      .update(updates)
      .eq('id', id)
      .is('tenant_id', null)
      .eq('source', 'Website')
      .select('*')
      .maybeSingle();
    if (error) return res.status(500).json({ error: error.message });
    if (!data) return res.status(404).json({ error: 'Lead not found' });

    await writeAuditEvent({
      req,
      user: req.user!,
      action: 'website.lead_updated',
      entityType: 'SalesLead',
      entityId: id,
      module: 'admin',
      details: { stage: updates.stage, priority: updates.priority },
    });
    res.json({ lead: data });
  } catch (error) {
    console.error('Error updating website lead:', error);
    res.status(500).json({ error: 'Failed to update lead' });
  }
});

router.delete('/website/leads/:id', authenticate, requireSuperAdmin, bypassTenantScope, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const { id } = req.params;
  try {
    const { error } = await supabaseAdmin
      .from('sales_leads')
      .delete()
      .eq('id', id)
      .is('tenant_id', null)
      .eq('source', 'Website');
    if (error) return res.status(500).json({ error: error.message });

    await writeAuditEvent({
      req,
      user: req.user!,
      action: 'website.lead_deleted',
      entityType: 'SalesLead',
      entityId: id,
      module: 'admin',
    });
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting website lead:', error);
    res.status(500).json({ error: 'Failed to delete lead' });
  }
});

router.post('/website/leads/:id/provision', authenticate, requireSuperAdmin, bypassTenantScope, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    return res.status(503).json({ error: 'Database not configured' });
  }
  const { id } = req.params;
  const { name, code, email, phone } = req.body || {};

  try {
    const { data: lead, error: leadErr } = await supabaseAdmin
      .from('sales_leads')
      .select('*')
      .eq('id', id)
      .is('tenant_id', null)
      .eq('source', 'Website')
      .maybeSingle();
    if (leadErr) return res.status(500).json({ error: leadErr.message });
    if (!lead) return res.status(404).json({ error: 'Lead not found' });

    const tenantName = String(name || lead.company || lead.lead_name || '').trim();
    const rawCode = String(code || '').trim().toLowerCase();
    if (!tenantName || !rawCode) {
      return res.status(400).json({ error: 'Tenant name and subdomain code are required' });
    }
    if (!isValidTenantCode(rawCode)) {
      return res.status(400).json({
        error: 'Invalid tenant code — use lowercase letters, numbers and hyphens only; reserved names like admin/www are not allowed',
      });
    }

    const { data: tenant, error: tenantErr } = await supabaseAdmin
      .from('tenants')
      .insert({
        name: tenantName,
        code: rawCode,
        legal_name: tenantName,
        email: (email ?? lead.contact_email) || null,
        phone: (phone ?? lead.contact_phone) || null,
        status: 'Active',
        settings: {},
      })
      .select()
      .single();

    if (tenantErr) {
      if (tenantErr.code === '23505') {
        return res.status(409).json({ error: 'Subdomain code already exists' });
      }
      return res.status(500).json({ error: tenantErr.message });
    }

    const { data: updatedLead } = await supabaseAdmin
      .from('sales_leads')
      .update({ stage: 'Won', updated_at: new Date().toISOString() })
      .eq('id', id)
      .select('*')
      .single();

    await writeAuditEvent({
      req,
      user: req.user!,
      action: 'website.lead_provisioned',
      entityType: 'tenant',
      entityId: tenant.id,
      module: 'admin',
      details: { leadId: id, name: tenantName, code: rawCode },
    });

    res.status(201).json({ tenant, lead: updatedLead || { ...lead, stage: 'Won' } });
  } catch (error) {
    console.error('Error provisioning tenant from lead:', error);
    res.status(500).json({ error: 'Failed to provision tenant' });
  }
});

// ── Platform Email Management (Super Admin) ─────────────────────────

router.get('/email-config', authenticate, requireSuperAdmin, async (_req, res) => {
  try {
    const { config, source } = await getEffectiveEmailConfig();
    res.json({ config: maskEmailConfig(config, source) });
  } catch (error) {
    console.error('Error fetching email config:', error);
    res.status(500).json({ error: 'Failed to load email configuration' });
  }
});

router.patch('/email-config', authenticate, requireSuperAdmin, async (req, res) => {
  const body = req.body || {};
  const validProviders = ['log', 'smtp', 'resend', 'sendgrid'];
  if (body.provider !== undefined && !validProviders.includes(String(body.provider).toLowerCase())) {
    return res.status(400).json({ error: 'Invalid email provider. Choose log, smtp, resend, or sendgrid.' });
  }
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  for (const field of ['fromEmail', 'replyTo', 'supportEmail'] as const) {
    if (body[field] && !emailRegex.test(String(body[field]).trim())) {
      return res.status(400).json({ error: `Invalid email address in ${field}` });
    }
  }
  if (body.smtpPort !== undefined) {
    const port = Number(body.smtpPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return res.status(400).json({ error: 'SMTP port must be between 1 and 65535' });
    }
  }

  try {
    const { config, persistedToDb } = await saveEmailConfig(
      {
        provider: body.provider ? (String(body.provider).toLowerCase() as any) : undefined,
        fromName: body.fromName,
        fromEmail: body.fromEmail,
        replyTo: body.replyTo,
        supportEmail: body.supportEmail,
        smtpHost: body.smtpHost,
        smtpPort: body.smtpPort !== undefined ? Number(body.smtpPort) : undefined,
        smtpSecure: body.smtpSecure,
        smtpUser: body.smtpUser,
        smtpPass: body.smtpPass,
        resendApiKey: body.resendApiKey,
        sendgridApiKey: body.sendgridApiKey,
      },
      req.user?.id,
    );

    await writeAuditEvent({
      req,
      user: req.user!,
      action: 'email_config.updated',
      entityType: 'GlobalSettings',
      module: 'admin',
      details: { provider: config.provider, persistedToDb },
    });

    res.json({
      success: true,
      config,
      persistedToDb,
      warning: persistedToDb
        ? undefined
        : 'Saved in memory for this server session. Run migration 656_platform_email_config.sql to persist across restarts.',
    });
  } catch (error) {
    console.error('Error saving email config:', error);
    res.status(500).json({ error: 'Failed to save email configuration' });
  }
});

router.post('/email-config/test', authenticate, requireSuperAdmin, async (req, res) => {
  const recipient = String(req.body?.to || req.user?.email || '').trim();
  if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    return res.status(400).json({ error: 'A valid recipient email address is required' });
  }

  try {
    const result = await dispatchEmail(
      'SELEDA ERP — Email Configuration Test',
      `<div style="font-family:sans-serif;padding:16px">
        <h2>SELEDA ERP Email Test</h2>
        <p>This test message confirms that your platform email provider is configured and working.</p>
        <p style="color:#64748b;font-size:12px">Sent at ${new Date().toISOString()}</p>
      </div>`,
      [recipient],
    );

    await writeAuditEvent({
      req,
      user: req.user!,
      action: 'email_config.tested',
      entityType: 'GlobalSettings',
      module: 'admin',
      details: { recipient, provider: result.provider, delivered: result.delivered, failed: result.failed },
    });

    if (result.failed > 0 || result.error) {
      return res.status(422).json({
        success: false,
        provider: result.provider,
        error: result.error || `Failed to send test email via ${result.provider}`,
      });
    }

    res.json({
      success: true,
      provider: result.provider,
      messageId: result.messageId,
      recipient,
    });
  } catch (error: any) {
    console.error('Error testing email config:', error);
    res.status(500).json({ error: error?.message || 'Failed to send test email' });
  }
});

// ── Tenant / Subdomain Admin Email Management ────────────────────────

router.get('/tenant-email-config', authenticate, requirePermission('settings:manage'), async (req, res) => {
  const tenantId = req.tenant?.id || req.user?.activeTenantId;
  if (!tenantId) {
    return res.status(400).json({ error: 'Tenant context is required to manage subdomain email settings' });
  }
  try {
    const config = await getTenantEmailConfigForAdmin(tenantId);
    res.json({ config });
  } catch (error) {
    console.error('Error fetching tenant email config:', error);
    res.status(500).json({ error: 'Failed to load subdomain email configuration' });
  }
});

router.patch('/tenant-email-config', authenticate, requirePermission('settings:manage'), async (req, res) => {
  const tenantId = req.tenant?.id || req.user?.activeTenantId;
  if (!tenantId) {
    return res.status(400).json({ error: 'Tenant context is required to update subdomain email settings' });
  }

  const body = req.body || {};
  const validProviders = ['log', 'smtp', 'resend', 'sendgrid'];
  if (body.provider !== undefined && !validProviders.includes(String(body.provider).toLowerCase())) {
    return res.status(400).json({ error: 'Invalid email provider. Choose log, smtp, resend, or sendgrid.' });
  }
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  for (const field of ['fromEmail', 'replyTo', 'supportEmail'] as const) {
    if (body[field] && !emailRegex.test(String(body[field]).trim())) {
      return res.status(400).json({ error: `Invalid email address in ${field}` });
    }
  }
  if (body.smtpPort !== undefined) {
    const port = Number(body.smtpPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return res.status(400).json({ error: 'SMTP port must be between 1 and 65535' });
    }
  }

  try {
    const config = await saveTenantEmailConfig(tenantId, {
      usePlatformDefault: body.usePlatformDefault,
      provider: body.provider ? (String(body.provider).toLowerCase() as any) : undefined,
      fromName: body.fromName,
      fromEmail: body.fromEmail,
      replyTo: body.replyTo,
      supportEmail: body.supportEmail,
      smtpHost: body.smtpHost,
      smtpPort: body.smtpPort !== undefined ? Number(body.smtpPort) : undefined,
      smtpSecure: body.smtpSecure,
      smtpUser: body.smtpUser,
      smtpPass: body.smtpPass,
      resendApiKey: body.resendApiKey,
      sendgridApiKey: body.sendgridApiKey,
    });

    await writeAuditEvent({
      req,
      user: req.user!,
      action: 'tenant.email_config_updated',
      entityType: 'Tenant',
      entityId: tenantId,
      module: 'admin',
      details: { usePlatformDefault: config.usePlatformDefault, provider: config.provider },
    });

    res.json({ success: true, config });
  } catch (error: any) {
    console.error('Error saving tenant email config:', error);
    res.status(500).json({ error: error?.message || 'Failed to save subdomain email configuration' });
  }
});

router.post('/tenant-email-config/test', authenticate, requirePermission('settings:manage'), async (req, res) => {
  const tenantId = req.tenant?.id || req.user?.activeTenantId;
  if (!tenantId) {
    return res.status(400).json({ error: 'Tenant context is required to test subdomain email settings' });
  }

  const recipient = String(req.body?.to || req.user?.email || '').trim();
  if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    return res.status(400).json({ error: 'A valid recipient email address is required' });
  }

  try {
    const result = await dispatchEmail(
      'SELEDA ERP — Subdomain Email Configuration Test',
      `<div style="font-family:sans-serif;padding:16px">
        <h2>Email Configuration Test</h2>
        <p>This test message confirms that your property email configuration is working.</p>
        <p style="color:#64748b;font-size:12px">Sent at ${new Date().toISOString()}</p>
      </div>`,
      [recipient],
      tenantId,
    );

    await writeAuditEvent({
      req,
      user: req.user!,
      action: 'tenant.email_config_tested',
      entityType: 'Tenant',
      entityId: tenantId,
      module: 'admin',
      details: { recipient, provider: result.provider, delivered: result.delivered, failed: result.failed },
    });

    if (result.failed > 0 || result.error) {
      return res.status(422).json({
        success: false,
        provider: result.provider,
        error: result.error || `Failed to send test email via ${result.provider}`,
      });
    }

    res.json({
      success: true,
      provider: result.provider,
      messageId: result.messageId,
      recipient,
    });
  } catch (error: any) {
    console.error('Error testing tenant email config:', error);
    res.status(500).json({ error: error?.message || 'Failed to send test email' });
  }
});

export default router;
