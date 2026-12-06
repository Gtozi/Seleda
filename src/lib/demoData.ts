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

// ── Front Office Extras (Folios, Requests, Notifications, Audit) ─────────

export const DEMO_FOLIOS: Record<string, any>[] = [
  { id: 'FOL-1001', reservation_id: 'RES-1001', guest_id: 'guest-1', guest_name: 'Alemayehu Bekele', room_number: '201', status: 'Open', total_charges: 540, total_payments: 540, balance: 0, currency: 'USD', property_id: 'prop-demo-1', created_at: ts(-1) },
  { id: 'FOL-1003', reservation_id: 'RES-1003', guest_id: 'guest-3', guest_name: 'John Carter', room_number: '301', status: 'Open', total_charges: 845, total_payments: 200, balance: 645, currency: 'USD', property_id: 'prop-demo-1', created_at: ts(-2) },
  { id: 'FOL-1008', reservation_id: 'RES-1008', guest_id: 'guest-8', guest_name: 'Samuel Haile', room_number: '103', status: 'Settled', total_charges: 178, total_payments: 178, balance: 0, currency: 'USD', property_id: 'prop-demo-1', created_at: ts(-3) },
];

export const DEMO_FOLIO_LINES: Record<string, any>[] = [
  { id: 'FL-1', folio_id: 'FOL-1001', reservation_id: 'RES-1001', category: 'Room', description: 'Deluxe Room — Night 1 & 2', amount: 318, tax_amount: 47.7, total_amount: 365.7, posted_at: ts(-1) },
  { id: 'FL-2', folio_id: 'FOL-1001', reservation_id: 'RES-1001', category: 'F&B', description: 'Tibs Special & Tej — Terrace', amount: 42, tax_amount: 6.3, total_amount: 48.3, posted_at: ts(0, 13) },
  { id: 'FL-3', folio_id: 'FOL-1003', reservation_id: 'RES-1003', category: 'Room', description: 'Suite — 3 Nights', amount: 777, tax_amount: 116.55, total_amount: 893.55, posted_at: ts(-2) },
];

export const DEMO_FOLIO_PAYMENTS: Record<string, any>[] = [
  { id: 'FP-1', folio_id: 'FOL-1001', reservation_id: 'RES-1001', method: 'Chapa', reference: 'CHP-884210', amount: 540, status: 'Completed', paid_at: ts(-1) },
  { id: 'FP-2', folio_id: 'FOL-1003', reservation_id: 'RES-1003', method: 'Telebirr', reference: 'TLB-449120', amount: 200, status: 'Completed', paid_at: ts(-2) },
];

export const DEMO_GUEST_REQUESTS: Record<string, any>[] = [
  { id: 'GR-1', reservation_id: 'RES-1001', guest_id: 'guest-1', guest_name: 'Alemayehu Bekele', room_number: '201', request_type: 'Extra Pillows', assigned_department: 'HK', priority: 'High', status: 'Pending', notes: '2 hypoallergenic pillows', property_id: 'prop-demo-1', created_at: ts(0, 9) },
  { id: 'GR-2', reservation_id: 'RES-1003', guest_id: 'guest-3', guest_name: 'John Carter', room_number: '301', request_type: 'Airport Transfer', assigned_department: 'Concierge', priority: 'Medium', status: 'In Progress', notes: 'Bole International pickup at 16:00', property_id: 'prop-demo-1', created_at: ts(0, 8) },
  { id: 'GR-3', reservation_id: 'RES-1001', guest_id: 'guest-1', guest_name: 'Alemayehu Bekele', room_number: '201', request_type: 'Maintenance', assigned_department: 'Engineering', priority: 'Medium', status: 'Open', notes: 'Balcony door latch adjustment', property_id: 'prop-demo-1', created_at: ts(-1, 17) },
];

export const DEMO_GUEST_COMMUNICATIONS: Record<string, any>[] = [
  { id: 'GC-1', reservation_id: 'RES-1001', guest_id: 'guest-1', guest_name: 'Alemayehu Bekele', channel: 'Portal', direction: 'inbound', subject: 'Late Checkout Inquiry', message: 'Can we extend checkout to 2:00 PM on departure day?', status: 'Open', created_at: ts(0, 9) },
  { id: 'GC-2', reservation_id: 'RES-1003', guest_id: 'guest-3', guest_name: 'John Carter', channel: 'Email', direction: 'outbound', subject: 'Welcome to SELEDA Grand', message: 'Your Suite 301 is ready and airport transfer is confirmed.', status: 'Replied', created_at: ts(-2, 11) },
];

export const DEMO_NOTIFICATIONS: Record<string, any>[] = [
  { id: 'NOTIF-1', title: 'VIP Arrival Today', message: 'Sara Mohammed (RES-1002) arriving in Room 102.', type: 'arrival', read: false, created_at: ts(0, 8) },
  { id: 'NOTIF-2', title: 'Room 302 Out of Order', message: 'HVAC compressor inspection scheduled by Engineering.', type: 'maintenance', read: false, created_at: ts(-1, 15) },
  { id: 'NOTIF-3', title: 'Night Audit Completed', message: 'Previous business day closed cleanly with 0 variances.', type: 'finance', read: true, created_at: ts(0, 2) },
];

export const DEMO_AUDIT_LOGS: Record<string, any>[] = [
  { id: 'AUD-1', action: 'CHECK_IN', actor: 'Demo Manager', entity: 'RES-1001', details: 'Checked in Alemayehu Bekele to Room 201', created_at: ts(-1, 14) },
  { id: 'AUD-2', action: 'PAYMENT_POSTED', actor: 'Demo Manager', entity: 'FOL-1001', details: 'Chapa payment 540 USD verified', created_at: ts(-1, 14) },
  { id: 'AUD-3', action: 'NIGHT_AUDIT', actor: 'System', entity: 'NA-TODAY', details: 'Room & tax posted for 3 occupied rooms', created_at: ts(0, 2) },
];

export const DEMO_CASHIER_SHIFTS: Record<string, any>[] = [
  { id: 'SHF-1', cashier_name: 'Tigist Tadesse', shift_name: 'Morning Desk', status: 'Open', opening_float: 500, cash_collected: 320, card_collected: 1240, started_at: ts(0, 7) },
];

export const DEMO_CHANNELS: Record<string, any>[] = [
  { id: 'CH-1', name: 'Direct Website', code: 'DIRECT', status: 'Connected', commission_pct: 0, bookings_mtd: 42, revenue_mtd: 12450 },
  { id: 'CH-2', name: 'Booking.com', code: 'BDC', status: 'Connected', commission_pct: 15, bookings_mtd: 28, revenue_mtd: 8920 },
  { id: 'CH-3', name: 'Expedia', code: 'EXP', status: 'Connected', commission_pct: 18, bookings_mtd: 14, revenue_mtd: 4680 },
];

// ── Housekeeping ─────────────────────────────────────────────────────────

export const DEMO_HK_TASKS: Record<string, any>[] = [
  { id: 'HKT-1', room_number: '202', type: 'Checkout Cleaning', status: 'Pending', priority: 'High', assigned_to: 'Mekdes Alemu', floor: 2, estimated_minutes: 35, notes: 'Full linen change', property_id: 'prop-demo-1', created_at: ts(0, 8) },
  { id: 'HKT-2', room_number: '201', type: 'Stayover Service', status: 'In Progress', priority: 'Medium', assigned_to: 'Rahel Desta', floor: 2, estimated_minutes: 20, notes: 'VIP refresh + extra pillows', property_id: 'prop-demo-1', created_at: ts(0, 9) },
  { id: 'HKT-3', room_number: '104', type: 'VIP Preparation', status: 'Verified', priority: 'High', assigned_to: 'Mekdes Alemu', floor: 1, estimated_minutes: 25, notes: 'Fruit basket placed', property_id: 'prop-demo-1', created_at: ts(0, 7) },
  { id: 'HKT-4', room_number: '301', type: 'Turndown Service', status: 'Completed', priority: 'Low', assigned_to: 'Bethlehem Girma', floor: 3, estimated_minutes: 15, notes: 'Evening turndown', property_id: 'prop-demo-1', created_at: ts(-1, 19) },
];

export const DEMO_HK_ALERTS: Record<string, any>[] = [
  { id: 'HKA-1', type: 'VIP_ARRIVAL', message: 'Room 102 VIP arrival due at 14:00 — final inspection pending.', priority: 'High', status: 'Active', room: '102', created_at: ts(0, 9), updated_at: ts(0, 9) },
  { id: 'HKA-2', type: 'LOW_AMENITY', message: 'Organic Bath Gel stock below par in Floor 2 pantry.', priority: 'Medium', status: 'Active', room: null, created_at: ts(0, 8), updated_at: ts(0, 8) },
];

export const DEMO_HK_LINEN: Record<string, any>[] = [
  { id: 'LIN-1', item_name: 'King Fitted Sheet (400TC)', category: 'Bedding', in_use: 48, in_laundry: 18, clean_stock: 64, par_level: 120 },
  { id: 'LIN-2', item_name: 'Egyptian Cotton Bath Towel', category: 'Bath', in_use: 80, in_laundry: 32, clean_stock: 110, par_level: 200 },
  { id: 'LIN-3', item_name: 'Hypoallergenic Pillow', category: 'Bedding', in_use: 44, in_laundry: 6, clean_stock: 30, par_level: 80 },
];

export const DEMO_HK_AMENITIES: Record<string, any>[] = [
  { id: 'AMN-1', name: 'Artisanal Shampoo 50ml', category: 'Bath', quantity: 420, par_level: 500, unit: 'bottles' },
  { id: 'AMN-2', name: 'Ethiopian Coffee Capsule', category: 'In-Room', quantity: 680, par_level: 600, unit: 'pods' },
  { id: 'AMN-3', name: 'Slippers (One Size)', category: 'Comfort', quantity: 190, par_level: 250, unit: 'pairs' },
];

export const DEMO_HK_MAINTENANCE: Record<string, any>[] = [
  { id: 'HKM-1', room_number: '302', issue_type: 'HVAC', description: 'AC not cooling below 24°C', priority: 'High', status: 'Assigned to Engineering', reported_by: 'Mekdes Alemu', created_at: ts(-1, 14) },
  { id: 'HKM-2', room_number: '202', issue_type: 'Plumbing', description: 'Slow sink drain', priority: 'Medium', status: 'Open', reported_by: 'Rahel Desta', created_at: ts(0, 9) },
];

export const DEMO_HK_STAFF: Record<string, any>[] = [
  { id: 'HKS-1', name: 'Mekdes Alemu', role: 'Room Attendant', shift: 'Morning', floor: 'Floor 2', tasks_completed: 6, status: 'On Duty' },
  { id: 'HKS-2', name: 'Rahel Desta', role: 'Room Attendant', shift: 'Morning', floor: 'Floor 1', tasks_completed: 5, status: 'On Duty' },
  { id: 'HKS-3', name: 'Bethlehem Girma', role: 'HK Supervisor', shift: 'Morning', floor: 'All Floors', tasks_completed: 9, status: 'Inspecting' },
];

// ── Engineering & Maintenance ────────────────────────────────────────────

export const DEMO_WORK_ORDERS: Record<string, any>[] = [
  { id: 'WO-401', title: 'Suite 302 HVAC Compressor Inspection', asset_name: 'Chiller Unit #2', location: 'Room 302', priority: 'Critical', status: 'In Progress', assigned_to: 'Dawit Kebede', category: 'HVAC', due_date: iso(0), created_at: ts(-1, 15) },
  { id: 'WO-402', title: 'Kitchen Exhaust Hood Degreasing', asset_name: 'Main Kitchen Hood', location: 'Main Kitchen', priority: 'Medium', status: 'Open', assigned_to: 'Yohannes Tadesse', category: 'Kitchen Equipment', due_date: iso(1), created_at: ts(0, 8) },
  { id: 'WO-403', title: 'Pool Pump Seal Replacement', asset_name: 'Pool Circulation Pump', location: 'Courtyard Pool', priority: 'High', status: 'Completed', assigned_to: 'Dawit Kebede', category: 'Plumbing', due_date: iso(-1), created_at: ts(-2, 10) },
];

export const DEMO_WORK_REQUESTS: Record<string, any>[] = [
  { id: 'WR-101', title: 'Balcony door latch adjustment', location: 'Room 201', requested_by: 'Front Office', department: 'Front Office', priority: 'Medium', status: 'Pending', created_at: ts(0, 9) },
  { id: 'WR-102', title: 'Lobby chandelier dimmer flicker', location: 'Main Lobby', requested_by: 'Duty Manager', department: 'Operations', priority: 'Low', status: 'Approved', created_at: ts(-1, 18) },
];

export const DEMO_PM_SCHEDULES: Record<string, any>[] = [
  { id: 'PM-1', title: 'Backup Generator Load Test', asset_name: 'Perkins 350kVA GenSet', frequency: 'Weekly', next_due: iso(2), last_completed: iso(-5), compliance_status: 'On Track', assigned_to: 'Dawit Kebede' },
  { id: 'PM-2', title: 'Fire Alarm Panel & Smoke Detector Check', asset_name: 'Addressable Fire Panel', frequency: 'Monthly', next_due: iso(5), last_completed: iso(-25), compliance_status: 'On Track', assigned_to: 'Yohannes Tadesse' },
];

export const DEMO_ENG_EQUIPMENT: Record<string, any>[] = [
  { id: 'EQ-1', name: 'Perkins 350kVA Generator', code: 'GEN-01', category: 'Power', location: 'Utility Yard', status: 'Operational', health_score: 96, last_service: iso(-5) },
  { id: 'EQ-2', name: 'Carrier Chiller #2', code: 'HVAC-02', category: 'HVAC', location: 'Roof East', status: 'Maintenance', health_score: 78, last_service: iso(-30) },
  { id: 'EQ-3', name: 'Solar Water Heater Array', code: 'SOL-01', category: 'Plumbing', location: 'Roof West', status: 'Operational', health_score: 98, last_service: iso(-10) },
];

export const DEMO_ENG_SPARE_PARTS: Record<string, any>[] = [
  { id: 'SP-1', sku: 'ENG-FLT-01', name: 'HVAC Pleated Air Filter 20x20', category: 'HVAC', quantity: 24, min_par: 12, unit_cost: 18, location: 'Engineering Store' },
  { id: 'SP-2', sku: 'ENG-LED-09', name: 'Warm LED GU10 Bulb 7W', category: 'Electrical', quantity: 65, min_par: 30, unit_cost: 4.5, location: 'Engineering Store' },
  { id: 'SP-3', sku: 'ENG-VAL-04', name: 'Brass Angle Valve 1/2"', category: 'Plumbing', quantity: 8, min_par: 10, unit_cost: 12, location: 'Engineering Store' },
];

export const DEMO_ENG_ALERTS: Record<string, any>[] = [
  { id: 'ENGA-1', type: 'CRITICAL_WO', message: 'Suite 302 HVAC inspection marked Critical — Room Out of Order.', priority: 'Critical', status: 'Active', source: 'WO-401', created_at: ts(-1, 15), updated_at: ts(-1, 15) },
  { id: 'ENGA-2', type: 'LOW_PART', message: 'Brass Angle Valve 1/2" below minimum par (8 / 10).', priority: 'Medium', status: 'Active', source: 'SP-3', created_at: ts(0, 7), updated_at: ts(0, 7) },
];

// ── Food & Beverage / POS / KDS ──────────────────────────────────────────

export const DEMO_FB_OUTLETS: Record<string, any>[] = [
  { id: 'OUT-1', name: 'Zay Terrace Restaurant', type: 'Restaurant', status: 'Open', capacity: 80, active_tables: 9, operating_hours: '06:30 – 23:00', property_id: 'prop-demo-1' },
  { id: 'OUT-2', name: 'Bole Sky Lounge & Bar', type: 'Bar', status: 'Open', capacity: 45, active_tables: 5, operating_hours: '15:00 – 01:00', property_id: 'prop-demo-1' },
  { id: 'OUT-3', name: 'In-Room Dining', type: 'Room Service', status: 'Open', capacity: 24, active_tables: 2, operating_hours: '24 Hours', property_id: 'prop-demo-1' },
];

export const DEMO_MENU_ITEMS: Record<string, any>[] = [
  { id: 'MENU-1', name: 'Special Derek Tibs', category: 'Main Course', outlet_id: 'OUT-1', price: 18, cost: 6.2, available: true, prep_time_min: 18 },
  { id: 'MENU-2', name: 'Grilled Nile Perch', category: 'Main Course', outlet_id: 'OUT-1', price: 22, cost: 7.5, available: true, prep_time_min: 20 },
  { id: 'MENU-3', name: 'Yirgacheffe Pour-Over', category: 'Beverage', outlet_id: 'OUT-1', price: 5, cost: 1.1, available: true, prep_time_min: 5 },
  { id: 'MENU-4', name: 'Honey Tej Carafe', category: 'Bar', outlet_id: 'OUT-2', price: 14, cost: 3.8, available: true, prep_time_min: 3 },
  { id: 'MENU-5', name: 'Club Sandwich & Fries', category: 'Room Service', outlet_id: 'OUT-3', price: 15, cost: 4.5, available: true, prep_time_min: 14 },
];

export const DEMO_FB_TABLES: Record<string, any>[] = [
  { id: 'TBL-1', table_number: 'T-01', outlet_id: 'OUT-1', seats: 4, status: 'Occupied', current_order_id: 'ORD-501' },
  { id: 'TBL-2', table_number: 'T-02', outlet_id: 'OUT-1', seats: 2, status: 'Available', current_order_id: null },
  { id: 'TBL-3', table_number: 'T-04', outlet_id: 'OUT-1', seats: 6, status: 'Occupied', current_order_id: 'ORD-502' },
  { id: 'TBL-4', table_number: 'L-03', outlet_id: 'OUT-2', seats: 4, status: 'Reserved', current_order_id: null },
];

export const DEMO_FB_ORDERS: Record<string, any>[] = [
  { id: 'ORD-501', outlet_id: 'OUT-1', outlet_name: 'Zay Terrace Restaurant', table_number: 'T-01', status: 'Preparing', total_amount: 46, items_count: 3, payment_method: 'Room Charge', room_number: '201', created_at: ts(0, 12) },
  { id: 'ORD-502', outlet_id: 'OUT-1', outlet_name: 'Zay Terrace Restaurant', table_number: 'T-04', status: 'Served', total_amount: 84, items_count: 5, payment_method: 'Chapa', created_at: ts(0, 11) },
  { id: 'ORD-503', outlet_id: 'OUT-2', outlet_name: 'Bole Sky Lounge & Bar', table_number: 'L-01', status: 'Completed', total_amount: 38, items_count: 3, payment_method: 'Telebirr', created_at: ts(-1, 21) },
];

export const DEMO_ROOM_SERVICE_ORDERS: Record<string, any>[] = [
  { id: 'RSO-201', reservation_id: 'RES-1001', room_number: '201', guest_name: 'Alemayehu Bekele', status: 'Preparing', total_amount: 30, delivery_type: 'Immediate', items: [{ name: 'Club Sandwich & Fries', qty: 2, price: 15 }], created_at: ts(0, 12) },
];

// ── Unified Inventory & Procurement ──────────────────────────────────────

export const DEMO_UINV_STORES: Record<string, any>[] = [
  { id: 'UINV-ST-MAIN', name: 'Central Dry Store', code: 'MAIN', department: 'Inventory', is_active: true },
  { id: 'UINV-ST-FOOD', name: 'Main Kitchen Store', code: 'FOOD', department: 'F&B', is_active: true },
  { id: 'UINV-ST-BEV', name: 'Sky Bar Cellar', code: 'BEV', department: 'F&B', is_active: true },
  { id: 'HK_STORE_ID', name: 'Housekeeping Supply Store', code: 'HK', department: 'Housekeeping', is_active: true },
  { id: 'ENG_STORE_ID', name: 'Engineering Spare Parts', code: 'ENG', department: 'Engineering', is_active: true },
];

export const DEMO_UINV_ITEMS: Record<string, any>[] = [
  { id: 'UI-1', sku: 'FB-COF-01', name: 'Yirgacheffe Roasted Beans (1kg)', category: 'Beverage', unit: 'kg', reorder_point: 15, par_level: 40, unit_cost: 16, current_stock: 34 },
  { id: 'UI-2', sku: 'FB-OIL-02', name: 'Extra Virgin Olive Oil (5L)', category: 'Dry Goods', unit: 'tin', reorder_point: 8, par_level: 20, unit_cost: 42, current_stock: 14 },
  { id: 'UI-3', sku: 'HK-DET-01', name: 'Eco Laundry Detergent (20L)', category: 'Housekeeping', unit: 'drum', reorder_point: 5, par_level: 14, unit_cost: 38, current_stock: 9 },
  { id: 'UI-4', sku: 'ENG-FLT-01', name: 'HVAC Pleated Air Filter 20x20', category: 'Engineering', unit: 'pcs', reorder_point: 12, par_level: 30, unit_cost: 18, current_stock: 24 },
];

export const DEMO_UINV_BALANCES: Record<string, any>[] = [
  { id: 'UB-1', item_id: 'UI-1', item_name: 'Yirgacheffe Roasted Beans (1kg)', store_id: 'UINV-ST-FOOD', store_name: 'Main Kitchen Store', quantity: 34, par_level: 40, unit_cost: 16 },
  { id: 'UB-2', item_id: 'UI-2', item_name: 'Extra Virgin Olive Oil (5L)', store_id: 'UINV-ST-MAIN', store_name: 'Central Dry Store', quantity: 14, par_level: 20, unit_cost: 42 },
  { id: 'UB-3', item_id: 'UI-3', item_name: 'Eco Laundry Detergent (20L)', store_id: 'HK_STORE_ID', store_name: 'Housekeeping Supply Store', quantity: 9, par_level: 14, unit_cost: 38 },
];

export const DEMO_UINV_LEDGER: Record<string, any>[] = [
  { id: 'UL-1', item_name: 'Yirgacheffe Roasted Beans (1kg)', store_name: 'Main Kitchen Store', tx_type: 'ISSUE', quantity: -4, balance_after: 34, reference: 'KITCHEN-REQ-12', created_at: ts(0, 7) },
  { id: 'UL-2', item_name: 'Extra Virgin Olive Oil (5L)', store_name: 'Central Dry Store', tx_type: 'RECEIPT', quantity: 10, balance_after: 14, reference: 'PO-2026-088', created_at: ts(-1, 11) },
];

export const DEMO_UINV_CONSUMPTION: Record<string, any>[] = [
  { id: 'UCS-1', item_id: 'UI-1', item_name: 'Yirgacheffe Roasted Beans (1kg)', avg_daily_usage: 3.2, suggested_par: 45, current_par: 40, days_of_cover: 10.6 },
  { id: 'UCS-2', item_id: 'UI-3', item_name: 'Eco Laundry Detergent (20L)', avg_daily_usage: 1.1, suggested_par: 15, current_par: 14, days_of_cover: 8.2 },
];

export const DEMO_PROC_VENDORS: Record<string, any>[] = [
  { id: 'VND-1', name: 'Addis Highland Roasters', category: 'Food & Beverage', contact_name: 'Abebe Tsegaye', email: 'orders@highlandroasters.et', phone: '+251 911 200 300', status: 'Active', rating: 4.9 },
  { id: 'VND-2', name: 'EthioClean Hospitality Supplies', category: 'Housekeeping', contact_name: 'Selamawit Bekele', email: 'sales@ethioclean.et', phone: '+251 911 400 500', status: 'Active', rating: 4.7 },
  { id: 'VND-3', name: 'Abyssinia MEP Parts', category: 'Engineering', contact_name: 'Getachew Lemma', email: 'supply@abyssiniamep.et', phone: '+251 911 600 700', status: 'Active', rating: 4.6 },
];

export const DEMO_PROC_REQUISITIONS: Record<string, any>[] = [
  { id: 'REQ-301', department: 'F&B', requested_by: 'Chef Solomon', title: 'Weekly Fresh Produce & Coffee Restock', total_estimated: 1420, status: 'Approved', priority: 'High', created_at: ts(0, 8) },
  { id: 'REQ-302', department: 'Housekeeping', requested_by: 'Bethlehem Girma', title: 'Organic Amenities & Linen Replenishment', total_estimated: 860, status: 'Pending Approval', priority: 'Medium', created_at: ts(-1, 16) },
];

export const DEMO_PROC_POS: Record<string, any>[] = [
  { id: 'PO-2026-088', po_number: 'PO-2026-088', vendor_id: 'VND-1', supplier_id: 'VND-1', vendor_name: 'Addis Highland Roasters', total_amount: 1280, status: 'Received', order_date: iso(-4), required_delivery_date: iso(-1), expected_date: iso(-1), created_at: ts(-4) },
  { id: 'PO-2026-089', po_number: 'PO-2026-089', vendor_id: 'VND-2', supplier_id: 'VND-2', vendor_name: 'EthioClean Hospitality Supplies', total_amount: 940, status: 'Sent to Supplier', order_date: iso(-1), required_delivery_date: iso(2), expected_date: iso(2), created_at: ts(-1) },
  { id: 'PO-2026-090', po_number: 'PO-2026-090', vendor_id: 'VND-3', supplier_id: 'VND-3', vendor_name: 'Abyssinia MEP Parts', total_amount: 1650, status: 'Pending Approval', order_date: iso(0), required_delivery_date: iso(4), expected_date: iso(4), created_at: ts(0, 9) },
];

export const DEMO_PROC_RFQS: Record<string, any>[] = [
  { id: 'RFQ-101', rfq_number: 'RFQ-2026-101', title: 'Q4 Coffee & Tea Supply', department: 'F&B', status: 'Issued', due_date: iso(5), estimated_value: 4800, quotes_received: 2, created_at: ts(-3) },
  { id: 'RFQ-102', rfq_number: 'RFQ-2026-102', title: 'Guestroom Organic Amenities', department: 'Housekeeping', status: 'Awarded', due_date: iso(-2), estimated_value: 3200, quotes_received: 3, created_at: ts(-10) },
];

export const DEMO_PROC_CONTRACTS: Record<string, any>[] = [
  { id: 'CNT-1', contract_number: 'CNT-2026-014', supplier_id: 'VND-1', supplier_name: 'Addis Highland Roasters', title: 'Annual Coffee & Beverage Supply', status: 'Active', start_date: iso(-180), end_date: iso(28), contract_value: 24000 },
  { id: 'CNT-2', contract_number: 'CNT-2026-019', supplier_id: 'VND-2', supplier_name: 'EthioClean Hospitality Supplies', title: 'Linen & Cleaning Chemicals SLA', status: 'Active', start_date: iso(-90), end_date: iso(275), contract_value: 18500 },
];

export const DEMO_PROC_BUDGETS: Record<string, any>[] = [
  { id: 'bu-1', budget_code: 'FB-2026', department: 'Food & Beverage', category: 'Ingredients', budgeted_amount: 25000, committed_amount: 4200, actual_spend: 13800, remaining_budget: 7000, status: 'On Track' },
  { id: 'bu-2', budget_code: 'HK-2026', department: 'Housekeeping', category: 'Linen & Supplies', budgeted_amount: 12000, committed_amount: 1800, actual_spend: 6900, remaining_budget: 3300, status: 'On Track' },
  { id: 'bu-3', budget_code: 'ENG-2026', department: 'Engineering', category: 'Spare Parts', budgeted_amount: 10000, committed_amount: 1650, actual_spend: 5400, remaining_budget: 2950, status: 'On Track' },
];

export const DEMO_PROC_DELIVERIES: Record<string, any>[] = [
  { id: 'DEL-1', po_id: 'PO-2026-088', po_number: 'PO-2026-088', supplier_name: 'Addis Highland Roasters', expected_date: iso(-1), received_date: iso(-1), total_items: 10, received_quantity: 10, status: 'Fully Received' },
  { id: 'DEL-2', po_id: 'PO-2026-089', po_number: 'PO-2026-089', supplier_name: 'EthioClean Hospitality Supplies', expected_date: iso(2), received_date: null, total_items: 12, received_quantity: 0, status: 'In Transit' },
];

export const DEMO_PROC_SAVINGS: Record<string, any>[] = [
  { id: 'SAV-1', savings_type: 'Negotiation', description: 'Annual coffee volume discount (12%)', amount: 1840, recorded_date: iso(-12) },
  { id: 'SAV-2', savings_type: 'Competitive Bidding', description: 'Organic amenities RFQ-2026-102', amount: 1580, recorded_date: iso(-4) },
];

export const DEMO_PROC_REPORTS: Record<string, any>[] = [
  { id: 'proc-open-pr', category: 'operational', name: 'Open PR Report', description: 'All open and pending purchase requisitions across properties and departments.', frequency: 'Daily 06:00', format: 'Excel', status: 'Ready', last_run: ts(0, 6), summary: [{ label: 'Open Requisitions', value: 2 }, { label: 'Total Requisitions', value: 2 }, { label: 'Pending Approvals', value: 2 }] },
  { id: 'proc-pending-approval', category: 'operational', name: 'Pending Approval Report', description: 'Requisitions, purchase orders, and contracts currently awaiting approval.', frequency: 'Daily 07:00', format: 'PDF', status: 'Ready', last_run: ts(0, 7), summary: [{ label: 'Pending Approvals', value: 2 }, { label: 'Open Requisitions', value: 2 }, { label: 'Active Alerts', value: 2 }] },
  { id: 'proc-open-po', category: 'operational', name: 'Open PO Report', description: 'Active purchase orders approved or sent to suppliers and not yet closed.', frequency: 'Daily 08:00', format: 'Excel', status: 'Ready', last_run: ts(0, 8), summary: [{ label: 'Open Purchase Orders', value: 1 }, { label: 'Total POs', value: 3 }, { label: 'Late POs', value: 0 }] },
  { id: 'proc-late-po', category: 'operational', name: 'Late PO Report', description: 'Purchase orders past their required delivery date.', frequency: 'Daily 08:30', format: 'PDF', status: 'Ready', last_run: ts(0, 8), summary: [{ label: 'Late POs', value: 0 }, { label: 'Open Purchase Orders', value: 1 }, { label: 'Delayed Deliveries', value: 0 }] },
  { id: 'proc-pending-delivery', category: 'operational', name: 'Pending Delivery Report', description: 'Expected and in-transit deliveries awaiting goods receipt.', frequency: 'Daily 09:00', format: 'Excel', status: 'Ready', last_run: ts(0, 9), summary: [{ label: 'Pending Deliveries', value: 1 }, { label: 'Delayed Deliveries', value: 0 }, { label: 'Fully Received', value: 1 }] },
  { id: 'proc-total-spend', category: 'spend', name: 'Procurement Spend Summary', description: 'Total, monthly, and annual procurement spend across all categories.', frequency: '1st of month', format: 'Excel', status: 'Ready', last_run: ts(-1, 8), summary: [{ label: 'Total Spend', value: 3870 }, { label: 'Monthly Spend', value: 3870 }, { label: 'Annual Spend', value: 48200 }] },
  { id: 'proc-budget-utilization', category: 'spend', name: 'Budget Utilization Report', description: 'Budgeted vs. committed and actual spend by department and category.', frequency: 'Monday 08:00', format: 'Excel', status: 'Ready', last_run: ts(-2, 8), summary: [{ label: 'Budgeted Total', value: 47000 }, { label: 'Committed & Actual', value: 33750 }, { label: 'Budget Utilization', value: '72%' }] },
  { id: 'proc-cost-savings', category: 'spend', name: 'Cost Savings & Avoidance', description: 'Negotiation, competitive bidding, and contract savings achieved.', frequency: '1st of month', format: 'PDF', status: 'Ready', last_run: ts(-1, 9), summary: [{ label: 'Total Savings', value: 3420 }, { label: 'Savings Records', value: 2 }, { label: 'Awarded RFQs', value: 1 }] },
  { id: 'proc-emergency-purchase', category: 'spend', name: 'Emergency Purchase Report', description: 'Urgent and emergency requisitions raised outside standard lead times.', frequency: 'Daily 17:00', format: 'PDF', status: 'Scheduled', last_run: ts(-1, 17), summary: [{ label: 'Emergency / Urgent PRs', value: 1 }, { label: 'Open Requisitions', value: 2 }, { label: 'Active Alerts', value: 2 }] },
  { id: 'proc-supplier-performance', category: 'supplier', name: 'Supplier Performance Report', description: 'Overall supplier evaluation scores, quality, and on-time delivery rates.', frequency: '1st of month', format: 'Excel', status: 'Ready', last_run: ts(-1, 10), summary: [{ label: 'Active Suppliers', value: 3 }, { label: 'Avg Supplier Score', value: 94 }, { label: 'Avg On-Time Delivery', value: '95%' }] },
  { id: 'proc-supplier-concentration', category: 'supplier', name: 'Supplier Concentration', description: 'Spend share per supplier and single-source dependency risk.', frequency: '1st of month', format: 'PDF', status: 'Ready', last_run: ts(-1, 10), summary: [{ label: 'Top Supplier Share', value: '43%' }, { label: 'Active Suppliers', value: 3 }, { label: 'Total Spend', value: 3870 }] },
  { id: 'proc-rfq-activity', category: 'supplier', name: 'RFQ & Sourcing Activity', description: 'Open, issued, and awarded RFQs and competitive bidding cycle status.', frequency: 'Monday 09:00', format: 'Excel', status: 'Ready', last_run: ts(-2, 9), summary: [{ label: 'Open RFQs', value: 1 }, { label: 'Awarded RFQs', value: 1 }, { label: 'Active Suppliers', value: 3 }] },
  { id: 'proc-supplier-risk', category: 'supplier', name: 'Supplier Risk & Compliance', description: 'High and critical risk suppliers requiring mitigation or review.', frequency: 'Monday 10:00', format: 'PDF', status: 'Scheduled', last_run: ts(-2, 10), summary: [{ label: 'High / Critical Risk Suppliers', value: 0 }, { label: 'Active Suppliers', value: 3 }, { label: 'Active Alerts', value: 2 }] },
  { id: 'proc-contract-expiry', category: 'compliance', name: 'Contract Expiry Report', description: 'Active contracts expiring within the next 90 days.', frequency: 'Monday 08:30', format: 'PDF', status: 'Ready', last_run: ts(-2, 8), summary: [{ label: 'Expiring in 90 Days', value: 1 }, { label: 'Active Contracts', value: 2 }] },
  { id: 'proc-three-way-match', category: 'compliance', name: 'Three-Way Match & Receiving', description: 'Delivery receipt vs. PO reconciliation and receiving discrepancies.', frequency: 'Daily 16:00', format: 'Excel', status: 'Ready', last_run: ts(-1, 16), summary: [{ label: 'Fully Received Deliveries', value: 1 }, { label: 'Pending Deliveries', value: 1 }, { label: 'Open Purchase Orders', value: 1 }] },
  { id: 'proc-demand-forecast', category: 'compliance', name: 'Demand Forecast Alignment', description: 'Department demand forecasts vs. active requisition coverage.', frequency: '1st of month', format: 'CSV', status: 'Scheduled', last_run: ts(-5, 8), summary: [{ label: 'Demand Forecasts', value: 5 }, { label: 'Open Requisitions', value: 2 }, { label: 'Open Purchase Orders', value: 1 }] },
];

export const DEMO_HK_REPORTS: Record<string, any>[] = [
  { id: 'hk-house-status', category: 'operational', name: 'House Status Report', description: 'Snapshot of all room conditions across the property.', frequency: 'Daily 06:00', format: 'Excel', status: 'Ready', last_run: ts(0, 6) },
  { id: 'hk-room-cleaning', category: 'operational', name: 'Room Cleaning Report', description: 'Cleaning jobs completed, in progress, and pending.', frequency: 'Daily 07:00', format: 'Excel', status: 'Ready', last_run: ts(0, 7) },
  { id: 'hk-vip-room-status', category: 'operational', name: 'VIP Room Status', description: 'Status of VIP arrival rooms and preparation priority.', frequency: 'Daily 08:30', format: 'PDF', status: 'Ready', last_run: ts(0, 8) },
  { id: 'hk-attendant-performance', category: 'staff', name: 'Attendant Performance', description: 'Productivity and inspection scores per room attendant.', frequency: '1st of month', format: 'Excel', status: 'Ready', last_run: ts(-1, 8) },
  { id: 'hk-shift-report', category: 'staff', name: 'Shift Report', description: 'Per-shift summary of rooms cleaned, inspected, and escalated.', frequency: 'Daily 14:00', format: 'PDF', status: 'Ready', last_run: ts(-1, 14) },
  { id: 'hk-amenity-consumption', category: 'inventory', name: 'Amenity Consumption', description: 'Guest amenity consumption and replenishment trends.', frequency: '1st of month', format: 'Excel', status: 'Ready', last_run: ts(-2, 8) },
  { id: 'hk-linen-usage', category: 'inventory', name: 'Linen Usage', description: 'Linen issued, returned, and in circulation by type.', frequency: '1st of month', format: 'Excel', status: 'Scheduled', last_run: ts(-3, 8) },
  { id: 'hk-inspection-report', category: 'quality', name: 'Inspection Report', description: 'All room inspections with scores and pass/fail outcomes.', frequency: 'Monday 10:00', format: 'Excel', status: 'Ready', last_run: ts(-1, 10) },
];

export const DEMO_ENG_REPORTS: Record<string, any>[] = [
  { id: 'eng-wo-summary', category: 'operational', name: 'Work Order Summary', description: 'Open, in-progress, and completed maintenance work orders.', frequency: 'Daily 07:00', format: 'Excel', status: 'Ready', last_run: ts(0, 7) },
  { id: 'eng-pm-compliance', category: 'compliance', name: 'PM Compliance Report', description: 'Preventive maintenance schedule adherence and overdue tasks.', frequency: 'Monday 08:00', format: 'PDF', status: 'Ready', last_run: ts(-1, 8) },
  { id: 'eng-asset-health', category: 'assets', name: 'Asset Health & Downtime', description: 'Equipment health scores, failures, and MTBF metrics.', frequency: '1st of month', format: 'Excel', status: 'Ready', last_run: ts(-2, 9) },
  { id: 'eng-tech-productivity', category: 'staff', name: 'Technician Productivity', description: 'Work orders resolved and average turnaround per technician.', frequency: 'Monday 09:00', format: 'PDF', status: 'Scheduled', last_run: ts(-3, 9) },
];

export const DEMO_FB_REPORTS: Record<string, any>[] = [
  { id: 'fb-pnl', category: 'pnl', name: 'F&B P&L Summary', description: 'Outlet revenue, COGS, labor, and gross operating profit.', frequency: 'Daily 23:30', format: 'PDF', status: 'Ready', last_run: ts(-1, 23) },
  { id: 'fb-outlet', category: 'outlet', name: 'Outlet Sales Performance', description: 'Revenue, covers, and average check by outlet and meal period.', frequency: 'Daily 07:00', format: 'Excel', status: 'Ready', last_run: ts(0, 7) },
  { id: 'fb-menu', category: 'menu', name: 'Menu Engineering Matrix', description: 'Top-selling vs. slow-moving dishes and contribution margin.', frequency: 'Monday 08:00', format: 'Excel', status: 'Ready', last_run: ts(-2, 8) },
  { id: 'fb-cost', category: 'cost', name: 'Food & Beverage Cost Variance', description: 'Theoretical vs. actual food and beverage cost percentages.', frequency: 'Monday 09:00', format: 'PDF', status: 'Ready', last_run: ts(-2, 9) },
  { id: 'fb-waste', category: 'waste', name: 'Kitchen Waste & Spoilage', description: 'Recorded food waste, spoilage reasons, and cost impact.', frequency: 'Daily 22:00', format: 'CSV', status: 'Scheduled', last_run: ts(-1, 22) },
];

export const DEMO_OPS_REPORTS: Record<string, any>[] = [
  { id: 'ops-rpt-01', category: 'operations', name: 'Daily Operations Summary', description: 'Summary of daily operational activities across all departments.', frequency: 'Daily', format: 'PDF', status: 'Ready', last_run: ts(0, 6), summary: [{ label: 'Occupancy %', value: '78.5%' }, { label: 'Open Work Orders', value: 2 }, { label: 'HK Pending', value: 1 }] },
  { id: 'ops-rpt-06', category: 'guest', name: 'VIP Report', description: 'VIP guest activity and special requests.', frequency: 'Daily', format: 'PDF', status: 'Ready', last_run: ts(0, 7), summary: [{ label: 'VIP Guests In-House', value: 2 }, { label: 'Arrivals Today', value: 2 }] },
  { id: 'ops-rpt-10', category: 'approval', name: 'Pending Approvals', description: 'Current pending approval requests across departments.', frequency: 'Daily', format: 'PDF', status: 'Ready', last_run: ts(0, 8), summary: [{ label: 'Pending Approvals', value: 2 }, { label: 'Total Approval Records', value: 6 }] },
  { id: 'ops-rpt-13', category: 'executive', name: 'Hotel Status', description: 'Overall hotel operational status.', frequency: 'Daily', format: 'PDF', status: 'Ready', last_run: ts(0, 8), summary: [{ label: 'Occupancy %', value: '78.5%' }, { label: 'In-House Guests', value: 5 }, { label: 'Out of Order Rooms', value: 1 }] },
];

// ── Finance & Accounting ─────────────────────────────────────────────────

export const DEMO_COA: Record<string, any>[] = [
  { id: 'COA-1010', code: '1010', name: 'Cash & Bank — Commercial Bank of Ethiopia', type: 'Asset', category: 'Current Asset', balance: 142500, is_active: true },
  { id: 'COA-1020', code: '1020', name: 'Chapa / Telebirr Clearing Account', type: 'Asset', category: 'Current Asset', balance: 28400, is_active: true },
  { id: 'COA-1200', code: '1200', name: 'Accounts Receivable — Corporate & City Ledger', type: 'Asset', category: 'Current Asset', balance: 19650, is_active: true },
  { id: 'COA-2010', code: '2010', name: 'Accounts Payable — Trade Vendors', type: 'Liability', category: 'Current Liability', balance: 11200, is_active: true },
  { id: 'COA-2150', code: '2150', name: 'ERCA Output VAT Payable (15%)', type: 'Liability', category: 'Tax Liability', balance: 14820, is_active: true },
  { id: 'COA-3000', code: '3000', name: 'Share Capital & Retained Earnings', type: 'Equity', category: 'Equity', balance: 85830, is_active: true },
  { id: 'COA-4000', code: '4000', name: 'Rooms Revenue', type: 'Revenue', category: 'Operating Revenue', balance: 84200, is_active: true },
  { id: 'COA-4100', code: '4100', name: 'Food & Beverage Revenue', type: 'Revenue', category: 'Operating Revenue', balance: 36400, is_active: true },
  { id: 'COA-5000', code: '5000', name: 'Cost of Goods Sold — F&B', type: 'Expense', category: 'Direct Cost', balance: 12100, is_active: true },
  { id: 'COA-6100', code: '6100', name: 'Payroll & Benefits Expense', type: 'Expense', category: 'Operating Expense', balance: 29800, is_active: true },
];

export const DEMO_JOURNALS: Record<string, any>[] = [
  {
    id: 'JRN-901', entry_date: iso(0), reference: 'NA-TODAY', description: 'Night Audit Room & Tax Posting', status: 'Posted',
    created_by: 'System', approved_by: 'Demo Manager', amount: 1480, total_debit: 1480, total_credit: 1480,
    department: 'Front Office', period: iso(0).slice(0, 7), source: 'Night Audit', posted_at: ts(0, 2),
    lines: [
      { id: 'JL-1', accountId: 'COA-1200', accountName: '1200 · City Ledger', debit: 1480, credit: 0 },
      { id: 'JL-2', accountId: 'COA-4000', accountName: '4000 · Rooms Revenue', debit: 0, credit: 1287 },
      { id: 'JL-3', accountId: 'COA-2150', accountName: '2150 · ERCA Output VAT', debit: 0, credit: 193 },
    ],
  },
  {
    id: 'JRN-902', entry_date: iso(-1), reference: 'CHP-884210', description: 'Chapa Online Settlement Batch', status: 'Posted',
    created_by: 'Demo Manager', approved_by: 'Demo Manager', amount: 3240, total_debit: 3240, total_credit: 3240,
    department: 'Finance', period: iso(0).slice(0, 7), source: 'Payment Gateway', posted_at: ts(-1, 18),
    lines: [
      { id: 'JL-4', accountId: 'COA-1010', accountName: '1010 · Cash & Bank', debit: 3240, credit: 0 },
      { id: 'JL-5', accountId: 'COA-1020', accountName: '1020 · Chapa Clearing', debit: 0, credit: 3240 },
    ],
  },
];

export const DEMO_FIN_DASHBOARD = {
  id: 'fin-dash-demo',
  property_id: 'prop-demo-1',
  snapshot_date: iso(0),
  kpis: [
    { label: 'MTD Total Revenue', value: '$120,600', trend: '+14.2%', is_positive: true, icon: 'TrendingUp', color_class: 'text-emerald-500' },
    { label: 'Operating Expenses', value: '$41,900', trend: '-3.1%', is_positive: true, icon: 'Wallet', color_class: 'text-indigo-500' },
    { label: 'Cash & Bank Balance', value: '$170,900', trend: '+8.4%', is_positive: true, icon: 'Banknote', color_class: 'text-emerald-500' },
    { label: 'ERCA VAT Payable', value: '$14,820', trend: 'Due 15th', is_positive: true, icon: 'Scale', color_class: 'text-amber-500' },
  ],
  revenue_expense_trend: [
    { month: 'Jul', revenue: 94000, expense: 38000 },
    { month: 'Aug', revenue: 102000, expense: 40500 },
    { month: 'Sep', revenue: 108500, expense: 41200 },
    { month: 'Oct', revenue: 114200, expense: 42100 },
    { month: 'Nov', revenue: 118900, expense: 43000 },
    { month: 'Dec', revenue: 120600, expense: 41900 },
  ],
  dept_revenue: [
    { name: 'Rooms', value: 84200, color: '#6366f1' },
    { name: 'F&B', value: 36400, color: '#10b981' },
    { name: 'Spa & Events', value: 14200, color: '#f59e0b' },
  ],
  ar_aging: [
    { range: '0–30 Days', amount: 14200 },
    { range: '31–60 Days', amount: 4150 },
    { range: '61–90 Days', amount: 1300 },
  ],
  alerts: [
    { type: 'VAT Filing', message: 'Monthly ERCA VAT return preview ready for review.', severity: 'medium', icon: 'FileWarning', color: 'text-amber-500', bg: 'bg-amber-500/10', border: 'border-amber-500/30' },
    { type: 'Corporate AR', message: 'TechCorp Sales Summit deposit invoice due in 3 days.', severity: 'low', icon: 'Clock', color: 'text-indigo-500', bg: 'bg-indigo-500/10', border: 'border-indigo-500/30' },
  ],
  bank_accounts: [
    { bank: 'Commercial Bank of Ethiopia', acc: '10002948102', type: 'Operating', bal: '$142,500', color: 'text-emerald-500' },
    { bank: 'Chapa / Telebirr Merchant', acc: 'CHP-99201', type: 'Clearing', bal: '$28,400', color: 'text-indigo-500' },
  ],
  ratios: [
    { name: 'Gross Operating Profit (GOP)', value: '65.2%' },
    { name: 'Food Cost %', value: '28.4%' },
    { name: 'Current Ratio', value: '4.1x' },
  ],
  created_at: ts(0),
  updated_at: ts(0),
};

// ── HR & Payroll ─────────────────────────────────────────────────────────

export const DEMO_EMPLOYEES: Record<string, any>[] = [
  { id: 'EMP-1', name: 'Tigist Tadesse', email: 'tigist@seledabet.com', department: 'Front Office', position: 'Front Desk Supervisor', status: 'Active', salary: 18500, hire_date: '2023-03-15', shift: 'Morning' },
  { id: 'EMP-2', name: 'Solomon Bekele', email: 'solomon@seledabet.com', department: 'F&B', position: 'Executive Chef', status: 'Active', salary: 32000, hire_date: '2022-08-01', shift: 'Split' },
  { id: 'EMP-3', name: 'Mekdes Alemu', email: 'mekdes@seledabet.com', department: 'Housekeeping', position: 'Senior Room Attendant', status: 'Active', salary: 12000, hire_date: '2024-01-10', shift: 'Morning' },
  { id: 'EMP-4', name: 'Dawit Kebede', email: 'dawit@seledabet.com', department: 'Engineering', position: 'Chief Engineer', status: 'Active', salary: 28000, hire_date: '2022-11-20', shift: 'Day' },
  { id: 'EMP-5', name: 'Hanna Worku', email: 'hanna.w@seledabet.com', department: 'Finance', position: 'Senior Accountant', status: 'Active', salary: 26500, hire_date: '2023-06-05', shift: 'Day' },
];

export const DEMO_LEAVE_REQUESTS: Record<string, any>[] = [
  { id: 'LV-1', employee_id: 'EMP-3', employee_name: 'Mekdes Alemu', department: 'Housekeeping', leave_type: 'Annual Leave', start_date: iso(4), end_date: iso(7), days: 3, status: 'Pending' },
  { id: 'LV-2', employee_id: 'EMP-4', employee_name: 'Dawit Kebede', department: 'Engineering', leave_type: 'Sick Leave', start_date: iso(-5), end_date: iso(-4), days: 1, status: 'Approved' },
];

export const DEMO_ATTENDANCE: Record<string, any>[] = [
  { id: 'ATT-1', employee_id: 'EMP-1', employee_name: 'Tigist Tadesse', department: 'Front Office', date: iso(0), check_in: '07:02', status: 'Present' },
  { id: 'ATT-2', employee_id: 'EMP-2', employee_name: 'Solomon Bekele', department: 'F&B', date: iso(0), check_in: '06:48', status: 'Present' },
  { id: 'ATT-3', employee_id: 'EMP-3', employee_name: 'Mekdes Alemu', department: 'Housekeeping', date: iso(0), check_in: '07:15', status: 'Present' },
];

export const DEMO_HR_DASHBOARD = {
  kpis: [
    { metric_key: 'total_employees', metric_label: 'Total Employees', metric_value: '48', sub_label: '5 departments', color_tone: 'indigo' },
    { metric_key: 'attendance_rate', metric_label: 'Attendance Rate', metric_value: '95.8%', sub_label: '46 present today', color_tone: 'success' },
    { metric_key: 'vacant_positions', metric_label: 'Vacant Positions', metric_value: '3', sub_label: '2 in F&B, 1 HK', color_tone: 'warning' },
    { metric_key: 'payroll_cost', metric_label: 'Payroll Cost', metric_value: '$29,800', sub_label: 'Current cycle', color_tone: 'accent' },
  ],
  alerts: [
    { metric_key: 'pending_leave', metric_label: 'Pending Leave Requests', metric_value: '2 awaiting approval', color_tone: 'warning' },
    { metric_key: 'training_due', metric_label: 'Food Safety Refresher', metric_value: '6 F&B staff scheduled', color_tone: 'indigo' },
  ],
  deptDistribution: [
    { name: 'F&B', value: 16 },
    { name: 'Housekeeping', value: 12 },
    { name: 'Front Office', value: 9 },
    { name: 'Engineering', value: 6 },
    { name: 'Finance & Admin', value: 5 },
  ],
  attendanceTrend: [
    { day: 'Mon', present: 45, absent: 3 },
    { day: 'Tue', present: 47, absent: 1 },
    { day: 'Wed', present: 46, absent: 2 },
    { day: 'Thu', present: 46, absent: 2 },
    { day: 'Fri', present: 48, absent: 0 },
  ],
  recruitmentFunnel: { applications: 38, shortlisted: 14, interviews: 6, offersSent: 2 },
  upcomingTrainings: [
    { title: 'ERCA E-Invoicing & POS Compliance', date: iso(3), dept: 'Finance & F&B', attendees: 12 },
    { title: 'VIP Guest Recovery Workshop', date: iso(6), dept: 'Front Office', attendees: 9 },
  ],
  pendingLeaves: [
    { name: 'Mekdes Alemu', type: 'Annual Leave', dates: `${iso(4)} – ${iso(7)}`, dept: 'Housekeeping' },
  ],
};

// ── Security, Transport, Spa, Concierge, Banquet, Sales ──────────────────

export const DEMO_SEC_INCIDENTS: Record<string, any>[] = [
  { id: 'INC-1', title: 'Unregistered Delivery Van at Gate B', severity: 'Low', status: 'Resolved', location: 'Service Gate B', reported_by: 'Officer Bereket', created_at: ts(-1, 14) },
  { id: 'INC-2', title: 'Lost Keycard Deactivated — Room 201', severity: 'Medium', status: 'Closed', location: 'Main Lobby', reported_by: 'Front Desk', created_at: ts(0, 8) },
];

export const DEMO_SEC_PATROLS: Record<string, any>[] = [
  { id: 'PAT-1', route_name: 'Perimeter & Parking Sweep', officer_name: 'Officer Bereket', status: 'Completed', checkpoints: '8/8', started_at: ts(0, 6) },
  { id: 'PAT-2', route_name: 'Floors 1–4 Corridor Check', officer_name: 'Officer Kifle', status: 'In Progress', checkpoints: '5/8', started_at: ts(0, 10) },
];

export const DEMO_SEC_VISITORS: Record<string, any>[] = [
  { id: 'VIS-1', visitor_name: 'Abebe Tsegaye', company: 'Addis Highland Roasters', host_department: 'F&B', badge_no: 'V-014', check_in: ts(0, 8), status: 'Checked Out' },
  { id: 'VIS-2', visitor_name: 'Eng. Samuel Desta', company: 'EthioHVAC Services', host_department: 'Engineering', badge_no: 'V-015', check_in: ts(0, 10), status: 'On Site' },
];

export const DEMO_VEHICLES: Record<string, any>[] = [
  { id: 'VEH-1', plate_number: 'AA-3-84920', model: 'Toyota HiAce Executive', type: 'Airport Shuttle', seats: 12, status: 'Available', mileage_km: 48200 },
  { id: 'VEH-2', plate_number: 'AA-3-91204', model: 'Mercedes-Benz E-Class', type: 'VIP Sedan', seats: 4, status: 'On Trip', mileage_km: 21400 },
];

export const DEMO_DRIVERS: Record<string, any>[] = [
  { id: 'DRV-1', name: 'Yonas Haile', phone: '+251 911 778 899', license_no: 'ET-DL-88412', status: 'On Trip', assigned_vehicle: 'AA-3-91204' },
  { id: 'DRV-2', name: 'Biruk Tesfaye', phone: '+251 911 554 433', license_no: 'ET-DL-77201', status: 'Available', assigned_vehicle: 'AA-3-84920' },
];

export const DEMO_TRANSPORT_REQUESTS: Record<string, any>[] = [
  { id: 'TR-1', guest_name: 'John Carter', room_number: '301', pickup: 'SELEDA Grand Hotel', dropoff: 'Bole International Airport', pickup_time: ts(0, 16), vehicle_type: 'VIP Sedan', driver_name: 'Yonas Haile', status: 'Assigned', fare: 35 },
  { id: 'TR-2', guest_name: 'David Osei', room_number: '203', pickup: 'Bole International Airport', dropoff: 'SELEDA Grand Hotel', pickup_time: ts(1, 14), vehicle_type: 'Airport Shuttle', driver_name: 'Biruk Tesfaye', status: 'Confirmed', fare: 25 },
];

export const DEMO_SPA_TREATMENTS: Record<string, any>[] = [
  { id: 'SPA-T1', name: 'Ethiopian Coffee Scrub & Massage', category: 'Body', duration_min: 75, price: 85, active: true },
  { id: 'SPA-T2', name: 'Deep Tissue Recovery', category: 'Massage', duration_min: 60, price: 65, active: true },
  { id: 'SPA-T3', name: 'Revitalizing Facial', category: 'Facial', duration_min: 45, price: 55, active: true },
];

export const DEMO_SPA_THERAPISTS: Record<string, any>[] = [
  { id: 'SPA-TH1', name: 'Liya Mekonnen', specialty: 'Holistic & Aromatherapy', status: 'Available' },
  { id: 'SPA-TH2', name: 'Bethelhem Tadesse', specialty: 'Deep Tissue & Sports', status: 'In Session' },
];

export const DEMO_SPA_APPOINTMENTS: Record<string, any>[] = [
  { id: 'SPA-A1', guest_id: 'guest-1', guest_name: 'Alemayehu Bekele', room_number: '201', treatment_name: 'Deep Tissue Recovery', therapist_name: 'Bethelhem Tadesse', date: iso(0), time: '15:00', status: 'Confirmed', price: 65 },
  { id: 'SPA-A2', guest_id: 'guest-7', guest_name: 'Lena Fischer', room_number: '401', treatment_name: 'Ethiopian Coffee Scrub & Massage', therapist_name: 'Liya Mekonnen', date: iso(1), time: '11:00', status: 'Scheduled', price: 85 },
];

export const DEMO_BANQUET_VENUES: Record<string, any>[] = [
  { id: 'VEN-1', name: 'Axum Grand Ballroom', capacity_theater: 350, capacity_banquet: 220, hourly_rate: 450, status: 'Available' },
  { id: 'VEN-2', name: 'Lalibela Executive Boardroom', capacity_theater: 30, capacity_banquet: 20, hourly_rate: 120, status: 'Booked' },
];

export const DEMO_BANQUET_EVENTS: Record<string, any>[] = [
  { id: 'EVT-1', event_name: 'TechCorp Annual Summit', client_name: 'John Carter', venue_name: 'Axum Grand Ballroom', event_date: iso(20), guests_count: 140, status: 'Confirmed', total_value: 8400 },
  { id: 'EVT-2', event_name: 'East Africa Hospitality Forum', client_name: 'Ministry of Tourism', venue_name: 'Lalibela Executive Boardroom', event_date: iso(6), guests_count: 24, status: 'Planning', total_value: 2100 },
];

export const DEMO_SALES_LEADS: Record<string, any>[] = [
  { id: 'LEAD-1', lead_number: 'LD-101', lead_name: 'Ethiopian Airlines Crew Block', company: 'Ethiopian Airlines', contact_person: 'Meseret Hailu', source: 'Corporate', stage: 'Proposal', opportunity_value: 24000, priority: 'High', expected_close_date: iso(14), created_at: ts(-5) },
  { id: 'LEAD-2', lead_number: 'LD-102', lead_name: 'UNDP Regional Summit', company: 'UNDP Ethiopia', contact_person: 'Daniel Kassa', source: 'Direct', stage: 'Negotiation', opportunity_value: 18500, priority: 'High', expected_close_date: iso(9), created_at: ts(-3) },
  { id: 'LEAD-3', lead_number: 'LD-103', lead_name: 'TechCorp Annual Retreat', company: 'TechCorp', contact_person: 'John Carter', source: 'Referral', stage: 'Won', opportunity_value: 14200, priority: 'Medium', expected_close_date: iso(-2), created_at: ts(-12) },
];

export const DEMO_CORPORATE_ACCOUNTS: Record<string, any>[] = [
  { id: 'corp-1', company_name: 'TechCorp International', industry: 'Technology', contact_person: 'John Carter', email: 'jcarter@techcorp.com', credit_limit: 50000, status: 'Active' },
  { id: 'corp-2', company_name: 'Ethiopian Airlines', industry: 'Aviation', contact_person: 'Meseret Hailu', email: 'crew@ethiopianairlines.com', credit_limit: 120000, status: 'Active' },
];

export const DEMO_SALES_DASHBOARD_WIDGETS: Record<string, any>[] = [
  { id: 'sw-1', category: 'sales', widget_type: 'kpi', title: 'Pipeline Value', value: '$56,700', change_value: '+18%', sequence: 1, metadata: { icon: 'DollarSign', tone: 'success' } },
  { id: 'sw-2', category: 'sales', widget_type: 'kpi', title: 'Active Leads', value: '14', change_value: '+4', sequence: 2, metadata: { icon: 'Target', tone: 'info' } },
  { id: 'sw-3', category: 'sales', widget_type: 'kpi', title: 'Win Rate', value: '38%', change_value: '+5%', sequence: 3, metadata: { icon: 'Award', tone: 'accent' } },
  { id: 'sw-4', category: 'marketing', widget_type: 'kpi', title: 'Campaign ROI', value: '4.2x', change_value: '+0.6x', sequence: 1, metadata: { icon: 'Megaphone', tone: 'success' } },
  { id: 'sw-5', category: 'marketing', widget_type: 'kpi', title: 'Direct Bookings', value: '42', change_value: '+12%', sequence: 2, metadata: { icon: 'MousePointerClick', tone: 'info' } },
  { id: 'sw-6', category: 'crm', widget_type: 'kpi', title: 'Repeat Guests', value: '64%', change_value: '+3%', sequence: 1, metadata: { icon: 'Heart', tone: 'accent' } },
  { id: 'sw-7', category: 'crm', widget_type: 'kpi', title: 'VIP Accounts', value: '18', change_value: '+2', sequence: 2, metadata: { icon: 'Crown', tone: 'warning' } },
  {
    id: 'sw-trend', category: 'sales', widget_type: 'trend', title: 'Revenue Trend', value: null, change_value: null, sequence: 99,
    metadata: {
      data: [
        { month: 'Aug', corporate: 18000, group: 12000, events: 8500 },
        { month: 'Sep', corporate: 21000, group: 14500, events: 9200 },
        { month: 'Oct', corporate: 24500, group: 16000, events: 11000 },
        { month: 'Nov', corporate: 26800, group: 17200, events: 12400 },
        { month: 'Dec', corporate: 29400, group: 19500, events: 14200 },
      ],
    },
  },
  {
    id: 'sw-seg', category: 'crm', widget_type: 'segment', title: 'Customer Segments', value: null, change_value: null, sequence: 99,
    metadata: {
      data: [
        { name: 'Corporate', value: 45, color: '#6366f1' },
        { name: 'Direct Leisure', value: 30, color: '#10b981' },
        { name: 'Groups & Events', value: 25, color: '#f59e0b' },
      ],
    },
  },
];

export const DEMO_FB_EXEC_DASHBOARD = {
  period: 'today',
  generatedAt: ts(0),
  kpis: {
    todayRevenue: 4820,
    coversServed: 118,
    averageCheck: 40.85,
    grossMarginPct: 68.4,
    foodCostPct: 28.2,
    bevCostPct: 22.5,
    inventoryValue: 18400,
    wasteCost: 64,
    purchaseCommitments: 1280,
    banquetRevenue: 1400,
    roomServiceRevenue: 640,
    guestSatisfaction: 4.8,
    guestSatisfactionCount: 34,
  },
  revenueByOutlet: [
    { outletName: 'Zay Terrace Restaurant', revenue: 2840, percentage: '58.9%' },
    { outletName: 'Bole Sky Lounge & Bar', revenue: 1340, percentage: '27.8%' },
    { outletName: 'In-Room Dining', revenue: 640, percentage: '13.3%' },
  ],
  revenueByMealPeriod: [
    { mealPeriod: 'Breakfast', revenue: 1120, percentage: '23.2%' },
    { mealPeriod: 'Lunch', revenue: 1640, percentage: '34.0%' },
    { mealPeriod: 'Dinner', revenue: 2060, percentage: '42.8%' },
  ],
  weekly: {
    totalRevenue: 29450,
    revenueTrend: [
      { date: iso(-6), label: 'Mon', revenue: 3820 },
      { date: iso(-5), label: 'Tue', revenue: 4100 },
      { date: iso(-4), label: 'Wed', revenue: 3950 },
      { date: iso(-3), label: 'Thu', revenue: 4410 },
      { date: iso(-2), label: 'Fri', revenue: 4680 },
      { date: iso(-1), label: 'Sat', revenue: 5120 },
      { date: iso(0), label: 'Sun', revenue: 4820 },
    ],
    outletNames: ['Zay Terrace Restaurant', 'Bole Sky Lounge & Bar', 'In-Room Dining'],
    mealPeriods: ['Breakfast', 'Lunch', 'Dinner'],
    revenueByOutlet: [
      { outletName: 'Zay Terrace Restaurant', revenue: 17200, percentage: '58.4%' },
      { outletName: 'Bole Sky Lounge & Bar', revenue: 8400, percentage: '28.5%' },
      { outletName: 'In-Room Dining', revenue: 3850, percentage: '13.1%' },
    ],
    revenueByMealPeriod: [
      { mealPeriod: 'Breakfast', revenue: 6800, percentage: '23.1%' },
      { mealPeriod: 'Lunch', revenue: 9950, percentage: '33.8%' },
      { mealPeriod: 'Dinner', revenue: 12700, percentage: '43.1%' },
    ],
  },
  inventoryAlerts: { lowStock: 2, expiring: 1, stockouts: 0 },
  productionStatus: { pendingOrders: 3, inProgress: 4, ready: 2 },
  staffProductivity: { activeStaff: 11, ordersPerStaff: 10.7, avgServiceTimeMin: 14 },
  topSellingItems: [
    { name: 'Special Derek Tibs', quantity: 42, revenue: 756 },
    { name: 'Grilled Nile Perch', quantity: 29, revenue: 638 },
    { name: 'Yirgacheffe Pour-Over', quantity: 64, revenue: 320 },
  ],
  slowMovingItems: [
    { name: 'Artisanal Cheese Board', quantity: 3, revenue: 54 },
  ],
  exceptions: { voidRatePct: 0.8, voidThresholdPct: 2.5, lowInventoryCount: 2, serviceDelays: 1 },
};

// ── Additional Finance, Banquet, B2B, Gift Shop, HK & Inventory Fixtures ─

export const DEMO_FIN_BILLS: Record<string, any>[] = [
  { id: 'BILL-101', bill_number: 'AP-2026-101', vendor_id: 'VND-1', vendor_name: 'Addis Highland Roasters', bill_date: iso(-4), due_date: iso(26), total_amount: 1280, paid_amount: 0, status: 'Approved', currency: 'USD' },
  { id: 'BILL-102', bill_number: 'AP-2026-102', vendor_id: 'VND-2', vendor_name: 'EthioClean Hospitality Supplies', bill_date: iso(-12), due_date: iso(18), total_amount: 940, paid_amount: 940, status: 'Paid', currency: 'USD' },
];

export const DEMO_FIN_FIXED_ASSETS: Record<string, any>[] = [
  { id: 'FA-1', asset_code: 'FA-GEN-01', name: 'Perkins 350kVA Diesel Generator', category: 'Machinery', purchase_date: '2023-01-15', cost: 48000, accumulated_depreciation: 9600, net_book_value: 38400, status: 'Active' },
  { id: 'FA-2', asset_code: 'FA-VAN-01', name: 'Toyota HiAce Executive Shuttle', category: 'Vehicles', purchase_date: '2024-03-10', cost: 52000, accumulated_depreciation: 7800, net_book_value: 44200, status: 'Active' },
];

export const DEMO_BANQUET_BEOS: Record<string, any>[] = [
  { id: 'BEO-1', beo_number: 'BEO-2026-001', event_id: 'EVT-1', event_name: 'TechCorp Annual Summit', event_date: iso(20), venue_name: 'Axum Grand Ballroom', setup_style: 'Theater + Banquet Lunch', guests_count: 140, status: 'Approved' },
];

export const DEMO_BANQUET_TASKS: Record<string, any>[] = [
  { id: 'BT-1', event_id: 'EVT-1', title: 'Confirm AV & Dual Projector Rigging', department: 'Engineering', due_date: iso(18), status: 'In Progress', priority: 'High' },
  { id: 'BT-2', event_id: 'EVT-2', title: 'Prepare Ethiopian Coffee Ceremony Station', department: 'F&B', due_date: iso(5), status: 'Pending', priority: 'Medium' },
];

export const DEMO_GIFT_SHOP_ITEMS: Record<string, any>[] = [
  { id: 'GS-1', sku: 'GS-COF-250', name: 'Yirgacheffe Whole Bean Gift Tin (250g)', category: 'Coffee & Tea', price: 18, stock: 42 },
  { id: 'GS-2', sku: 'GS-SHW-01', name: 'Handwoven Cotton Netela Scarf', category: 'Artisan Crafts', price: 45, stock: 16 },
];

export const DEMO_GIFT_SHOP_SALES: Record<string, any>[] = [
  { id: 'GSS-1', item_name: 'Yirgacheffe Whole Bean Gift Tin (250g)', quantity: 2, total_amount: 36, payment_method: 'Room Charge', room_number: '201', sold_at: ts(0, 10) },
];

export const DEMO_B2B_OPERATORS: Record<string, any>[] = [
  { id: 'B2B-1', name: 'Abyssinia Luxury Tours', code: 'ALT', contact_person: 'Dawit Hailu', email: 'bookings@abyssiniatours.et', commission_pct: 12, status: 'Active' },
  { id: 'B2B-2', name: 'East Africa Safari & MICE', code: 'EASM', contact_person: 'Grace Wanjiku', email: 'groups@easmice.com', commission_pct: 15, status: 'Active' },
];

export const DEMO_INV_RECIPES: Record<string, any>[] = [
  { id: 'REC-1', menu_item_id: 'MENU-1', name: 'Special Derek Tibs', category: 'Main Course', portion_cost: 6.2, selling_price: 18, food_cost_pct: 34.4 },
  { id: 'REC-2', menu_item_id: 'MENU-2', name: 'Grilled Nile Perch', category: 'Main Course', portion_cost: 7.5, selling_price: 22, food_cost_pct: 34.1 },
];

export const DEMO_HK_INSPECTIONS: Record<string, any>[] = [
  { id: 'INSP-1', room_number: '104', inspector: 'Bethlehem Girma', attendant: 'Mekdes Alemu', score: 98, result: 'Pass', inspection_date: iso(0), notes: 'VIP standard met' },
  { id: 'INSP-2', room_number: '301', inspector: 'Bethlehem Girma', attendant: 'Rahel Desta', score: 94, result: 'Pass', inspection_date: iso(-1), notes: 'Clean and ready' },
];

export const DEMO_HK_LOST_FOUND: Record<string, any>[] = [
  { id: 'LF-1', item_name: 'USB-C MacBook Charger', found_location: 'Room 103', found_by: 'Mekdes Alemu', found_date: iso(-1), status: 'In Storage', guest_name: 'Samuel Haile' },
];

export const DEMO_HK_LAUNDRY: Record<string, any>[] = [
  { id: 'LND-1', name: 'Business Suit Dry Clean', category: 'Guest', service_type: 'Dry Clean', pieces: 2, price: 24, status: 'Ready', guest_name: 'John Carter', room_number: '301', timestamp: ts(0, 9) },
];

export const DEMO_ADMIN_REPORTS: Record<string, any>[] = [
  { id: 'adm-users', dataset: 'system_users', dataset_label: 'System Users', date_column: 'created_at', category: 'Administration', name: 'User & Access Directory', description: 'Active ERP user accounts, roles, and login status.', last_run: ts(0, 6), status: 'Ready', format: 'Excel', frequency: 'Daily' },
  { id: 'adm-audit', dataset: 'audit_logs', dataset_label: 'Audit Trail', date_column: 'created_at', category: 'Compliance', name: 'System Audit Log', description: 'Security, check-in, payment, and configuration audit events.', last_run: ts(0, 6), status: 'Ready', format: 'CSV', frequency: 'Daily' },
  { id: 'adm-reservations', dataset: 'reservations', dataset_label: 'Reservations', date_column: 'created_at', category: 'Operations', name: 'Reservation Activity Extract', description: 'All bookings, channels, and occupancy activity.', last_run: ts(-1, 18), status: 'Ready', format: 'Excel', frequency: 'Weekly' },
  { id: 'adm-folios', dataset: 'folios', dataset_label: 'Guest Folios', date_column: 'created_at', category: 'Finance', name: 'Folio & Settlement Register', description: 'Open and settled guest folios with balances.', last_run: ts(-1, 18), status: 'Scheduled', format: 'PDF', frequency: 'Daily' },
];

export const DEMO_FIN_REPORTS: Record<string, any>[] = [
  { id: 'fin-pl', report_key: 'pl', category: 'Financial Statements', name: 'Profit & Loss Statement', description: 'Operating revenue, departmental costs, and GOP.', last_run: ts(0, 5), status: 'Ready', format: 'PDF', frequency: 'Monthly' },
  { id: 'fin-bs', report_key: 'bs', category: 'Financial Statements', name: 'Balance Sheet', description: 'Assets, liabilities, and equity position.', last_run: ts(0, 5), status: 'Ready', format: 'PDF', frequency: 'Monthly' },
  { id: 'fin-cf', report_key: 'cf', category: 'Financial Statements', name: 'Cash Flow Statement', description: 'Operating, investing, and financing cash flows.', last_run: ts(0, 5), status: 'Ready', format: 'PDF', frequency: 'Monthly' },
  { id: 'fin-equity', report_key: 'equity', category: 'Financial Statements', name: 'Changes in Equity', description: 'Changes in equity statement.', last_run: ts(0, 5), status: 'Ready', format: 'PDF', frequency: 'Quarterly' },
  { id: 'fin-tb', report_key: 'tb', category: 'General Ledger', name: 'Trial Balance', description: 'Debit and credit balances across all GL accounts.', last_run: ts(0, 5), status: 'Ready', format: 'Excel', frequency: 'Daily' },
  { id: 'fin-je', report_key: 'je_register', category: 'General Ledger', name: 'Journal Entry Register', description: 'Posted and pending journal entries.', last_run: ts(0, 5), status: 'Ready', format: 'Excel', frequency: 'Daily' },
  { id: 'fin-ar', report_key: 'ar_aging', category: 'Receivables & Payables', name: 'AR Aging Summary', description: 'Outstanding guest and corporate receivables.', last_run: ts(-1, 17), status: 'Ready', format: 'Excel', frequency: 'Weekly' },
  { id: 'fin-ap', report_key: 'ap_aging', category: 'Receivables & Payables', name: 'AP Aging Summary', description: 'Vendor bills due and payment schedule.', last_run: ts(-1, 17), status: 'Ready', format: 'Excel', frequency: 'Weekly' },
  { id: 'fin-vat', report_key: 'vat_report', category: 'Tax & Compliance', name: 'VAT & Tax Summary', description: 'ERCA VAT collected on room and F&B charges.', last_run: ts(-2, 12), status: 'Scheduled', format: 'PDF', frequency: 'Monthly' },
];

export const DEMO_RMS_REPORTS: Record<string, any>[] = [
  { id: 'rms-pace', category: 'pace', name: 'Booking Pace & Pickup', description: 'On-the-books occupancy and ADR by arrival window.', last_run: ts(0, 6), status: 'Ready', format: 'Excel', frequency: 'Daily' },
  { id: 'rms-revpar', category: 'performance', name: 'ADR & RevPAR Performance', description: 'Room type yield, ADR, and RevPAR breakdown.', last_run: ts(0, 6), status: 'Ready', format: 'PDF', frequency: 'Daily' },
  { id: 'rms-channel', category: 'channel', name: 'Channel Mix & Net Yield', description: 'Direct vs OTA bookings and revenue share.', last_run: ts(-1, 8), status: 'Ready', format: 'Excel', frequency: 'Weekly' },
];

export const DEMO_SEC_REPORTS: Record<string, any>[] = [
  { id: 'sec-incidents', category: 'incidents', name: 'Security Incident Log', description: 'All reported incidents, severity, and resolution status.', last_run: ts(0, 6), status: 'Ready', format: 'PDF', frequency: 'Daily' },
  { id: 'sec-patrols', category: 'patrols', name: 'Guard Patrol Compliance', description: 'Checkpoint completion rates across shifts.', last_run: ts(0, 6), status: 'Ready', format: 'Excel', frequency: 'Daily' },
  { id: 'sec-visitors', category: 'access', name: 'Visitor & Contractor Register', description: 'Gate check-in/out logs and badge issuance.', last_run: ts(-1, 19), status: 'Ready', format: 'CSV', frequency: 'Daily' },
];

export const DEMO_CONCIERGE_REPORTS: Record<string, any>[] = [
  { id: 'conc-requests', category: 'requests', name: 'Concierge Request Log', description: 'Guest requests by type, priority, and turnaround.', last_run: ts(0, 7), status: 'Ready', format: 'Excel', frequency: 'Daily' },
  { id: 'conc-vip', category: 'vip', name: 'VIP In-House & Arrivals', description: 'VIP guest preferences, special requests, and stays.', last_run: ts(0, 7), status: 'Ready', format: 'PDF', frequency: 'Daily' },
  { id: 'conc-comms', category: 'communications', name: 'Guest Communications Summary', description: 'Inbound/outbound portal and email guest messages.', last_run: ts(-1, 16), status: 'Ready', format: 'CSV', frequency: 'Weekly' },
];

export const DEMO_SPA_REPORTS: Record<string, any>[] = [
  { id: 'spa-revenue', category: 'revenue', name: 'Spa Revenue by Treatment', description: 'Treatment bookings, revenue, and average ticket.', last_run: ts(0, 7), status: 'Ready', format: 'PDF', frequency: 'Daily' },
  { id: 'spa-occupancy', category: 'occupancy', name: 'Treatment Room Utilization', description: 'Room availability and active treatment schedules.', last_run: ts(0, 7), status: 'Ready', format: 'Excel', frequency: 'Daily' },
  { id: 'spa-therapist', category: 'therapists', name: 'Therapist Productivity', description: 'Appointments completed and utilization per therapist.', last_run: ts(-1, 18), status: 'Ready', format: 'Excel', frequency: 'Weekly' },
];

export const DEMO_TRANSPORT_REPORTS: Record<string, any>[] = [
  { id: 'tr-trips', category: 'trips', name: 'Transfer & Trip Log', description: 'Airport pickups, drop-offs, and city shuttle rides.', last_run: ts(0, 7), status: 'Ready', format: 'Excel', frequency: 'Daily' },
  { id: 'tr-fleet', category: 'fleet', name: 'Fleet Utilization & Status', description: 'Vehicle availability, assignments, and mileage.', last_run: ts(0, 7), status: 'Ready', format: 'PDF', frequency: 'Weekly' },
  { id: 'tr-drivers', category: 'drivers', name: 'Driver Dispatch Summary', description: 'Active drivers, trip counts, and on-time rate.', last_run: ts(-1, 18), status: 'Ready', format: 'CSV', frequency: 'Weekly' },
];

export const DEMO_BANQUET_REPORTS: Record<string, any>[] = [
  { id: 'be-summary', category: 'event_summary', name: 'Event Summary Report', description: 'Bookings by status, type, and expected attendance.', last_run: ts(0, 6), status: 'Ready', format: 'PDF', frequency: 'Weekly' },
  { id: 'be-revenue', category: 'revenue', name: 'Banquet Revenue & Collections', description: 'Event totals, deposits collected, and balances due.', last_run: ts(0, 6), status: 'Ready', format: 'Excel', frequency: 'Monthly' },
  { id: 'be-occupancy', category: 'occupancy', name: 'Attendance & Capacity Utilization', description: 'Expected vs actual attendance across events.', last_run: ts(-1, 15), status: 'Ready', format: 'Excel', frequency: 'Monthly' },
  { id: 'be-resource', category: 'resource', name: 'Venue & BEO Resource Allocation', description: 'Hall bookings, BEO readiness, and task completion.', last_run: ts(-1, 15), status: 'Ready', format: 'PDF', frequency: 'Weekly' },
];

export const DEMO_BANQUET_GENERATED_REPORTS: Record<string, any>[] = [
  {
    id: 'be-gen-1',
    report_name: `Event Summary Report — ${iso(-30)} to ${iso(0)}`,
    report_type: 'Event Summary',
    date_range_start: iso(-30),
    date_range_end: iso(0),
    status: 'Completed',
    generated_at: ts(0, 6),
    summary: { totalEvents: 2, confirmed: 1, tentative: 1, totalRevenue: 24500 },
  },
];

export const DEMO_HR_REPORTS: Record<string, any>[] = [
  { id: 'hr-headcount', category: 'Workforce', name: 'Headcount by Department', description: 'Active employees, roles, and department distribution.', last_run: ts(0, 6), status: 'Ready', format: 'Excel', frequency: 'Monthly' },
  { id: 'hr-attendance', category: 'Attendance', name: 'Daily Attendance & Punctuality', description: 'Shift check-in status and attendance rate.', last_run: ts(0, 6), status: 'Ready', format: 'CSV', frequency: 'Daily' },
  { id: 'hr-leave', category: 'Leave', name: 'Leave Requests & Balances', description: 'Pending and approved employee leave requests.', last_run: ts(-1, 14), status: 'Ready', format: 'PDF', frequency: 'Weekly' },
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
  folios: DEMO_FOLIOS,
  folio_lines: DEMO_FOLIO_LINES,
  folio_payments: DEMO_FOLIO_PAYMENTS,
  guest_requests: DEMO_GUEST_REQUESTS,
  guest_communications: DEMO_GUEST_COMMUNICATIONS,
  notifications: DEMO_NOTIFICATIONS,
  housekeeping_task_mgmt: DEMO_HK_TASKS,
  hk_dashboard_alerts: DEMO_HK_ALERTS,
  hk_linen_stock: DEMO_HK_LINEN,
  hk_amenity_stock: DEMO_HK_AMENITIES,
  housekeeping_maintenance_issues: DEMO_HK_MAINTENANCE,
  work_orders: DEMO_WORK_ORDERS,
  work_requests: DEMO_WORK_REQUESTS,
  pm_schedules: DEMO_PM_SCHEDULES,
  eng_equipment: DEMO_ENG_EQUIPMENT,
  eng_spare_parts: DEMO_ENG_SPARE_PARTS,
  eng_dashboard_alerts: DEMO_ENG_ALERTS,
  fb_outlets: DEMO_FB_OUTLETS,
  menu_items: DEMO_MENU_ITEMS,
  fb_tables: DEMO_FB_TABLES,
  fb_orders: DEMO_FB_ORDERS,
  fb_room_service_orders: DEMO_ROOM_SERVICE_ORDERS,
  uinv_stores: DEMO_UINV_STORES,
  uinv_items: DEMO_UINV_ITEMS,
  uinv_stock_balances: DEMO_UINV_BALANCES,
  uinv_stock_ledger: DEMO_UINV_LEDGER,
  uinv_consumption_stats: DEMO_UINV_CONSUMPTION,
  proc_vendors: DEMO_PROC_VENDORS,
  proc_suppliers: DEMO_PROC_VENDORS,
  proc_requisitions: DEMO_PROC_REQUISITIONS,
  proc_purchase_orders: DEMO_PROC_POS,
  proc_rfqs: DEMO_PROC_RFQS,
  proc_contracts: DEMO_PROC_CONTRACTS,
  proc_budgets: DEMO_PROC_BUDGETS,
  proc_deliveries: DEMO_PROC_DELIVERIES,
  proc_savings: DEMO_PROC_SAVINGS,
  proc_reports: DEMO_PROC_REPORTS,
  hk_reports: DEMO_HK_REPORTS,
  hk_staff: DEMO_HK_STAFF,
  room_inspections: DEMO_HK_INSPECTIONS,
  hk_lost_found: DEMO_HK_LOST_FOUND,
  hk_laundry: DEMO_HK_LAUNDRY,
  eng_reports: DEMO_ENG_REPORTS,
  fb_reports: DEMO_FB_REPORTS,
  ops_reports: DEMO_OPS_REPORTS,
  fin_chart_of_accounts: DEMO_COA,
  fin_journals: DEMO_JOURNALS,
  fin_ap_bills: DEMO_FIN_BILLS,
  fin_fixed_assets: DEMO_FIN_FIXED_ASSETS,
  banquet_beos: DEMO_BANQUET_BEOS,
  banquet_tasks: DEMO_BANQUET_TASKS,
  gift_shop_items: DEMO_GIFT_SHOP_ITEMS,
  gift_shop_sales: DEMO_GIFT_SHOP_SALES,
  b2b_operators: DEMO_B2B_OPERATORS,
  recipes: DEMO_INV_RECIPES,
  audit_logs: DEMO_AUDIT_LOGS,
  cashier_shifts: DEMO_CASHIER_SHIFTS,
  channels: DEMO_CHANNELS,
  hr_employees: DEMO_EMPLOYEES,
  hr_leave_requests: DEMO_LEAVE_REQUESTS,
  hr_attendance: DEMO_ATTENDANCE,
  sec_incidents: DEMO_SEC_INCIDENTS,
  sec_patrols: DEMO_SEC_PATROLS,
  sec_visitor_logs: DEMO_SEC_VISITORS,
  transport_vehicles: DEMO_VEHICLES,
  transport_drivers: DEMO_DRIVERS,
  transport_requests: DEMO_TRANSPORT_REQUESTS,
  spa_treatments: DEMO_SPA_TREATMENTS,
  spa_therapists: DEMO_SPA_THERAPISTS,
  spa_appointments: DEMO_SPA_APPOINTMENTS,
  banquet_venues: DEMO_BANQUET_VENUES,
  banquet_events: DEMO_BANQUET_EVENTS,
  sales_leads: DEMO_SALES_LEADS,
  admin_reports: DEMO_ADMIN_REPORTS,
  fin_reports: DEMO_FIN_REPORTS,
  rms_reports: DEMO_RMS_REPORTS,
  sec_reports: DEMO_SEC_REPORTS,
  concierge_reports: DEMO_CONCIERGE_REPORTS,
  spa_reports: DEMO_SPA_REPORTS,
  transport_reports: DEMO_TRANSPORT_REPORTS,
  banquet_reports: DEMO_BANQUET_REPORTS,
  banquet_generated_reports: DEMO_BANQUET_GENERATED_REPORTS,
  hr_reports: DEMO_HR_REPORTS,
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
