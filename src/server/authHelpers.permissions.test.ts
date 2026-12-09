import { describe, it, expect } from 'vitest';
import { userCan, extractRolePermissionCodes } from './authHelpers';
import { resolveGuestPortalAccess, buildGuestPortalAccessUpdate } from './services/guestAccessPolicy';
import { hasPermission, canAccessTab } from '../lib/permissions';
import { filterPermissionsByDepartment } from '../components/Shared/PermissionChecklist';
import type { User } from '../types/erp';

const makeUser = (overrides: Partial<User> = {}): User => ({
  id: 'U-test-1',
  name: 'Test User',
  email: 'test@hotel.com',
  role: 'frontoffice',
  roleDescription: 'Front Office',
  avatarInitials: 'TU',
  status: 'Active',
  ...overrides,
});

describe('extractRolePermissionCodes', () => {
  it('extracts codes from normalized role_permissions and legacy JSONB object/array formats', () => {
    expect(
      extractRolePermissionCodes({
        role_permissions: [
          { permissions: { code: 'rates:view' } },
          { permissions: [{ code: 'folio:payment:add' }] },
        ],
        permissions: {
          pos_sales: ['read', 'create'],
          fnb: ['fb:order:create'],
        },
      })
    ).toEqual(
      expect.arrayContaining(['rates:view', 'folio:payment:add', 'pos_sales:read', 'pos_sales:create', 'fb:order:create'])
    );
  });
});

describe('userCan (server-side permission evaluation)', () => {
  it('denies inactive, suspended, locked, and guest users', async () => {
    expect(await userCan(makeUser({ status: 'Suspended' }), 'rates:view')).toBe(false);
    expect(await userCan(makeUser({ status: 'Locked' }), 'rates:view')).toBe(false);
    expect(await userCan(makeUser({ role: 'guest', allowedSettings: { 'rates:view': true } }), 'rates:view')).toBe(false);
  });

  it('allows super-admin unconditionally', async () => {
    expect(await userCan(makeUser({ isSuperAdmin: true, role: 'member' }), 'users:manage')).toBe(true);
  });

  it('enforces explicit per-user deny over role/full-access grants', async () => {
    const restrictedAdmin = makeUser({
      role: 'admin',
      allowedSettings: { 'folio:payment:void': false },
    });
    expect(await userCan(restrictedAdmin, 'folio:payment:void')).toBe(false);
    expect(await userCan(restrictedAdmin, 'voidTransactions')).toBe(false);
    expect(await userCan(restrictedAdmin, 'users:manage')).toBe(true);
  });

  it('honors explicit per-user allow in permissionMatrix and allowedSettings', async () => {
    const staff = makeUser({
      role: 'member',
      permissionMatrix: { 'rates:update': true },
    });
    expect(await userCan(staff, 'rates:update')).toBe(true);
  });

  it('enforces department and recordOwnerId context constraints on custom/non-admin users', async () => {
    const deptUser = makeUser({
      role: 'frontoffice',
      department: 'frontoffice',
      allowedSettings: { 'reservation:update': true },
    });
    expect(await userCan(deptUser, 'reservation:update', { department: 'housekeeping' })).toBe(false);
    expect(await userCan(deptUser, 'reservation:update', { department: 'frontoffice' })).toBe(true);
    expect(await userCan(deptUser, 'reservation:update', { recordOwnerId: 'U-other' })).toBe(false);
    expect(await userCan(deptUser, 'reservation:update', { recordOwnerId: 'U-test-1' })).toBe(true);
  });

  it('resolves sales:write for sales/operations base roles and moduleAccess edit grants while blocking read-only and explicit denies', async () => {
    expect(await userCan(makeUser({ role: 'sales' }), 'sales:write')).toBe(true);
    expect(await userCan(makeUser({ role: 'operations' }), 'sales:write')).toBe(true);
    expect(await userCan(makeUser({ role: 'sales', allowedSettings: { 'sales:write': false } }), 'sales:write')).toBe(false);
    expect(await userCan(makeUser({ role: 'sales', moduleAccess: { sales_reputation: { read: true, edit: false } } }), 'sales:write')).toBe(false);

    const customWriter = makeUser({
      role: 'custom',
      customRoleId: 'ROLE-sales-editor',
      moduleAccess: { sales_reputation: { read: true, edit: true } },
    });
    expect(await userCan(customWriter, 'sales:write')).toBe(true);
    expect(await userCan(makeUser({ role: 'frontoffice', moduleAccess: { sales_reputation: { read: true, edit: false } } }), 'sales:write')).toBe(false);
  });
});

describe('client permissions.ts (hasPermission & canAccessTab)', () => {
  it('blocks Suspended, Locked, and guest users', () => {
    expect(hasPermission(makeUser({ status: 'Suspended', role: 'admin' }), 'manageUserAccounts')).toBe(false);
    expect(hasPermission(makeUser({ status: 'Locked', role: 'admin' }), 'manageUserAccounts')).toBe(false);
    expect(canAccessTab(makeUser({ role: 'guest', allowedTabs: ['frontoffice'] }), 'frontoffice')).toBe(false);
  });

  it('prioritizes customRoleId allowedTabs even when base role was a different department', () => {
    const reassigned = makeUser({
      role: 'frontoffice',
      customRoleId: 'ROLE-hk-custom',
      allowedTabs: ['housekeeping', 'settings'],
    });
    expect(canAccessTab(reassigned, 'housekeeping')).toBe(true);
    expect(canAccessTab(reassigned, 'frontoffice')).toBe(false);
  });

  it('honors explicit user-level denies and rbacPermissionCodes in hasPermission', () => {
    const u = makeUser({
      role: 'finance',
      allowedSettings: { voidTransactions: false },
      rbacPermissionCodes: ['rates:view', 'exec:view'],
    });
    expect(hasPermission(u, 'voidTransactions')).toBe(false);
    expect(hasPermission(u, 'exec:view')).toBe(true);
  });
});

describe('guestAccessPolicy (non-system guest portal permissions)', () => {
  it('defaults to enabled with all capabilities allowed', () => {
    const policy = resolveGuestPortalAccess(null);
    expect(policy.enabled).toBe(true);
    expect(policy.permissions.digitalKey).toBe(true);
    expect(policy.permissions.roomService).toBe(true);
  });

  it('persists suspension and granular capability restrictions without clobbering existing preferences', () => {
    const updated = buildGuestPortalAccessUpdate(
      { bedType: 'King', dietary: 'Vegan' },
      {
        enabled: true,
        permissions: { digitalKey: false, billingPayments: false },
      },
      'admin@hotel.com'
    );
    expect(updated.bedType).toBe('King');
    expect(updated.dietary).toBe('Vegan');
    const resolved = resolveGuestPortalAccess(updated);
    expect(resolved.enabled).toBe(true);
    expect(resolved.permissions.digitalKey).toBe(false);
    expect(resolved.permissions.billingPayments).toBe(false);
    expect(resolved.permissions.roomService).toBe(true);
    expect(resolved.updatedBy).toBe('admin@hotel.com');
  });
});

describe('filterPermissionsByDepartment', () => {
  const samplePerms = [
    { id: '1', code: 'fb:order:create', module: 'fnb' },
    { id: '2', code: 'pos:transaction', module: 'pos' },
    { id: '3', code: 'exec:view', module: 'executive' },
    { id: '4', code: 'spa:booking:manage', module: 'spa-wellness' },
    { id: '5', code: 'hk:supervisor:manage', module: 'housekeeping' },
  ];

  it('includes fnb and pos permissions under the fnb department', () => {
    const res = filterPermissionsByDepartment(samplePerms, 'fnb', null).map(p => p.code);
    expect(res).toEqual(['fb:order:create', 'pos:transaction']);
  });

  it('includes executive, spa, and housekeeping permissions under their respective departments', () => {
    expect(filterPermissionsByDepartment(samplePerms, 'executive', null).map(p => p.code)).toEqual(['exec:view']);
    expect(filterPermissionsByDepartment(samplePerms, 'spa-wellness', null).map(p => p.code)).toEqual(['spa:booking:manage']);
    expect(filterPermissionsByDepartment(samplePerms, 'housekeeping', null).map(p => p.code)).toEqual(['hk:supervisor:manage']);
  });
});
