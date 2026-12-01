/**
 * Demo-mode fixture data — DB-shaped (snake_case) rows served entirely
 * client-side while `seleda-demo-mode` is active. Nothing here touches
 * Supabase or the ERP API; it exists so the interactive demo feels like a
 * real hotel instead of a wall of empty states.
 */

const iso = (offsetDays: number): string => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
};

const ts = (offsetDays: number, hour = 10): string => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  d.setHours(hour, 15, 0, 0);
  return d.toISOString();
};

// ── Rooms ────────────────────────────────────────────────────────────────

export const DEMO_ROOMS: Record<string, any>[] = [
  { id: 'room-101', number: '101', type: 'Standard', type_name: 'Standard Room', floor: 1, status: 'Occupied Clean', rate: 89, features: ['WiFi', 'Smart TV', 'Air Conditioning'], room_type_id: 'rt-standard' },
  { id: 'room-102', number: '102', type: 'Standard', type_name: 'Standard Room', floor: 1, status: 'Vacant Clean', rate: 89, features: ['WiFi', 'Smart TV', 'Air Conditioning'], room_type_id: 'rt-standard' },
  { id: 'room-103', number: '103', type: 'Standard', type_name: 'Standard Room', floor: 1, status: 'Vacant Clean', rate: 89, features: ['WiFi', 'Smart TV', 'Air Conditioning'], room_type_id: 'rt-standard' },
  { id: 'room-104', number: '104', type: 'Standard', type_name: 'Standard Room', floor: 1, status: 'Inspected', rate: 89, features: ['WiFi', 'Smart TV', 'Air Conditioning'], room_type_id: 'rt-standard' },
  { id: 'room-201', number: '201', type: 'Deluxe', type_name: 'Deluxe Room', floor: 2, status: 'Occupied Clean', rate: 159, features: ['WiFi', 'Smart TV', 'City View', 'Mini Bar'], room_type_id: 'rt-deluxe' },
  { id: 'room-202', number: '202', type: 'Deluxe', type_name: 'Deluxe Room', floor: 2, status: 'Dirty', rate: 159, features: ['WiFi', 'Smart TV', 'City View', 'Mini Bar'], room_type_id: 'rt-deluxe' },
  { id: 'room-203', number: '203', type: 'Deluxe', type_name: 'Deluxe Room', floor: 2, status: 'Vacant Clean', rate: 159, features: ['WiFi', 'Smart TV', 'City View', 'Mini Bar'], room_type_id: 'rt-deluxe' },
  { id: 'room-204', number: '204', type: 'Deluxe', type_name: 'Deluxe Room', floor: 2, status: 'Occupied Clean', rate: 159, features: ['WiFi', 'Smart TV', 'City View', 'Mini Bar'], room_type_id: 'rt-deluxe' },
  { id: 'room-301', number: '301', type: 'Suite', type_name: 'Suite', floor: 3, status: 'Vacant Clean', rate: 259, features: ['WiFi', 'Living Room', 'Jacuzzi', 'Butler Service'], room_type_id: 'rt-suite' },
  { id: 'room-302', number: '302', type: 'Suite', type_name: 'Suite', floor: 3, status: 'Out of Order', rate: 259, features: ['WiFi', 'Living Room', 'Jacuzzi', 'Butler Service'], room_type_id: 'rt-suite' },
  { id: 'room-401', number: '401', type: 'Penthouse', type_name: 'Penthouse Suite', floor: 4, status: 'Vacant Clean', rate: 420, features: ['Panoramic View', 'Private Terrace', 'Butler Service'], room_type_id: 'rt-penthouse' },
];

// ── Guests ───────────────────────────────────────────────────────────────

export const DEMO_GUESTS: Record<string, any>[] = [
  { id: 'guest-1', name: 'Alemayehu Bekele', last_name: 'Bekele', email: 'alemayehu.b@gmail.com', phone: '+251 911 234 567', status: 'VIP', loyalty_points: 2450, total_spend: 18400, nationality: 'Ethiopian', passport_number: 'EP0001234', date_of_birth: '1985-04-12', special_requests: 'High floor, extra pillows', notes: 'Repeat guest — prefers quiet rooms' },
  { id: 'guest-2', name: 'Sara Mohammed', last_name: 'Mohammed', email: 'sara.m@outlook.com', phone: '+251 922 345 678', status: 'Regular', loyalty_points: 320, total_spend: 2100, nationality: 'Ethiopian', passport_number: 'EP0005678' },
  { id: 'guest-3', name: 'John Carter', last_name: 'Carter', email: 'jcarter@techcorp.com', phone: '+1 415 555 0132', status: 'Corporate', loyalty_points: 890, total_spend: 9600, nationality: 'American', passport_number: 'US9988776', tin: '12-3456789' },
  { id: 'guest-4', name: 'Hanna Tesfaye', last_name: 'Tesfaye', email: 'hanna.t@gmail.com', phone: '+251 933 456 789', status: 'Regular', loyalty_points: 150, total_spend: 980, nationality: 'Ethiopian' },
  { id: 'guest-5', name: 'David Osei', last_name: 'Osei', email: 'dosei@ghanaair.com', phone: '+233 24 555 0199', status: 'Regular', loyalty_points: 60, total_spend: 1450, nationality: 'Ghanaian', passport_number: 'GH4455667' },
  { id: 'guest-6', name: 'Meron Girma', last_name: 'Girma', email: 'meron.girma@yahoo.com', phone: '+251 944 567 890', status: 'Regular', loyalty_points: 410, total_spend: 3200, nationality: 'Ethiopian' },
  { id: 'guest-7', name: 'Lena Fischer', last_name: 'Fischer', email: 'lena.fischer@web.de', phone: '+49 151 2345 6789', status: 'VIP', loyalty_points: 1780, total_spend: 15200, nationality: 'German', passport_number: 'DE1122334', special_requests: 'Allergic to feathers — hypoallergenic pillows' },
  { id: 'guest-8', name: 'Samuel Haile', last_name: 'Haile', email: 'sam.haile@gmail.com', phone: '+251 955 678 901', status: 'Regular', loyalty_points: 90, total_spend: 760, nationality: 'Ethiopian' },
];

// ── Reservations (DB-shaped rows for the `reservations` table) ────────────

export const DEMO_RESERVATIONS: Record<string, any>[] = [
  { id: 'RES-1001', guest_id: 'guest-1', guest_name: 'Alemayehu Bekele', guest_email: 'alemayehu.b@gmail.com', guest_phone: '+251 911 234 567', guest_status: 'VIP', room_type: 'Deluxe Room', room_type_id: 'rt-deluxe', room_number: '201', check_in_date: iso(-1), check_out_date: iso(2), adults: 2, children: 0, status: 'CheckedIn', rate: 159, total_amount: 477, channel: 'Direct Website', payment_status: 'Paid', is_deposit_paid: true, deposit_amount: 100, created_at: ts(-30) },
  { id: 'RES-1002', guest_id: 'guest-2', guest_name: 'Sara Mohammed', guest_email: 'sara.m@outlook.com', guest_phone: '+251 922 345 678', guest_status: 'Regular', room_type: 'Standard Room', room_type_id: 'rt-standard', room_number: '102', check_in_date: iso(0), check_out_date: iso(3), adults: 1, children: 0, status: 'Confirmed', rate: 89, total_amount: 267, channel: 'Booking.com', payment_status: 'Paid', is_deposit_paid: true, deposit_amount: 50, created_at: ts(-12) },
  { id: 'RES-1003', guest_id: 'guest-3', guest_name: 'John Carter', guest_email: 'jcarter@techcorp.com', guest_phone: '+1 415 555 0132', guest_status: 'Corporate', room_type: 'Suite', room_type_id: 'rt-suite', room_number: '301', check_in_date: iso(-2), check_out_date: iso(1), adults: 1, children: 0, status: 'CheckedIn', rate: 259, total_amount: 777, channel: 'Corporate Account', payment_status: 'Partial', is_deposit_paid: true, deposit_amount: 200, corporate_account_id: 'corp-1', created_at: ts(-45) },
  { id: 'RES-1004', guest_id: 'guest-4', guest_name: 'Hanna Tesfaye', guest_email: 'hanna.t@gmail.com', guest_phone: '+251 933 456 789', guest_status: 'Regular', room_type: 'Standard Room', room_type_id: 'rt-standard', check_in_date: iso(5), check_out_date: iso(8), adults: 2, children: 1, status: 'Reserved', rate: 89, total_amount: 267, channel: 'Direct Website', payment_status: 'Unpaid', is_deposit_paid: false, created_at: ts(-3) },
  { id: 'RES-1005', guest_id: 'guest-5', guest_name: 'David Osei', guest_email: 'dosei@ghanaair.com', guest_phone: '+233 24 555 0199', guest_status: 'Regular', room_type: 'Deluxe Room', room_type_id: 'rt-deluxe', check_in_date: iso(1), check_out_date: iso(4), adults: 2, children: 0, status: 'Confirmed', rate: 159, total_amount: 477, channel: 'Expedia', payment_status: 'Paid', is_deposit_paid: true, deposit_amount: 80, created_at: ts(-8) },
  { id: 'RES-1006', guest_id: 'guest-6', guest_name: 'Meron Girma', guest_email: 'meron.girma@yahoo.com', guest_phone: '+251 944 567 890', guest_status: 'Regular', room_type: 'Suite', room_type_id: 'rt-suite', check_in_date: iso(10), check_out_date: iso(14), adults: 2, children: 2, status: 'Pending', rate: 259, total_amount: 1036, channel: 'Direct Website', payment_status: 'Unpaid', is_deposit_paid: false, notes: 'Anniversary stay — arrange flowers', created_at: ts(-1) },
  { id: 'RES-1007', guest_id: 'guest-7', guest_name: 'Lena Fischer', guest_email: 'lena.fischer@web.de', guest_phone: '+49 151 2345 6789', guest_status: 'VIP', room_type: 'Penthouse', room_type_id: 'rt-penthouse', check_in_date: iso(7), check_out_date: iso(12), adults: 2, children: 0, status: 'Reserved', rate: 420, total_amount: 2100, channel: 'Direct Website', payment_status: 'Partial', is_deposit_paid: true, deposit_amount: 500, created_at: ts(-15) },
  { id: 'RES-1008', guest_id: 'guest-8', guest_name: 'Samuel Haile', guest_email: 'sam.haile@gmail.com', guest_phone: '+251 955 678 901', guest_status: 'Regular', room_type: 'Standard Room', room_type_id: 'rt-standard', room_number: '103', check_in_date: iso(-3), check_out_date: iso(-1), adults: 1, children: 0, status: 'CheckedOut', rate: 89, total_amount: 178, channel: 'Walk-in', payment_status: 'Paid', is_deposit_paid: true, deposit_amount: 89, created_at: ts(-20) },
];

// ── Room types (DB-shaped for `room_types` table / supabase.from reads) ──

export const DEMO_ROOM_TYPES: Record<string, any>[] = [
  { id: 'rt-standard', name: 'Standard Room', description: 'Comfortable single/double room perfect for business travelers.', base_price: 89, max_occupancy: 2, bed_configuration: '1 Queen Bed', room_size_sqm: 26, amenities: ['Free WiFi', 'Smart TV', 'Air Conditioning', 'Coffee Maker'], image_url_1: '', image_url_2: '', image_url_3: '', is_active: true, display_order: 1, created_at: ts(-365), updated_at: ts(-365) },
  { id: 'rt-double', name: 'Double Room', description: 'Spacious double room ideal for couples or friends.', base_price: 129, max_occupancy: 2, bed_configuration: '1 King Bed or 2 Queen Beds', room_size_sqm: 33, amenities: ['Free WiFi', 'Smart TV', 'City View', 'Mini Bar'], image_url_1: '', image_url_2: '', image_url_3: '', is_active: true, display_order: 2, created_at: ts(-365), updated_at: ts(-365) },
  { id: 'rt-deluxe', name: 'Deluxe Room', description: 'Premium deluxe room with enhanced amenities and city views.', base_price: 159, max_occupancy: 2, bed_configuration: '1 King Bed', room_size_sqm: 38, amenities: ['Free WiFi', 'Smart TV', 'City View', 'Mini Bar', 'Rain Shower'], image_url_1: '', image_url_2: '', image_url_3: '', is_active: true, display_order: 3, created_at: ts(-365), updated_at: ts(-365) },
  { id: 'rt-suite', name: 'Suite', description: 'Luxurious suite with separate living area.', base_price: 259, max_occupancy: 3, bed_configuration: '1 King Bed + Sofa Bed', room_size_sqm: 51, amenities: ['Free WiFi', 'Living Room', 'Jacuzzi', 'Butler Service'], image_url_1: '', image_url_2: '', image_url_3: '', is_active: true, display_order: 4, created_at: ts(-365), updated_at: ts(-365) },
  { id: 'rt-penthouse', name: 'Penthouse Suite', description: 'Ultimate luxury with panoramic views and private terrace.', base_price: 420, max_occupancy: 4, bed_configuration: '2 King Beds', room_size_sqm: 111, amenities: ['Panoramic View', 'Private Terrace', 'Butler Service', 'Private Check-in'], image_url_1: '', image_url_2: '', image_url_3: '', is_active: true, display_order: 5, created_at: ts(-365), updated_at: ts(-365) },
];

// ── Rate plans / seasons / packages / group bookings ─────────────────────

export const DEMO_RATE_PLANS: Record<string, any>[] = [
  { id: 'rp-bar', name: 'Best Available Rate', description: 'Flexible rate, free cancellation up to 48h', base_modifier: 1.0, active: true },
  { id: 'rp-advance', name: 'Advance Purchase', description: 'Prepaid non-refundable saver rate', base_modifier: 0.85, active: true },
  { id: 'rp-corporate', name: 'Corporate Rate', description: 'Negotiated rate for partner companies', base_modifier: 0.9, active: true },
];

export const DEMO_SEASONS: Record<string, any>[] = [
  { id: 'season-peak', name: 'Peak Season', start_month: 6, start_day: 1, end_month: 9, end_day: 30, multiplier: 1.4 },
  { id: 'season-low', name: 'Low Season', start_month: 11, start_day: 1, end_month: 2, end_day: 28, multiplier: 0.75 },
];

export const DEMO_PACKAGES: Record<string, any>[] = [
  { id: 'pkg-breakfast', name: 'Breakfast Included', description: 'Daily breakfast buffet for up to 2 guests', price: 15, charge_frequency: 'daily' },
  { id: 'pkg-spa', name: 'Spa & Wellness', description: 'Daily spa credit and wellness access', price: 60, charge_frequency: 'once' },
  { id: 'pkg-romance', name: 'Romance Package', description: 'Champagne, roses and late checkout', price: 120, charge_frequency: 'once' },
];

export const DEMO_GROUP_BOOKINGS: Record<string, any>[] = [
  { id: 'GB-201', group_name: 'TechCorp Sales Summit', contact_name: 'John Carter', contact_email: 'jcarter@techcorp.com', contact_phone: '+1 415 555 0132', room_type_needed: 'Suite', room_count: 12, check_in_date: iso(20), check_out_date: iso(23), discount_percent: 15, status: 'Confirmed' },
];

export const DEMO_YIELD_POLICIES: Record<string, any>[] = [
  { id: 'yp-standard', name: 'Standard', description: 'Default pricing policy', multiplier: 1.0, is_default: true },
  { id: 'yp-high', name: 'High Demand', description: 'Applied during peak occupancy', multiplier: 1.25, is_default: false },
];

export const DEMO_GUEST_SERVICES: Record<string, any>[] = [
  { id: 'svc-airport', name: 'Airport Transfer', description: 'Private pickup/drop-off at Bole Airport', category: 'Transport', price: 35, available: true },
  { id: 'svc-late-checkout', name: 'Late Check-out', description: 'Extend checkout until 2:00 PM', category: 'Room', price: 25, available: true },
  { id: 'svc-spa', name: 'Spa Treatment', description: '60-minute signature massage', category: 'Wellness', price: 55, available: true },
  { id: 'svc-dinner', name: 'In-room Dinner', description: 'Three-course dinner served in room', category: 'Dining', price: 45, available: true },
];

// ── Table registry consumed by the demo supabase mock ────────────────────

// Context fetchers scope rooms/reservations by property_id — tag the demo
// rows with the demo property so eq() filters keep them.
DEMO_ROOMS.forEach((r) => { r.property_id = 'prop-demo-1'; });
DEMO_RESERVATIONS.forEach((r) => { r.property_id = 'prop-demo-1'; });

export const DEMO_TABLES: Record<string, Record<string, any>[]> = {
  rooms: DEMO_ROOMS,
  guests: DEMO_GUESTS,
  reservations: DEMO_RESERVATIONS,
  room_types: DEMO_ROOM_TYPES,
  rate_plans: DEMO_RATE_PLANS,
  seasons: DEMO_SEASONS,
  packages: DEMO_PACKAGES,
  group_bookings: DEMO_GROUP_BOOKINGS,
  yield_policies: DEMO_YIELD_POLICIES,
  guest_services: DEMO_GUEST_SERVICES,
};

// ── API payloads (/api/settings, /api/properties, …) ─────────────────────

/** Snake_case settings row — SystemContext converts to camelCase on ingest. */
export const DEMO_SETTINGS_SNAKE: Record<string, any> = {
  custom_hotel_name: 'SELEDA Demo Grand Hotel',
  custom_hotel_address: 'Bole Road, Addis Ababa, Ethiopia',
  hotel_tin: '0000000000',
  hotel_vat_no: 'VAT-000000',
  exchange_rate: 120,
  tax_percent: 15,
  service_charge_percent: 10,
  cancellation_grace_hours: 48,
  erp_name: 'SELEDA',
  contact_phone: '+251 11 000 0000',
  contact_email: 'demo@seledabet.com',
  public_tagline: 'Interactive product demo',
};

export const DEMO_PROPERTY = {
  id: 'prop-demo-1',
  organization_id: 'org-demo-1',
  property_name: 'SELEDA Demo Grand Hotel',
  property_code: 'SDH',
  property_type: 'Hotel',
  currency_code: 'USD',
  is_active: true,
};

export const DEMO_ORGANIZATION = {
  id: 'org-demo-1',
  org_name: 'SELEDA Demo Group',
  org_code: 'SDG',
};
