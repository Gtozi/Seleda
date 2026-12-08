/**
 * Guest Portal Access Policy (Non-System User Permissions)
 *
 * Guests are non-system users (stored in `guests`, authenticated via `guest_sessions`
 * or reservation bearer credentials). Their portal access state and granular
 * capability flags are persisted in `guests.preferences.portalAccess`.
 */

export const GUEST_CAPABILITIES = [
  'digitalCheckIn',
  'digitalKey',
  'roomService',
  'restaurantBooking',
  'spaBooking',
  'conciergeRequests',
  'transportRequests',
  'billingPayments',
  'modifyReservations',
  'messaging',
] as const;

export type GuestCapability = (typeof GUEST_CAPABILITIES)[number];

export const GUEST_CAPABILITY_META: Array<{
  key: GuestCapability;
  label: string;
  description: string;
}> = [
  { key: 'digitalCheckIn', label: 'Digital Check-In', description: 'Pre-arrival registration and online check-in wizard' },
  { key: 'digitalKey', label: 'Digital Room Key', description: 'Issue, share, and manage mobile room keys' },
  { key: 'roomService', label: 'Room Service Orders', description: 'Place and cancel in-room dining orders charged to folio' },
  { key: 'restaurantBooking', label: 'Restaurant Reservations', description: 'Book and cancel hotel restaurant tables' },
  { key: 'spaBooking', label: 'Spa & Wellness Bookings', description: 'Schedule, reschedule, or join spa waitlists' },
  { key: 'conciergeRequests', label: 'Concierge, HK & Maintenance', description: 'Submit concierge, housekeeping, and maintenance requests' },
  { key: 'transportRequests', label: 'Transportation & Shuttles', description: 'Book airport transfers and shuttle trips' },
  { key: 'billingPayments', label: 'Folio & Self-Declared Payments', description: 'View folio statement, wallet methods, and record payments' },
  { key: 'modifyReservations', label: 'Modify / Cancel Stays', description: 'Adjust dates or cancel eligible reservations' },
  { key: 'messaging', label: 'Guest Messaging', description: 'Send direct messages to concierge and front desk' },
];

export interface GuestPortalAccessPolicy {
  enabled: boolean;
  blockedReason: string | null;
  permissions: Record<GuestCapability, boolean>;
  updatedAt: string | null;
  updatedBy: string | null;
}

export const DEFAULT_GUEST_CAPABILITIES: Record<GuestCapability, boolean> = {
  digitalCheckIn: true,
  digitalKey: true,
  roomService: true,
  restaurantBooking: true,
  spaBooking: true,
  conciergeRequests: true,
  transportRequests: true,
  billingPayments: true,
  modifyReservations: true,
  messaging: true,
};

export function resolveGuestPortalAccess(preferences: any): GuestPortalAccessPolicy {
  const prefs = preferences && typeof preferences === 'object' && !Array.isArray(preferences) ? preferences : {};
  const raw = prefs.portalAccess && typeof prefs.portalAccess === 'object' && !Array.isArray(prefs.portalAccess)
    ? prefs.portalAccess
    : {};
  const rawPerms = raw.permissions && typeof raw.permissions === 'object' && !Array.isArray(raw.permissions)
    ? raw.permissions
    : {};

  const permissions = { ...DEFAULT_GUEST_CAPABILITIES };
  for (const cap of GUEST_CAPABILITIES) {
    if (typeof rawPerms[cap] === 'boolean') {
      permissions[cap] = rawPerms[cap];
    }
  }

  return {
    enabled: raw.enabled !== false,
    blockedReason: typeof raw.blockedReason === 'string' && raw.blockedReason.trim() ? raw.blockedReason.trim() : null,
    permissions,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : null,
  };
}

export function buildGuestPortalAccessUpdate(
  existingPreferences: any,
  patch: {
    enabled?: boolean;
    blockedReason?: string | null;
    permissions?: Partial<Record<GuestCapability, boolean>>;
  },
  actorLabel?: string | null
): Record<string, any> {
  const basePrefs = existingPreferences && typeof existingPreferences === 'object' && !Array.isArray(existingPreferences)
    ? { ...existingPreferences }
    : {};
  const current = resolveGuestPortalAccess(basePrefs);

  const nextPermissions = { ...current.permissions };
  if (patch.permissions && typeof patch.permissions === 'object') {
    for (const cap of GUEST_CAPABILITIES) {
      if (typeof patch.permissions[cap] === 'boolean') {
        nextPermissions[cap] = patch.permissions[cap] as boolean;
      }
    }
  }

  const nextPolicy: GuestPortalAccessPolicy = {
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled,
    blockedReason: patch.blockedReason !== undefined
      ? (typeof patch.blockedReason === 'string' && patch.blockedReason.trim() ? patch.blockedReason.trim() : null)
      : current.blockedReason,
    permissions: nextPermissions,
    updatedAt: new Date().toISOString(),
    updatedBy: actorLabel || current.updatedBy,
  };

  return {
    ...basePrefs,
    portalAccess: nextPolicy,
  };
}
