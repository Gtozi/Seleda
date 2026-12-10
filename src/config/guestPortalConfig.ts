/**
 * Shared configuration types, defaults, and sanitizer for the Guest Portal.
 * Managed from Admin -> Portals & Features -> Guest Portal Content
 * and served publicly via /api/public/settings (`guestPortalConfig`).
 */

export interface GuestEmergencyContact {
  id: string;
  name: string;
  phone: string;
  description: string;
}

export interface GuestRequestTypeItem {
  id: string;
  name: string;
  iconKey: string;
}

export interface GuestWalletMethodType {
  value: string;
  label: string;
}

export interface GuestFeedbackCategory {
  id: string;
  name: string;
}

export interface GuestPortalConfig {
  welcomeSubtitle: string;
  emergencyDirectory: GuestEmergencyContact[];
  housekeepingTypes: GuestRequestTypeItem[];
  maintenanceTypes: GuestRequestTypeItem[];
  dietaryOptions: string[];
  allergyOptions: string[];
  accessibilityOptions: string[];
  paymentMethods: string[];
  walletMethodTypes: GuestWalletMethodType[];
  feedbackCategories: GuestFeedbackCategory[];
}

export const DEFAULT_GUEST_PORTAL_CONFIG: GuestPortalConfig = {
  welcomeSubtitle: 'Your home away from home',
  emergencyDirectory: [
    { id: 'front_desk', name: 'Front Desk', phone: '0', description: '24/7 reception' },
    { id: 'housekeeping', name: 'Housekeeping', phone: '1', description: 'Room service and cleaning' },
    { id: 'security', name: 'Security', phone: '2', description: 'Emergency security' },
    { id: 'medical', name: 'Medical Emergency', phone: '911', description: 'External emergency services' },
    { id: 'fire', name: 'Fire Department', phone: '939', description: 'Fire emergency services' },
  ],
  housekeepingTypes: [
    { id: 'cleaning', name: 'Room Cleaning', iconKey: 'sparkles' },
    { id: 'towels', name: 'Extra Towels', iconKey: 'bed' },
    { id: 'pillows', name: 'Extra Pillows', iconKey: 'bed' },
    { id: 'cot', name: 'Baby Cot', iconKey: 'bed' },
    { id: 'iron', name: 'Iron & Ironing Board', iconKey: 'sparkles' },
    { id: 'laundry', name: 'Laundry Pickup', iconKey: 'bed' },
    { id: 'turndown', name: 'Turndown Service', iconKey: 'bed' },
    { id: 'other', name: 'Other Request', iconKey: 'sparkles' },
  ],
  maintenanceTypes: [
    { id: 'ac', name: 'Air Conditioning', iconKey: 'thermometer' },
    { id: 'tv', name: 'Television', iconKey: 'tv' },
    { id: 'lighting', name: 'Lighting', iconKey: 'lightbulb' },
    { id: 'plumbing', name: 'Plumbing', iconKey: 'droplets' },
    { id: 'wifi', name: 'Wi-Fi', iconKey: 'wifi' },
    { id: 'safe', name: 'Safe', iconKey: 'lock' },
    { id: 'electrical', name: 'Electrical Problems', iconKey: 'zap' },
    { id: 'furniture', name: 'Furniture Damage', iconKey: 'armchair' },
  ],
  dietaryOptions: ['Vegetarian', 'Vegan', 'Gluten-Free', 'Dairy-Free', 'Kosher', 'Halal'],
  allergyOptions: ['Peanuts', 'Tree Nuts', 'Shellfish', 'Dairy', 'Eggs', 'Soy', 'Wheat'],
  accessibilityOptions: ['Wheelchair Access', 'Hearing Assistance', 'Visual Assistance', 'Service Animal'],
  paymentMethods: ['Cash', 'Credit Card', 'Debit Card', 'Mobile Money', 'Bank Transfer', 'Cheque', 'Voucher'],
  walletMethodTypes: [
    { value: 'CreditCard', label: 'Credit Card' },
    { value: 'DebitCard', label: 'Debit Card' },
    { value: 'MobileWallet', label: 'Mobile Wallet' },
    { value: 'BankTransfer', label: 'Bank Transfer' },
    { value: 'CorporateAccount', label: 'Corporate Account' },
    { value: 'GiftCard', label: 'Gift Card' },
  ],
  feedbackCategories: [
    { id: 'Stay', name: 'Overall Stay' },
    { id: 'Room', name: 'Room Quality' },
    { id: 'Staff', name: 'Staff & Service' },
    { id: 'Food', name: 'Dining & Food' },
    { id: 'Cleanliness', name: 'Cleanliness' },
    { id: 'Facilities', name: 'Facilities' },
  ],
};

const toStr = (v: unknown): string => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());

const cleanStrList = (raw: unknown, fallback: string[]): string[] => {
  if (!Array.isArray(raw)) return fallback;
  const cleaned = raw.map(toStr).filter(Boolean);
  return cleaned.length > 0 ? cleaned : fallback;
};

export function mergeGuestPortalConfig(raw: unknown): GuestPortalConfig {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, any>) : {};

  const emergencyDirectory = Array.isArray(src.emergencyDirectory) && src.emergencyDirectory.length > 0
    ? src.emergencyDirectory
        .map((c: any, i: number) => ({
          id: toStr(c?.id) || `emergency-${i}`,
          name: toStr(c?.name),
          phone: toStr(c?.phone),
          description: toStr(c?.description),
        }))
        .filter((c: GuestEmergencyContact) => c.name && c.phone)
    : DEFAULT_GUEST_PORTAL_CONFIG.emergencyDirectory;

  const housekeepingTypes = Array.isArray(src.housekeepingTypes) && src.housekeepingTypes.length > 0
    ? src.housekeepingTypes
        .map((t: any, i: number) => ({
          id: toStr(t?.id) || `hk-${i}`,
          name: toStr(t?.name),
          iconKey: toStr(t?.iconKey) || 'sparkles',
        }))
        .filter((t: GuestRequestTypeItem) => t.name)
    : DEFAULT_GUEST_PORTAL_CONFIG.housekeepingTypes;

  const maintenanceTypes = Array.isArray(src.maintenanceTypes) && src.maintenanceTypes.length > 0
    ? src.maintenanceTypes
        .map((t: any, i: number) => ({
          id: toStr(t?.id) || `maint-${i}`,
          name: toStr(t?.name),
          iconKey: toStr(t?.iconKey) || 'wrench',
        }))
        .filter((t: GuestRequestTypeItem) => t.name)
    : DEFAULT_GUEST_PORTAL_CONFIG.maintenanceTypes;

  const walletMethodTypes = Array.isArray(src.walletMethodTypes) && src.walletMethodTypes.length > 0
    ? src.walletMethodTypes
        .map((w: any) => ({
          value: toStr(w?.value),
          label: toStr(w?.label) || toStr(w?.value),
        }))
        .filter((w: GuestWalletMethodType) => w.value)
    : DEFAULT_GUEST_PORTAL_CONFIG.walletMethodTypes;

  const feedbackCategories = Array.isArray(src.feedbackCategories) && src.feedbackCategories.length > 0
    ? src.feedbackCategories
        .map((f: any) => ({
          id: toStr(f?.id),
          name: toStr(f?.name) || toStr(f?.id),
        }))
        .filter((f: GuestFeedbackCategory) => f.id)
    : DEFAULT_GUEST_PORTAL_CONFIG.feedbackCategories;

  return {
    welcomeSubtitle: toStr(src.welcomeSubtitle) || DEFAULT_GUEST_PORTAL_CONFIG.welcomeSubtitle,
    emergencyDirectory,
    housekeepingTypes,
    maintenanceTypes,
    dietaryOptions: cleanStrList(src.dietaryOptions, DEFAULT_GUEST_PORTAL_CONFIG.dietaryOptions),
    allergyOptions: cleanStrList(src.allergyOptions, DEFAULT_GUEST_PORTAL_CONFIG.allergyOptions),
    accessibilityOptions: cleanStrList(src.accessibilityOptions, DEFAULT_GUEST_PORTAL_CONFIG.accessibilityOptions),
    paymentMethods: cleanStrList(src.paymentMethods, DEFAULT_GUEST_PORTAL_CONFIG.paymentMethods),
    walletMethodTypes,
    feedbackCategories,
  };
}
