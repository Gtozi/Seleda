/**
 * Comprehensive seed script for the "sample" tenant (sample.seledabet.com).
 * Populates every major ERP module & Guest Portal with realistic, interconnected data.
 *
 * Idempotent: uses deterministic UUIDs and upserts so it can be re-run safely.
 *
 * Run: npx tsx scripts/seed-sample-tenant.ts
 */
import '../src/server/env';
import bcrypt from 'bcryptjs';
import { supabaseAdmin } from '../src/server/supabaseAdmin';

if (!supabaseAdmin) {
  console.error('[SEED] supabaseAdmin is not configured. Check .env');
  process.exit(1);
}

const db = supabaseAdmin;

/** Deterministic UUID generator scoped to our sample tenant namespace. */
const id = (group: number, seq: number): string => {
  const g = group.toString(16).padStart(4, '0');
  const s = seq.toString(16).padStart(12, '0');
  return `889ac3e0-${g}-4000-8000-${s}`;
};

const dayOffset = (days: number): string => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};

const isoOffset = (days: number, hours = 12): string => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hours, 0, 0, 0);
  return d.toISOString();
};

const results: { section: string; ok: boolean; count?: number; error?: string }[] = [];

async function seedSection(name: string, fn: () => Promise<number>) {
  try {
    const count = await fn();
    results.push({ section: name, ok: true, count });
    console.log(`  ✓ ${name} (${count} rows)`);
  } catch (err: any) {
    const msg = err?.message || String(err);
    results.push({ section: name, ok: false, error: msg });
    console.error(`  ✗ ${name}: ${msg}`);
  }
}

async function upsertRows(table: string, rows: Record<string, any>[], onConflict = 'id'): Promise<number> {
  if (!rows.length) return 0;
  const { error } = await db.from(table).upsert(rows, { onConflict });
  if (error) throw new Error(`${table}: ${error.message}`);
  return rows.length;
}

async function main() {
  console.log('\n=== Seeding "sample" tenant (sample.seledabet.com) ===\n');

  // 1. Verify tenant exists
  const { data: tenant, error: tenantErr } = await db
    .from('tenants')
    .select('id, name, code, status, currency')
    .ilike('code', 'sample')
    .maybeSingle();

  if (tenantErr || !tenant) {
    console.error('Tenant "sample" not found:', tenantErr?.message);
    process.exit(1);
  }

  const TID = tenant.id;
  console.log(`Tenant found: ${tenant.name} (${tenant.code}) -> ${TID}\n`);

  const now = new Date().toISOString();
  const orgId = id(0x0001, 1);
  const prop1 = id(0x0002, 1); // Sample Grand Hotel & Spa
  const prop2 = id(0x0002, 2); // Sample Lakeview Resort

  // 2. Organization & Properties
  await seedSection('Organization & Properties', async () => {
    let total = 0;
    total += await upsertRows('organizations', [
      {
        id: orgId,
        org_name: 'Sample Hospitality Group',
        org_code: 'SAMPLE',
        description: 'Sample multi-property hospitality group for full webapp testing',
        contact_email: 'info@sample.seledabet.com',
        contact_phone: '+251 11 555 0100',
        billing_address: { street: 'Bole Road, Woreda 03', city: 'Addis Ababa', country: 'Ethiopia' },
        is_active: true,
        metadata: { currency: 'ETB', timezone: 'Africa/Addis_Ababa' },
      },
    ]);

    total += await upsertRows('properties', [
      {
        id: prop1,
        organization_id: orgId,
        tenant_id: TID,
        property_name: 'Sample Grand Hotel & Spa',
        property_code: 'SGH',
        property_type: 'Hotel',
        star_rating: 5,
        address: { street: 'Bole Medhanialem', city: 'Addis Ababa', country: 'Ethiopia' },
        location_lat: 8.9974,
        location_lng: 38.7892,
        timezone: 'Africa/Addis_Ababa',
        currency_code: 'ETB',
        contact_email: 'reservations@sample.seledabet.com',
        contact_phone: '+251 11 555 0101',
        is_active: true,
        metadata: {
          check_in_time: '14:00',
          check_out_time: '11:00',
          emergency_contacts: [{ label: 'Front Desk 24/7', phone: '+251 11 555 0101' }, { label: 'Security', phone: '+251 11 555 0911' }],
        },
      },
      {
        id: prop2,
        organization_id: orgId,
        tenant_id: TID,
        property_name: 'Sample Lakeview Resort',
        property_code: 'SLR',
        property_type: 'Resort',
        star_rating: 4,
        address: { street: 'Lake Hawassa Shore', city: 'Hawassa', country: 'Ethiopia' },
        location_lat: 7.0504,
        location_lng: 38.4955,
        timezone: 'Africa/Addis_Ababa',
        currency_code: 'ETB',
        contact_email: 'lakeview@sample.seledabet.com',
        contact_phone: '+251 46 220 0202',
        is_active: true,
        metadata: { check_in_time: '14:00', check_out_time: '11:00' },
      },
    ]);
    return total;
  });

  // 3. System Users & Tenant User Assignments
  const passwordHash = await bcrypt.hash('Sample@2026!', 10);
  const staffUsers = [
    { id: id(0x0003, 1), name: 'Sample Admin', email: 'admin@sample.seledabet.com', username: 'sample_admin', role: 'admin', department: 'Administration', avatar_initials: 'SA' },
    { id: id(0x0003, 2), name: 'Dawit Mekonnen', email: 'gm@sample.seledabet.com', username: 'sample_gm', role: 'general_manager', department: 'Executive', avatar_initials: 'DM' },
    { id: id(0x0003, 3), name: 'Selamawit Tadesse', email: 'fo@sample.seledabet.com', username: 'sample_fo', role: 'fo_manager', department: 'Front Office', avatar_initials: 'ST' },
    { id: id(0x0003, 4), name: 'Tigist Bekele', email: 'hk@sample.seledabet.com', username: 'sample_hk', role: 'hk_manager', department: 'Housekeeping', avatar_initials: 'TB' },
    { id: id(0x0003, 5), name: 'Yohannes Girma', email: 'fb@sample.seledabet.com', username: 'sample_fb', role: 'f&b', department: 'Food & Beverage', avatar_initials: 'YG' },
    { id: id(0x0003, 6), name: 'Rahel Desta', email: 'finance@sample.seledabet.com', username: 'sample_fin', role: 'finance_manager', department: 'Finance', avatar_initials: 'RD' },
    { id: id(0x0003, 7), name: 'Bereket Alemu', email: 'inv@sample.seledabet.com', username: 'sample_inv', role: 'inv_manager', department: 'Inventory', avatar_initials: 'BA' },
    { id: id(0x0003, 8), name: 'Meron Hailu', email: 'proc@sample.seledabet.com', username: 'sample_proc', role: 'proc_manager', department: 'Procurement', avatar_initials: 'MH' },
    { id: id(0x0003, 9), name: 'Kidist Tesfaye', email: 'sales@sample.seledabet.com', username: 'sample_sales', role: 'sales_manager', department: 'Sales & Events', avatar_initials: 'KT' },
    { id: id(0x0003, 10), name: 'Abebe Kebede', email: 'ops@sample.seledabet.com', username: 'sample_ops', role: 'ops_manager', department: 'Operations', avatar_initials: 'AK' },
    { id: id(0x0003, 11), name: 'Henok Solomon', email: 'eng@sample.seledabet.com', username: 'sample_eng', role: 'maintenance', department: 'Engineering', avatar_initials: 'HS' },
    { id: id(0x0003, 12), name: 'Tewodros Assefa', email: 'transport@sample.seledabet.com', username: 'sample_tr', role: 'transportation', department: 'Transportation', avatar_initials: 'TA' },
  ];

  await seedSection('Staff Users & Tenant Assignments', async () => {
    let total = 0;
    total += await upsertRows(
      'system_users',
      staffUsers.map((u) => ({
        ...u,
        status: 'Active',
        role_description: u.role,
        password_hash: passwordHash,
        password_updated_at: now,
        force_password_change: false,
        failed_login_count: 0,
        mfa_enabled: false,
        manager_pin_attempts: 0,
        property_id: prop1,
        security_settings: {},
        data_restrictions: {},
        allowed_tabs: [],
        allowed_settings: [],
        permission_matrix: {},
      }))
    );

    const assignments = staffUsers.map((u, idx) => ({
      id: id(0x0004, idx + 1),
      tenant_id: TID,
      user_id: u.id,
      is_default: true,
      is_super_admin: false,
    }));

    // Also link existing superadmin@hotel.com if present
    const { data: superAdmin } = await db
      .from('system_users')
      .select('id')
      .eq('email', 'superadmin@hotel.com')
      .maybeSingle();

    if (superAdmin) {
      assignments.push({
        id: id(0x0004, 99),
        tenant_id: TID,
        user_id: superAdmin.id,
        is_default: false,
        is_super_admin: true,
      });
    }

    total += await upsertRows('tenant_user_assignments', assignments, 'tenant_id,user_id');
    return total;
  });

  // 4. Room Types & Rooms
  const rtStandard = id(0x0005, 1);
  const rtDeluxe = id(0x0005, 2);
  const rtExec = id(0x0005, 3);
  const rtPres = id(0x0005, 4);
  const rtBungalow = id(0x0005, 5);
  const rtLakeSuite = id(0x0005, 6);

  await seedSection('Room Types & Rooms', async () => {
    let total = 0;
    total += await upsertRows('room_types', [
      { id: rtStandard, property_id: prop1, tenant_id: TID, name: 'Standard King', description: 'Comfortable king room with city view', base_price: 4500, max_occupancy: 2, bed_configuration: '1 King Bed', room_size_sqft: 320, amenities: ['Wi-Fi', 'Smart TV', 'Coffee Maker', 'Rain Shower', 'Safe'], is_active: true, display_order: 1, created_at: now, updated_at: now },
      { id: rtDeluxe, property_id: prop1, tenant_id: TID, name: 'Deluxe Twin', description: 'Spacious twin room with balcony', base_price: 6200, max_occupancy: 3, bed_configuration: '2 Queen Beds', room_size_sqft: 420, amenities: ['Wi-Fi', 'Smart TV', 'Minibar', 'Balcony', 'Bathtub'], is_active: true, display_order: 2, created_at: now, updated_at: now },
      { id: rtExec, property_id: prop1, tenant_id: TID, name: 'Executive Suite', description: 'Separate living area and executive lounge access', base_price: 11500, max_occupancy: 4, bed_configuration: '1 King Bed + Sofa Bed', room_size_sqft: 680, amenities: ['Wi-Fi', 'Lounge Access', 'Espresso Machine', 'Jacuzzi', 'Workspace'], is_active: true, display_order: 3, created_at: now, updated_at: now },
      { id: rtPres, property_id: prop1, tenant_id: TID, name: 'Presidential Suite', description: 'Top-floor panoramic suite with private dining', base_price: 25000, max_occupancy: 4, bed_configuration: '1 King Bed + Guest Room', room_size_sqft: 1200, amenities: ['Wi-Fi', 'Butler Service', 'Private Terrace', 'Kitchenette', 'Jacuzzi'], is_active: true, display_order: 4, created_at: now, updated_at: now },
      { id: rtBungalow, property_id: prop2, tenant_id: TID, name: 'Garden Bungalow', description: 'Private garden cottage steps from the lake', base_price: 5500, max_occupancy: 2, bed_configuration: '1 King Bed', room_size_sqft: 450, amenities: ['Wi-Fi', 'Patio', 'Hammock', 'Minibar'], is_active: true, display_order: 1, created_at: now, updated_at: now },
      { id: rtLakeSuite, property_id: prop2, tenant_id: TID, name: 'Lakefront Suite', description: 'Panoramic Lake Hawassa view with private deck', base_price: 9800, max_occupancy: 3, bed_configuration: '1 King Bed', room_size_sqft: 700, amenities: ['Wi-Fi', 'Private Deck', 'Soaking Tub', 'Espresso Machine'], is_active: true, display_order: 2, created_at: now, updated_at: now },
    ]);

    const rooms: Record<string, any>[] = [];
    const prop1Specs = [
      { floor: 1, type: 'Standard King', rtId: rtStandard, rate: 4500, statuses: ['Occupied Clean', 'Vacant Clean', 'Vacant Dirty', 'Vacant Clean', 'Occupied Clean', 'Vacant Clean'] },
      { floor: 2, type: 'Deluxe Twin', rtId: rtDeluxe, rate: 6200, statuses: ['Occupied Clean', 'Vacant Clean', 'Vacant Clean', 'Vacant Dirty', 'Vacant Clean', 'Out of Order'] },
      { floor: 3, type: 'Executive Suite', rtId: rtExec, rate: 11500, statuses: ['Occupied Clean', 'Vacant Clean', 'Vacant Clean', 'Vacant Dirty', 'Vacant Clean', 'Vacant Clean'] },
      { floor: 4, type: 'Presidential Suite', rtId: rtPres, rate: 25000, statuses: ['Vacant Clean', 'Vacant Clean', 'Vacant Clean', 'Occupied Clean', 'Vacant Clean', 'Vacant Clean'] },
    ];
    let seq = 1;
    for (const spec of prop1Specs) {
      for (let i = 1; i <= 6; i++) {
        const num = `${spec.floor}0${i}`;
        rooms.push({
          id: id(0x0006, seq++),
          property_id: prop1,
          tenant_id: TID,
          number: num,
          type: spec.type,
          room_type_id: spec.rtId,
          floor: spec.floor,
          status: spec.statuses[i - 1],
          rate: spec.rate,
          features: ['AC', 'Wi-Fi', 'Safe', 'Smart TV'],
        });
      }
    }
    // Property 2 rooms
    for (let i = 1; i <= 6; i++) {
      rooms.push({
        id: id(0x0006, seq++),
        property_id: prop2,
        tenant_id: TID,
        number: `L10${i}`,
        type: 'Garden Bungalow',
        room_type_id: rtBungalow,
        floor: 1,
        status: i === 1 ? 'Occupied Clean' : 'Vacant Clean',
        rate: 5500,
        features: ['AC', 'Wi-Fi', 'Patio'],
      });
    }
    for (let i = 1; i <= 4; i++) {
      rooms.push({
        id: id(0x0006, seq++),
        property_id: prop2,
        tenant_id: TID,
        number: `L20${i}`,
        type: 'Lakefront Suite',
        room_type_id: rtLakeSuite,
        floor: 2,
        status: 'Vacant Clean',
        rate: 9800,
        features: ['AC', 'Wi-Fi', 'Lake View', 'Private Deck'],
      });
    }

    total += await upsertRows('rooms', rooms);
    return total;
  });

  // 5. Revenue Management (Seasons, Rate Plans, Packages, Yield, Promos, Forecasts)
  const rpBar = id(0x0007, 1);
  const rpCorp = id(0x0007, 2);
  const rpBfast = id(0x0007, 3);
  const pkgSpa = id(0x0008, 1);
  const pkgAirport = id(0x0008, 2);

  await seedSection('Revenue Management & Pricing', async () => {
    let total = 0;
    total += await upsertRows('seasons', [
      { id: id(0x0009, 1), property_id: prop1, tenant_id: TID, name: 'High Season (Meskel & Timkat)', start_month: 9, start_day: 15, end_month: 1, end_day: 31, multiplier: 1.25 },
      { id: id(0x0009, 2), property_id: prop1, tenant_id: TID, name: 'Shoulder Season', start_month: 2, start_day: 1, end_month: 5, end_day: 31, multiplier: 1.0 },
      { id: id(0x0009, 3), property_id: prop1, tenant_id: TID, name: 'Green Season', start_month: 6, start_day: 1, end_month: 9, end_day: 14, multiplier: 0.85 },
    ]);

    total += await upsertRows('rate_plans', [
      { id: rpBar, property_id: prop1, tenant_id: TID, name: 'Best Available Rate (BAR)', description: 'Flexible daily rate with free 24h cancellation', base_modifier: 1.0, min_stay: 1, max_stay: 30, cancellation_policy: 'Free cancellation up to 24h before check-in', applicable_room_types: ['Standard King', 'Deluxe Twin', 'Executive Suite', 'Presidential Suite'], active: true },
      { id: rpCorp, property_id: prop1, tenant_id: TID, name: 'Corporate Negotiated', description: '15% off BAR for contracted corporate accounts', base_modifier: 0.85, min_stay: 1, max_stay: 60, cancellation_policy: 'Same-day 6PM release', applicable_room_types: ['Standard King', 'Deluxe Twin', 'Executive Suite'], active: true },
      { id: rpBfast, property_id: prop1, tenant_id: TID, name: 'Bed & Breakfast', description: 'Includes full buffet breakfast at Saffron', base_modifier: 1.12, min_stay: 1, max_stay: 30, cancellation_policy: 'Free cancellation up to 48h before check-in', applicable_room_types: ['Standard King', 'Deluxe Twin', 'Executive Suite'], active: true },
    ]);

    total += await upsertRows('packages', [
      { id: pkgSpa, property_id: prop1, tenant_id: TID, name: 'Wellness & Spa Escape', description: '60-min Swedish massage + breakfast for two', price: 3200, type: 'wellness', charge_frequency: 'once', applicable_room_types: ['Deluxe Twin', 'Executive Suite', 'Presidential Suite'], amenities: ['60-min Massage', 'Sauna Access', 'Breakfast'] },
      { id: pkgAirport, property_id: prop1, tenant_id: TID, name: 'VIP Airport Transfer', description: 'Round-trip Bole Airport VIP sedan pickup', price: 1800, type: 'business', charge_frequency: 'once', applicable_room_types: ['Standard King', 'Deluxe Twin', 'Executive Suite', 'Presidential Suite'], amenities: ['Airport Pickup', 'Airport Dropoff'] },
    ]);

    total += await upsertRows('yield_policies', [
      { id: id(0x000a, 1), property_id: prop1, tenant_id: TID, name: 'Standard Dynamic Yield', description: 'Automatic +10% when occupancy > 80%', multiplier: 1.1, is_default: true },
      { id: id(0x000a, 2), property_id: prop1, tenant_id: TID, name: 'High Demand Surge', description: 'Summit & conference compression pricing', multiplier: 1.35, is_default: false },
    ]);

    total += await upsertRows('rms_promotions', [
      { id: id(0x000b, 1), property_id: prop1, tenant_id: TID, name: 'Weekend Escape 15%', code: 'WEEKEND15', promo_type: 'Percentage', discount: 15, status: 'Active', start_date: dayOffset(-15), end_date: dayOffset(60), bookings: 18, revenue: 215000, incremental_revenue: 68000, roi: 320, target_segment: 'Leisure' },
      { id: id(0x000b, 2), property_id: prop1, tenant_id: TID, name: 'Early Bird 20%', code: 'EARLY20', promo_type: 'Percentage', discount: 20, status: 'Active', start_date: dayOffset(-30), end_date: dayOffset(90), bookings: 24, revenue: 310000, incremental_revenue: 95000, roi: 410, target_segment: 'Online' },
    ]);

    return total;
  });

  // 6. Corporate Accounts & Guests
  const corp1 = id(0x000c, 1);
  const corp2 = id(0x000c, 2);
  const corp3 = id(0x000c, 3);

  const guestIds = Array.from({ length: 10 }, (_, i) => id(0x000d, i + 1));

  await seedSection('Corporate Accounts & Guests', async () => {
    let total = 0;
    total += await upsertRows('corporate_accounts', [
      { id: corp1, property_id: prop1, tenant_id: TID, company_name: 'Ethiopian Airlines Group', contact_person: 'Mulugeta Alemu', contact_email: 'crew.hotels@ethiopianairlines.com', contact_phone: '+251 11 555 1001', discount_percent: 15, active_bookings: 4, unpaid_balance: 85000, credit_limit: 500000, credit_terms: 'Net 30', billing_address: 'Bole International Airport, Addis Ababa', tax_id: 'TIN-ET-001', industry: 'Airlines', notes: 'Crew & executive travel' },
      { id: corp2, property_id: prop1, tenant_id: TID, company_name: 'African Union Commission', contact_person: 'Amina Diallo', contact_email: 'protocol@au-commission.org', contact_phone: '+251 11 551 7700', discount_percent: 12, active_bookings: 3, unpaid_balance: 142000, credit_limit: 1000000, credit_terms: 'Net 45', billing_address: 'Roosevelt St, Addis Ababa', tax_id: 'TIN-AU-002', industry: 'Diplomatic', notes: 'Summit delegates & conferences' },
      { id: corp3, property_id: prop1, tenant_id: TID, company_name: 'Safaricom Ethiopia', contact_person: 'Daniel Hailu', contact_email: 'travel@safaricom.et', contact_phone: '+251 70 000 1000', discount_percent: 10, active_bookings: 2, unpaid_balance: 45000, credit_limit: 350000, credit_terms: 'Net 30', billing_address: 'Kazanchis, Addis Ababa', tax_id: 'TIN-SF-003', industry: 'Telecom', notes: 'Visiting consultants' },
    ]);

    const guests = [
      { id: guestIds[0], name: 'Dr. Elena Rostova', first_name: 'Elena', last_name: 'Rostova', email: 'elena.rostova@example.com', phone: '+41 79 555 0101', status: 'VIP', loyalty_points: 12400, total_spend: 185000, nationality: 'Switzerland', city: 'Geneva', country: 'Switzerland', preferences: { bedType: 'King', pillowType: 'Memory Foam', dietary: 'Vegetarian', language: 'English', floorPreference: 'High Floor' }, identification_doc: { type: 'Passport', number: 'CH-8849201' }, is_primary_contact: true, force_password_change: false, property_id: prop1, tenant_id: TID },
      { id: guestIds[1], name: 'Samuel Tesfaye', first_name: 'Samuel', last_name: 'Tesfaye', email: 'samuel.t@example.et', phone: '+251 911 234 567', status: 'Loyalty Member', loyalty_points: 6200, total_spend: 92000, nationality: 'Ethiopia', city: 'Addis Ababa', country: 'Ethiopia', preferences: { bedType: 'King', pillowType: 'Feather', dietary: 'None', language: 'Amharic' }, identification_doc: { type: 'National ID', number: 'ET-1122334' }, is_primary_contact: true, force_password_change: false, property_id: prop1, tenant_id: TID },
      { id: guestIds[2], name: 'Marcus Vance', first_name: 'Marcus', last_name: 'Vance', email: 'marcus.vance@example.com', phone: '+1 415 555 0199', status: 'VIP', loyalty_points: 8500, total_spend: 145000, nationality: 'USA', city: 'San Francisco', country: 'USA', preferences: { bedType: 'King', pillowType: 'Firm', dietary: 'Gluten-Free', language: 'English' }, identification_doc: { type: 'Passport', number: 'US-5544332' }, is_primary_contact: true, force_password_change: false, property_id: prop1, tenant_id: TID },
      { id: guestIds[3], name: 'Fatima Al-Mansoor', first_name: 'Fatima', last_name: 'Al-Mansoor', email: 'fatima.m@example.ae', phone: '+971 50 555 0144', status: 'Loyalty Member', loyalty_points: 3400, total_spend: 54000, nationality: 'UAE', city: 'Dubai', country: 'UAE', preferences: { bedType: 'Twin', dietary: 'Halal', language: 'Arabic' }, identification_doc: { type: 'Passport', number: 'AE-9988776' }, is_primary_contact: true, force_password_change: false, property_id: prop1, tenant_id: TID },
      { id: guestIds[4], name: 'Jean-Luc Moreau', first_name: 'Jean-Luc', last_name: 'Moreau', email: 'jl.moreau@example.fr', phone: '+33 6 55 44 33 22', status: 'Loyalty Member', loyalty_points: 2800, total_spend: 41000, nationality: 'France', city: 'Paris', country: 'France', preferences: { bedType: 'King', dietary: 'None', language: 'French' }, identification_doc: { type: 'Passport', number: 'FR-7766554' }, is_primary_contact: true, force_password_change: false, property_id: prop1, tenant_id: TID },
      { id: guestIds[5], name: 'Hanna Bekele', first_name: 'Hanna', last_name: 'Bekele', email: 'hanna.b@example.et', phone: '+251 912 345 678', status: 'Regular', loyalty_points: 1500, total_spend: 28000, nationality: 'Ethiopia', city: 'Addis Ababa', country: 'Ethiopia', preferences: { bedType: 'King', dietary: 'Fasting / Vegan', language: 'Amharic' }, identification_doc: { type: 'National ID', number: 'ET-9900112' }, is_primary_contact: true, force_password_change: false, property_id: prop1, tenant_id: TID },
      { id: guestIds[6], name: 'Kenji Takahashi', first_name: 'Kenji', last_name: 'Takahashi', email: 'kenji.t@example.jp', phone: '+81 90 5555 0123', status: 'VIP', loyalty_points: 11200, total_spend: 164000, nationality: 'Japan', city: 'Tokyo', country: 'Japan', preferences: { bedType: 'King', pillowType: 'Firm', language: 'English' }, identification_doc: { type: 'Passport', number: 'JP-3322110' }, is_primary_contact: true, force_password_change: false, property_id: prop1, tenant_id: TID },
      { id: guestIds[7], name: 'Sarah Jenkins', first_name: 'Sarah', last_name: 'Jenkins', email: 'sarah.j@example.co.uk', phone: '+44 7700 900123', status: 'Regular', loyalty_points: 900, total_spend: 15000, nationality: 'UK', city: 'London', country: 'UK', preferences: { bedType: 'Twin', dietary: 'None', language: 'English' }, identification_doc: { type: 'Passport', number: 'UK-6655443' }, is_primary_contact: true, force_password_change: false, property_id: prop2, tenant_id: TID },
      { id: guestIds[8], name: 'Yonas Kebede', first_name: 'Yonas', last_name: 'Kebede', email: 'yonas.k@ethiopianairlines.com', phone: '+251 911 888 999', status: 'Loyalty Member', loyalty_points: 4800, total_spend: 76000, nationality: 'Ethiopia', city: 'Addis Ababa', country: 'Ethiopia', preferences: { bedType: 'King', language: 'English' }, identification_doc: { type: 'Passport', number: 'ET-4455667' }, is_primary_contact: true, force_password_change: false, property_id: prop1, tenant_id: TID },
      { id: guestIds[9], name: 'Sofia Lindqvist', first_name: 'Sofia', last_name: 'Lindqvist', email: 'sofia.l@example.se', phone: '+46 70 555 0177', status: 'Regular', loyalty_points: 2100, total_spend: 33000, nationality: 'Sweden', city: 'Stockholm', country: 'Sweden', preferences: { bedType: 'King', dietary: 'Pescatarian', language: 'English' }, identification_doc: { type: 'Passport', number: 'SE-1199228' }, is_primary_contact: true, force_password_change: false, property_id: prop1, tenant_id: TID },
    ];

    total += await upsertRows('guests', guests);
    return total;
  });

  // 7. Reservations, Folios, Lines, Payments, Cashier Shifts & Guest Portal
  const resIds = Array.from({ length: 10 }, (_, i) => id(0x000e, i + 1));
  const folioIds = Array.from({ length: 8 }, (_, i) => id(0x000f, i + 1));

  await seedSection('Reservations, Folios & Payments', async () => {
    let total = 0;
    const baseRes = {
      children: 0,
      charges: [],
      payments: [],
      early_check_out_requested: false,
      late_check_out_requested: false,
      is_group: false,
      deposit_amount: 0,
      is_deposit_paid: false,
      package_ids: [],
      additional_guest_ids: [],
      discount_percent: 0,
      tax_percent: 15,
      service_charge_percent: 10,
      guest_services_price: 0,
      guest_services_revenue: 0,
      updated_at: now,
      tenant_id: TID,
    };

    const reservations = [
      // In-House (CheckedIn)
      { ...baseRes, id: resIds[0], property_id: prop1, guest_id: guestIds[0], guest_name: 'Dr. Elena Rostova', guest_email: 'elena.rostova@example.com', guest_phone: '+41 79 555 0101', room_type: 'Executive Suite', room_type_id: rtExec, room_number: '301', check_in_date: dayOffset(-2), check_out_date: dayOffset(3), adults: 1, status: 'CheckedIn', rate: 11500, total_amount: 57500, channel: 'Direct Website', payment_status: 'Partial', rate_plan_id: rpBar, room_nights: 5 },
      { ...baseRes, id: resIds[1], property_id: prop1, guest_id: guestIds[1], guest_name: 'Samuel Tesfaye', guest_email: 'samuel.t@example.et', guest_phone: '+251 911 234 567', room_type: 'Standard King', room_type_id: rtStandard, room_number: '101', check_in_date: dayOffset(-1), check_out_date: dayOffset(2), adults: 1, status: 'CheckedIn', rate: 4500, total_amount: 13500, channel: 'Corporate', payment_status: 'Unpaid', corporate_account_id: corp3, rate_plan_id: rpCorp, room_nights: 3 },
      { ...baseRes, id: resIds[2], property_id: prop1, guest_id: guestIds[2], guest_name: 'Marcus Vance', guest_email: 'marcus.vance@example.com', guest_phone: '+1 415 555 0199', room_type: 'Deluxe Twin', room_type_id: rtDeluxe, room_number: '201', check_in_date: dayOffset(-1), check_out_date: dayOffset(4), adults: 2, status: 'CheckedIn', rate: 6200, total_amount: 31000, channel: 'Booking.com', payment_status: 'Paid', deposit_amount: 31000, is_deposit_paid: true, rate_plan_id: rpBfast, room_nights: 5 },
      { ...baseRes, id: resIds[3], property_id: prop1, guest_id: guestIds[6], guest_name: 'Kenji Takahashi', guest_email: 'kenji.t@example.jp', guest_phone: '+81 90 5555 0123', room_type: 'Presidential Suite', room_type_id: rtPres, room_number: '404', check_in_date: dayOffset(-1), check_out_date: dayOffset(2), adults: 2, status: 'CheckedIn', rate: 25000, total_amount: 75000, channel: 'Direct Website', payment_status: 'Partial', deposit_amount: 25000, is_deposit_paid: true, rate_plan_id: rpBar, room_nights: 3 },
      { ...baseRes, id: resIds[4], property_id: prop2, guest_id: guestIds[7], guest_name: 'Sarah Jenkins', guest_email: 'sarah.j@example.co.uk', guest_phone: '+44 7700 900123', room_type: 'Garden Bungalow', room_type_id: rtBungalow, room_number: 'L101', check_in_date: dayOffset(-1), check_out_date: dayOffset(3), adults: 2, status: 'CheckedIn', rate: 5500, total_amount: 22000, channel: 'Expedia', payment_status: 'Paid', deposit_amount: 22000, is_deposit_paid: true, room_nights: 4 },
      // Confirmed / Upcoming Arrivals
      { ...baseRes, id: resIds[5], property_id: prop1, guest_id: guestIds[3], guest_name: 'Fatima Al-Mansoor', guest_email: 'fatima.m@example.ae', guest_phone: '+971 50 555 0144', room_type: 'Deluxe Twin', room_type_id: rtDeluxe, room_number: '202', check_in_date: dayOffset(0), check_out_date: dayOffset(4), adults: 2, status: 'Confirmed', rate: 6200, total_amount: 24800, channel: 'Direct Website', payment_status: 'Unpaid', rate_plan_id: rpBar, room_nights: 4 },
      { ...baseRes, id: resIds[6], property_id: prop1, guest_id: guestIds[4], guest_name: 'Jean-Luc Moreau', guest_email: 'jl.moreau@example.fr', guest_phone: '+33 6 55 44 33 22', room_type: 'Standard King', room_type_id: rtStandard, room_number: '102', check_in_date: dayOffset(1), check_out_date: dayOffset(5), adults: 1, status: 'Confirmed', rate: 4500, total_amount: 18000, channel: 'Corporate', payment_status: 'Unpaid', corporate_account_id: corp2, rate_plan_id: rpCorp, room_nights: 4 },
      { ...baseRes, id: resIds[7], property_id: prop1, guest_id: guestIds[8], guest_name: 'Yonas Kebede', guest_email: 'yonas.k@ethiopianairlines.com', guest_phone: '+251 911 888 999', room_type: 'Standard King', room_type_id: rtStandard, room_number: null, check_in_date: dayOffset(3), check_out_date: dayOffset(6), adults: 1, status: 'Confirmed', rate: 3825, total_amount: 11475, channel: 'Corporate', payment_status: 'Unpaid', corporate_account_id: corp1, discount_percent: 15, rate_plan_id: rpCorp, room_nights: 3 },
      // Checked Out (Historical)
      { ...baseRes, id: resIds[8], property_id: prop1, guest_id: guestIds[5], guest_name: 'Hanna Bekele', guest_email: 'hanna.b@example.et', guest_phone: '+251 912 345 678', room_type: 'Standard King', room_type_id: rtStandard, room_number: '104', check_in_date: dayOffset(-6), check_out_date: dayOffset(-3), adults: 1, status: 'CheckedOut', rate: 4500, total_amount: 13500, channel: 'Direct Website', payment_status: 'Paid', deposit_amount: 13500, is_deposit_paid: true, rate_plan_id: rpBar, room_nights: 3 },
      { ...baseRes, id: resIds[9], property_id: prop1, guest_id: guestIds[9], guest_name: 'Sofia Lindqvist', guest_email: 'sofia.l@example.se', guest_phone: '+46 70 555 0177', room_type: 'Executive Suite', room_type_id: rtExec, room_number: '302', check_in_date: dayOffset(-5), check_out_date: dayOffset(-2), adults: 2, status: 'CheckedOut', rate: 11500, total_amount: 34500, channel: 'Booking.com', payment_status: 'Paid', deposit_amount: 34500, is_deposit_paid: true, rate_plan_id: rpBar, room_nights: 3 },
    ];
    total += await upsertRows('reservations', reservations);

    // Folios
    const folios = [
      { id: folioIds[0], property_id: prop1, tenant_id: TID, reservation_id: resIds[0], folio_number: 'FOL-SGH-0001', folio_type: 'Guest', status: 'Open', total_charges: 28500, total_payments: 15000, balance: 13500, tax_total: 3450, service_charge_total: 2300, currency: 'ETB', opened_at: isoOffset(-2, 14), created_at: now, updated_at: now },
      { id: folioIds[1], property_id: prop1, tenant_id: TID, reservation_id: resIds[1], folio_number: 'FOL-SGH-0002', folio_type: 'Guest', status: 'Open', total_charges: 5400, total_payments: 0, balance: 5400, tax_total: 675, service_charge_total: 450, currency: 'ETB', opened_at: isoOffset(-1, 15), created_at: now, updated_at: now },
      { id: folioIds[2], property_id: prop1, tenant_id: TID, reservation_id: resIds[2], folio_number: 'FOL-SGH-0003', folio_type: 'Guest', status: 'Open', total_charges: 31000, total_payments: 31000, balance: 0, tax_total: 4043, service_charge_total: 2695, currency: 'ETB', opened_at: isoOffset(-1, 14), created_at: now, updated_at: now },
      { id: folioIds[3], property_id: prop1, tenant_id: TID, reservation_id: resIds[3], folio_number: 'FOL-SGH-0004', folio_type: 'Guest', status: 'Open', total_charges: 32400, total_payments: 25000, balance: 7400, tax_total: 4226, service_charge_total: 2817, currency: 'ETB', opened_at: isoOffset(-1, 16), created_at: now, updated_at: now },
      { id: folioIds[4], property_id: prop1, tenant_id: TID, reservation_id: resIds[8], folio_number: 'FOL-SGH-0005', folio_type: 'Guest', status: 'Closed', total_charges: 13500, total_payments: 13500, balance: 0, tax_total: 1760, service_charge_total: 1173, currency: 'ETB', opened_at: isoOffset(-6, 14), closed_at: isoOffset(-3, 11), created_at: now, updated_at: now },
      { id: folioIds[5], property_id: prop1, tenant_id: TID, reservation_id: resIds[9], folio_number: 'FOL-SGH-0006', folio_type: 'Guest', status: 'Closed', total_charges: 34500, total_payments: 34500, balance: 0, tax_total: 4500, service_charge_total: 3000, currency: 'ETB', opened_at: isoOffset(-5, 14), closed_at: isoOffset(-2, 11), created_at: now, updated_at: now },
    ];
    total += await upsertRows('folios', folios);

    // Ensure revenue accounts exist before folio_lines reference them
    await upsertRows('chart_of_accounts', [
      { id: id(0x003c, 7), property_id: prop1, tenant_id: TID, code: '4000', name: 'Room Revenue', category: 'Revenue', balance: 1250000, currency: 'ETB', is_active: true },
      { id: id(0x003c, 8), property_id: prop1, tenant_id: TID, code: '4100', name: 'F&B Revenue', category: 'Revenue', balance: 480000, currency: 'ETB', is_active: true },
      { id: id(0x003c, 9), property_id: prop1, tenant_id: TID, code: '4200', name: 'Spa & Wellness Revenue', category: 'Revenue', balance: 120000, currency: 'ETB', is_active: true },
      { id: id(0x003c, 12), property_id: prop1, tenant_id: TID, code: '4300', name: 'Transport & Transfers Revenue', category: 'Revenue', balance: 35000, currency: 'ETB', is_active: true },
    ]);

    const folioLines = [
      { id: id(0x0010, 1), property_id: prop1, tenant_id: TID, folio_id: folioIds[0], reservation_id: resIds[0], line_number: 1, transaction_date: dayOffset(-2), posting_date: dayOffset(-2), description: 'Room Charge - Executive Suite (Night 1)', amount: 11500, quantity: 1, unit_price: 11500, line_type: 'Room', revenue_account_code: '4000', tax_amount: 1725, is_voided: false, source_module: 'frontoffice', posted_to_gl: true, is_routed: false, is_disputed: false, created_at: now, updated_at: now },
      { id: id(0x0010, 2), property_id: prop1, tenant_id: TID, folio_id: folioIds[0], reservation_id: resIds[0], line_number: 2, transaction_date: dayOffset(-1), posting_date: dayOffset(-1), description: 'Room Charge - Executive Suite (Night 2)', amount: 11500, quantity: 1, unit_price: 11500, line_type: 'Room', revenue_account_code: '4000', tax_amount: 1725, is_voided: false, source_module: 'frontoffice', posted_to_gl: true, is_routed: false, is_disputed: false, created_at: now, updated_at: now },
      { id: id(0x0010, 3), property_id: prop1, tenant_id: TID, folio_id: folioIds[0], reservation_id: resIds[0], line_number: 3, transaction_date: dayOffset(-1), posting_date: dayOffset(-1), description: 'Saffron Restaurant - Dinner', amount: 3200, quantity: 1, unit_price: 3200, line_type: 'F&B', revenue_account_code: '4100', tax_amount: 480, is_voided: false, source_module: 'pos', posted_to_gl: false, is_routed: false, is_disputed: false, created_at: now, updated_at: now },
      { id: id(0x0010, 4), property_id: prop1, tenant_id: TID, folio_id: folioIds[0], reservation_id: resIds[0], line_number: 4, transaction_date: dayOffset(0), posting_date: dayOffset(0), description: 'Spa - 60-min Swedish Massage', amount: 2300, quantity: 1, unit_price: 2300, line_type: 'Spa', revenue_account_code: '4200', tax_amount: 345, is_voided: false, source_module: 'spa', posted_to_gl: false, is_routed: false, is_disputed: false, created_at: now, updated_at: now },
      { id: id(0x0010, 5), property_id: prop1, tenant_id: TID, folio_id: folioIds[1], reservation_id: resIds[1], line_number: 1, transaction_date: dayOffset(-1), posting_date: dayOffset(-1), description: 'Room Charge - Standard King', amount: 4500, quantity: 1, unit_price: 4500, line_type: 'Room', revenue_account_code: '4000', tax_amount: 675, is_voided: false, source_module: 'frontoffice', posted_to_gl: true, is_routed: false, is_disputed: false, created_at: now, updated_at: now },
      { id: id(0x0010, 6), property_id: prop1, tenant_id: TID, folio_id: folioIds[1], reservation_id: resIds[1], line_number: 2, transaction_date: dayOffset(0), posting_date: dayOffset(0), description: 'Room Service - Ethiopian Coffee & Pastry', amount: 900, quantity: 1, unit_price: 900, line_type: 'F&B', revenue_account_code: '4100', tax_amount: 135, is_voided: false, source_module: 'fb', posted_to_gl: false, is_routed: false, is_disputed: false, created_at: now, updated_at: now },
      { id: id(0x0010, 7), property_id: prop1, tenant_id: TID, folio_id: folioIds[3], reservation_id: resIds[3], line_number: 1, transaction_date: dayOffset(-1), posting_date: dayOffset(-1), description: 'Room Charge - Presidential Suite', amount: 25000, quantity: 1, unit_price: 25000, line_type: 'Room', revenue_account_code: '4000', tax_amount: 3750, is_voided: false, source_module: 'frontoffice', posted_to_gl: true, is_routed: false, is_disputed: false, created_at: now, updated_at: now },
      { id: id(0x0010, 8), property_id: prop1, tenant_id: TID, folio_id: folioIds[3], reservation_id: resIds[3], line_number: 2, transaction_date: dayOffset(0), posting_date: dayOffset(0), description: 'VIP Airport Transfer', amount: 1800, quantity: 1, unit_price: 1800, line_type: 'Transport', revenue_account_code: '4300', tax_amount: 270, is_voided: false, source_module: 'transport', posted_to_gl: false, is_routed: false, is_disputed: false, created_at: now, updated_at: now },
    ];
    total += await upsertRows('folio_lines', folioLines);

    const folioPayments = [
      { id: id(0x0011, 1), property_id: prop1, tenant_id: TID, folio_id: folioIds[0], reservation_id: resIds[0], payment_date: dayOffset(-2), amount: 15000, payment_method: 'Credit Card', card_last_four: '4242', authorization_code: 'AUTH-9011', is_voided: false, is_refund: false, posted_to_gl: true, created_at: now },
      { id: id(0x0011, 2), property_id: prop1, tenant_id: TID, folio_id: folioIds[2], reservation_id: resIds[2], payment_date: dayOffset(-1), amount: 31000, payment_method: 'Credit Card', card_last_four: '8812', authorization_code: 'AUTH-9022', is_voided: false, is_refund: false, posted_to_gl: true, created_at: now },
      { id: id(0x0011, 3), property_id: prop1, tenant_id: TID, folio_id: folioIds[3], reservation_id: resIds[3], payment_date: dayOffset(-1), amount: 25000, payment_method: 'Bank Transfer', reference_number: 'CBE-TRX-7781', is_voided: false, is_refund: false, posted_to_gl: true, created_at: now },
      { id: id(0x0011, 4), property_id: prop1, tenant_id: TID, folio_id: folioIds[4], reservation_id: resIds[8], payment_date: dayOffset(-3), amount: 13500, payment_method: 'Cash', reference_number: 'CSH-449012', is_voided: false, is_refund: false, posted_to_gl: true, created_at: now },
      { id: id(0x0011, 5), property_id: prop1, tenant_id: TID, folio_id: folioIds[5], reservation_id: resIds[9], payment_date: dayOffset(-2), amount: 34500, payment_method: 'Credit Card', card_last_four: '1009', authorization_code: 'AUTH-9045', is_voided: false, is_refund: false, posted_to_gl: true, created_at: now },
    ];
    total += await upsertRows('folio_payments', folioPayments);

    total += await upsertRows('cashier_shifts', [
      { id: id(0x0012, 1), tenant_id: TID, cashier_user_id: staffUsers[2].id, cashier_name: 'Selamawit Tadesse', status: 'open', opened_at: isoOffset(0, 7), opening_float: 10000, expected_balance: 25000, cash_payments_total: 15000, cash_refunds_total: 0, payment_count: 2, open_notes: 'Morning front desk shift', created_at: now, updated_at: now },
    ]);

    return total;
  });

  // 8. Group Profiles, Group Bookings, Group Blocks & Pre-Registrations
  await seedSection('Groups & Pre-Registrations', async () => {
    let total = 0;
    const gpId = id(0x0013, 1);
    total += await upsertRows('group_profiles', [
      { id: gpId, property_id: prop1, tenant_id: TID, code: 'GRP-AU-2026', name: 'AU Regional Health Summit', type: 'Conference', status: 'Active', contact_name: 'Amina Diallo', contact_email: 'protocol@au-commission.org', contact_phone: '+251 11 551 7700', organization_name: 'African Union Commission', billing_address: 'Roosevelt St, Addis Ababa', credit_limit: 500000, current_balance: 142000, payment_terms: 'Net 30', discount_percent: 12, commission_percent: 0, total_revenue: 320000, total_room_nights: 45, total_stays: 15, average_daily_rate: 7111, total_rooms_used: 15, preferences: {}, created_at: now, updated_at: now },
    ]);

    total += await upsertRows('group_bookings', [
      { id: id(0x0014, 1), property_id: prop1, tenant_id: TID, group_name: 'AU Regional Health Summit', contact_name: 'Amina Diallo', contact_email: 'protocol@au-commission.org', contact_phone: '+251 11 551 7700', room_type_needed: 'Standard King', room_count: 15, check_in_date: dayOffset(5), check_out_date: dayOffset(8), discount_percent: 12, status: 'Confirmed' },
    ]);

    total += await upsertRows('group_blocks', [
      { id: id(0x0015, 1), property_id: prop1, tenant_id: TID, block_name: 'AU Summit Block', corporate_account_id: corp2, arrival_date: dayOffset(5), departure_date: dayOffset(8), total_rooms: 15, blocked_rooms: 15, picked_up_rooms: 6, room_type: 'Standard King', rate: 3960, status: 'Active', cutoff_date: dayOffset(2), created_at: now, updated_at: now },
    ]);

    total += await upsertRows('pre_registrations', [
      { id: id(0x0016, 1), property_id: prop1, tenant_id: TID, reservation_id: resIds[5], guest_email: 'fatima.m@example.ae', guest_name: 'Fatima Al-Mansoor', guest_phone: '+971 50 555 0144', guest_nationality: 'UAE', passport_number: 'AE-9988776', room_type_preference: 'High Floor, Quiet', pillow_preference: 'Soft', dietary_restrictions: 'Halal', language_preference: 'Arabic', estimated_arrival_time: '15:30', status: 'pending', created_at: now, updated_at: now },
    ]);
    return total;
  });

  // 9. Guest Services, Requests, Communications, Feedback, Lost & Found, Guest Portal
  await seedSection('Guest Services, Requests & Guest Portal', async () => {
    let total = 0;
    total += await upsertRows('guest_services', [
      { id: id(0x0017, 1), property_id: prop1, tenant_id: TID, name: 'Bole Airport VIP Pickup', description: 'Private sedan pickup with meet & greet', category: 'concierge', price: 1500, available: true },
      { id: id(0x0017, 2), property_id: prop1, tenant_id: TID, name: 'Addis Ababa City Heritage Tour', description: 'Half-day guided tour: National Museum, Entoto & Merkato', category: 'tour', price: 4200, available: true },
      { id: id(0x0017, 3), property_id: prop1, tenant_id: TID, name: 'Ethiopian Coffee Ceremony Experience', description: 'Traditional roasted coffee ceremony in the garden', category: 'concierge', price: 850, available: true },
      { id: id(0x0017, 4), property_id: prop1, tenant_id: TID, name: 'Late Check-out (until 16:00)', description: 'Guaranteed late check-out subject to availability', category: 'itinerary', price: 1800, available: true },
    ]);

    total += await upsertRows('guest_requests', [
      { id: id(0x0018, 1), property_id: prop1, tenant_id: TID, request_number: 'REQ-1001', reservation_id: resIds[0], room_number: '301', guest_name: 'Dr. Elena Rostova', request_type: 'Extra Towels & Pillows', description: 'Please send 2 memory foam pillows and extra bathrobes', priority: 'Medium', status: 'Pending', assigned_department: 'HK', submitted_at: now, created_at: now, updated_at: now },
      { id: id(0x0018, 2), property_id: prop1, tenant_id: TID, request_number: 'REQ-1002', reservation_id: resIds[1], room_number: '101', guest_name: 'Samuel Tesfaye', request_type: 'Maintenance', description: 'AC thermostat display is dim', priority: 'High', status: 'In Progress', assigned_department: 'Engineering', assigned_to: 'Henok Solomon', submitted_at: isoOffset(0, 9), created_at: now, updated_at: now },
      { id: id(0x0018, 3), property_id: prop1, tenant_id: TID, request_number: 'REQ-1003', reservation_id: resIds[3], room_number: '404', guest_name: 'Kenji Takahashi', request_type: 'Tour Booking', description: 'Book Addis Ababa City Heritage Tour for tomorrow morning', priority: 'Medium', status: 'Completed', assigned_department: 'Concierge', submitted_at: isoOffset(-1, 18), completed_at: now, created_at: now, updated_at: now },
    ]);

    total += await upsertRows('guest_communications', [
      { id: id(0x0019, 1), property_id: prop1, tenant_id: TID, guest_id: guestIds[0], reservation_id: resIds[0], room_number: '301', message: 'Could you please arrange a quiet table at Saffron for 8 PM tonight?', message_type: 'Request', status: 'Resolved', reply: 'Reserved a corner window table for 8:00 PM under Dr. Rostova.', replied_at: now, replied_by: 'Concierge Desk', created_at: isoOffset(0, 11) },
      { id: id(0x0019, 2), property_id: prop1, tenant_id: TID, guest_id: guestIds[2], reservation_id: resIds[2], room_number: '201', message: 'Is the gym open 24 hours?', message_type: 'Inquiry', status: 'Pending', created_at: isoOffset(0, 14) },
    ]);

    total += await upsertRows('guest_feedback', [
      { id: id(0x001a, 1), property_id: prop1, tenant_id: TID, reservation_id: resIds[8], guest_id: guestIds[5], category: 'Stay', rating: 5, comments: 'Impeccable service and wonderful Ethiopian coffee ceremony!', submitted_by: 'Hanna Bekele', submitted_at: isoOffset(-3, 12), created_at: now },
      { id: id(0x001a, 2), property_id: prop1, tenant_id: TID, reservation_id: resIds[9], guest_id: guestIds[9], category: 'Food', rating: 5, comments: 'Breakfast buffet and rooftop bar views were outstanding.', submitted_by: 'Sofia Lindqvist', submitted_at: isoOffset(-2, 10), created_at: now },
    ]);

    total += await upsertRows('lost_found', [
      { id: id(0x001b, 1), property_id: prop1, tenant_id: TID, item_name: 'Apple AirPods Pro Case', item_category: 'Electronics', item_color: 'White', found_location: 'Room 104', room_number: '104', found_date: dayOffset(-3), found_time: '12:15', status: 'Found', storage_location: 'HK Security Locker B2', guest_id: guestIds[5], guest_name: 'Hanna Bekele', created_at: now, updated_at: now },
      { id: id(0x001b, 2), property_id: prop1, tenant_id: TID, item_name: 'Leather Passport Holder', item_category: 'Accessories', item_color: 'Brown', found_location: 'Saffron Restaurant', found_date: dayOffset(-1), found_time: '21:30', status: 'Found', storage_location: 'Front Desk Safe', created_at: now, updated_at: now },
    ]);

    total += await upsertRows('mobile_check_ins', [
      { id: id(0x001c, 1), property_id: prop1, tenant_id: TID, reservation_id: resIds[5], guest_id: guestIds[3], status: 'in_progress', progress: { step: 2, personalVerified: true, prefsSaved: true }, estimated_arrival: '15:30', room_preferences: 'High Floor, Quiet Room', photo_id_verified: false, payment_method_on_file: true, initiated_at: now, created_at: now, updated_at: now },
    ]);

    total += await upsertRows('digital_keys', [
      { id: id(0x001d, 1), property_id: prop1, tenant_id: TID, reservation_id: resIds[0], guest_id: guestIds[0], room_id: id(0x0006, 13), kind: 'device', device_name: 'iPhone 16 Pro', device_type: 'iOS', status: 'active', issued_at: isoOffset(-2, 14), expiry_date: isoOffset(3, 11), created_at: now, updated_at: now },
    ]);

    total += await upsertRows('guest_notifications', [
      { id: id(0x001e, 1), property_id: prop1, tenant_id: TID, guest_id: guestIds[0], reservation_id: resIds[0], category: 'concierge', title: 'Dinner Table Confirmed', message: 'Your table at Saffron Restaurant for 8:00 PM tonight is confirmed.', priority: 'normal', read: false, created_at: now },
      { id: id(0x001e, 2), property_id: prop1, tenant_id: TID, guest_id: guestIds[0], reservation_id: resIds[0], category: 'digital_key', title: 'Digital Key Active', message: 'Your mobile key for Executive Suite 301 is active until check-out.', priority: 'normal', read: true, read_at: now, created_at: isoOffset(-2, 14) },
    ]);

    total += await upsertRows('guest_faqs', [
      { id: id(0x001f, 1), property_id: prop1, tenant_id: TID, category: 'Check-in & Check-out', question: 'What are the standard check-in and check-out times?', answer: 'Check-in starts at 14:00 and check-out is at 11:00. Late check-out can be requested via the Guest Portal.', sort_order: 1, is_active: true, created_at: now, updated_at: now },
      { id: id(0x001f, 2), property_id: prop1, tenant_id: TID, category: 'Dining & Spa', question: 'What hours is Saffron Restaurant open?', answer: 'Breakfast is served 06:30–10:30, Lunch 12:00–15:00, and Dinner 18:00–22:30. Room service is available 24/7.', sort_order: 2, is_active: true, created_at: now, updated_at: now },
    ]);

    total += await upsertRows('guest_payment_methods', [
      { id: id(0x0020, 1), tenant_id: TID, guest_id: guestIds[0], method_type: 'Card', label: 'Visa Corporate •••• 4242', last_four: '4242', expiry: '09/28', is_default: true, created_at: now, updated_at: now },
    ]);

    total += await upsertRows('loyalty_transactions', [
      { id: id(0x0021, 1), property_id: prop1, tenant_id: TID, guest_id: guestIds[0], reservation_id: resIds[0], transaction_type: 'accrual', points: 2400, balance_after: 12400, description: 'Stay accrual - Executive Suite', created_at: now },
      { id: id(0x0021, 2), property_id: prop1, tenant_id: TID, guest_id: guestIds[5], reservation_id: resIds[8], transaction_type: 'accrual', points: 1500, balance_after: 1500, description: 'Stay accrual - Standard King', created_at: now },
    ]);

    total += await upsertRows('public_testimonials', [
      { id: id(0x0022, 1), property_id: prop1, tenant_id: TID, guest_name: 'Dr. Elena Rostova', location: 'Geneva, Switzerland', rating: 5, comment: 'Best hospitality in Addis Ababa. Seamless digital check-in and attentive staff.', stay_date: dayOffset(-2), room_type: 'Executive Suite', status: 'approved', source: 'public_portal', created_at: now, updated_at: now },
    ]);

    return total;
  });

  // 10. Housekeeping
  await seedSection('Housekeeping Operations', async () => {
    let total = 0;
    total += await upsertRows('housekeeping_task_mgmt', [
      { id: id(0x0023, 1), property_id: prop1, tenant_id: TID, type: 'Stayover Service', category: 'Automatic', location: '103', floor: 1, assigned_to: 'Almaz Tadesse', priority: 'High', due_date: dayOffset(0), status: 'Pending', progress: 0, checklist: [{ item: 'Strip & remake bed', done: false }, { item: 'Sanitize bathroom', done: false }, { item: 'Replenish amenities', done: false }], created_at: now, updated_at: now },
      { id: id(0x0023, 2), property_id: prop1, tenant_id: TID, type: 'Checkout Cleaning', category: 'Automatic', location: '204', floor: 2, assigned_to: 'Chaltu Bekele', priority: 'Critical', due_date: dayOffset(0), status: 'In Progress', progress: 60, started_at: isoOffset(0, 10), checklist: [{ item: 'Strip linens', done: true }, { item: 'Vacuum carpet', done: true }, { item: 'Inspect minibar', done: false }], created_at: now, updated_at: now },
      { id: id(0x0023, 3), property_id: prop1, tenant_id: TID, type: 'Deep Cleaning', subtype: 'Carpet & Upholstery', category: 'Manual', location: '304', floor: 3, assigned_to: 'Mekdes Haile', priority: 'Medium', due_date: dayOffset(1), status: 'Pending', progress: 0, checklist: [{ item: 'Steam clean carpet', done: false }, { item: 'Polish fixtures', done: false }], created_at: now, updated_at: now },
      { id: id(0x0023, 4), property_id: prop1, tenant_id: TID, type: 'Preventive Cleaning', subtype: 'HVAC Vent & Filter', category: 'Manual', location: '401', floor: 4, assigned_to: 'Almaz Tadesse', priority: 'Medium', due_date: dayOffset(0), status: 'Completed', progress: 100, started_at: isoOffset(0, 8), completed_at: isoOffset(0, 9), checklist: [{ item: 'Clean vents', done: true }], created_at: now, updated_at: now },
    ]);

    total += await upsertRows('hk_linen_stock', [
      { id: id(0x0024, 1), property_id: prop1, tenant_id: TID, type: 'King Fitted Sheet', par: 120, in_stock: 85, in_use: 24, at_laundry: 9, damaged: 2, lost: 0, updated_at: now },
      { id: id(0x0024, 2), property_id: prop1, tenant_id: TID, type: 'Bath Towel (700gsm)', par: 200, in_stock: 140, in_use: 42, at_laundry: 15, damaged: 3, lost: 0, updated_at: now },
      { id: id(0x0024, 3), property_id: prop1, tenant_id: TID, type: 'Plush Bathrobe', par: 80, in_stock: 56, in_use: 18, at_laundry: 6, damaged: 0, lost: 0, updated_at: now },
    ]);

    total += await upsertRows('hk_amenity_stock', [
      { id: id(0x0025, 1), property_id: prop1, tenant_id: TID, type: 'Soap', par: 500, in_stock: 380, consumed_today: 18, updated_at: now },
      { id: id(0x0025, 2), property_id: prop1, tenant_id: TID, type: 'Shampoo', par: 500, in_stock: 410, consumed_today: 14, updated_at: now },
      { id: id(0x0025, 3), property_id: prop1, tenant_id: TID, type: 'Toothbrush Kit', par: 300, in_stock: 225, consumed_today: 8, updated_at: now },
    ]);

    total += await upsertRows('housekeeping_maintenance_issues', [
      { id: id(0x0026, 1), property_id: prop1, tenant_id: TID, type: 'Plumbing', room: '206', reported_by: 'Chaltu Bekele', reported_at: isoOffset(-1, 14), stage: 'Assigned', assigned_to: 'Henok Solomon', notes: 'Shower mixer valve dripping; room marked Out of Order', created_at: now, updated_at: now },
    ]);

    total += await upsertRows('housekeeping_communication_messages', [
      { id: id(0x0027, 1), property_id: prop1, tenant_id: TID, channel: 'Shift Announcements', from_name: 'Tigist Bekele', body: 'VIP arrival in 301 & 404 — please double-check welcome amenities.', timestamp: now, unread: true, created_at: now, updated_at: now },
    ]);

    return total;
  });

  // 11. F&B, Outlets, Menu, Ingredients, Recipes, KDS, POS & Room Service
  const outRest = id(0x0028, 1);
  const outBar = id(0x0028, 2);
  const outRs = id(0x0028, 3);
  const outBanq = id(0x0028, 4);
  const outLake = id(0x0028, 5);

  const menuIds = Array.from({ length: 8 }, (_, i) => id(0x0029, i + 1));

  await seedSection('F&B, Outlets, Menu, KDS & POS', async () => {
    let total = 0;
    const hours = {
      monday: { open: '06:30', close: '22:30' },
      tuesday: { open: '06:30', close: '22:30' },
      wednesday: { open: '06:30', close: '22:30' },
      thursday: { open: '06:30', close: '22:30' },
      friday: { open: '06:30', close: '23:00' },
      saturday: { open: '07:00', close: '23:00' },
      sunday: { open: '07:00', close: '22:00' },
    };

    total += await upsertRows('outlets', [
      { id: outRest, property_id: prop1, tenant_id: TID, name: 'Saffron Main Restaurant', type: 'Restaurant', revenue_center_code: 'FB-SGH-01', is_active: true, operating_hours: hours },
      { id: outBar, property_id: prop1, tenant_id: TID, name: 'Skyline Rooftop Bar', type: 'Bar', revenue_center_code: 'FB-SGH-02', is_active: true, operating_hours: hours },
      { id: outRs, property_id: prop1, tenant_id: TID, name: 'In-Room Dining', type: 'RoomService', revenue_center_code: 'FB-SGH-03', is_active: true, operating_hours: hours },
      { id: outBanq, property_id: prop1, tenant_id: TID, name: 'Grand Ballroom Banquet', type: 'Banquet', revenue_center_code: 'FB-SGH-04', is_active: true, operating_hours: hours },
      { id: outLake, property_id: prop2, tenant_id: TID, name: 'Lakeview Terrace', type: 'Restaurant', revenue_center_code: 'FB-SLR-01', is_active: true, operating_hours: hours },
    ]);

    const stationHot = id(0x002a, 1);
    const stationBar = id(0x002a, 2);
    total += await upsertRows('fb_kds_stations', [
      { id: stationHot, tenant_id: TID, name: 'Hot Kitchen Pass', outlet_id: outRest, status: 'Online', open_tickets: 3, avg_ticket_time: '14 min', load: 45 },
      { id: stationBar, tenant_id: TID, name: 'Skyline Bar Counter', outlet_id: outBar, status: 'Online', open_tickets: 2, avg_ticket_time: '5 min', load: 30 },
    ]);

    total += await upsertRows('menu_items', [
      { id: menuIds[0], property_id: prop1, tenant_id: TID, outlet_id: outRest, name: 'Executive Breakfast Buffet', category: 'Breakfast', selling_price: 950, is_active: true, is_fixed_menu: false, item_code: 'MNU-001', preparation_time_minutes: 10 },
      { id: menuIds[1], property_id: prop1, tenant_id: TID, outlet_id: outRest, name: 'Special Derek Tibs', category: 'Main Course', selling_price: 1250, is_active: true, is_fixed_menu: false, item_code: 'MNU-002', preparation_time_minutes: 22 },
      { id: menuIds[2], property_id: prop1, tenant_id: TID, outlet_id: outRest, name: 'Grilled Nile Perch Fillet', category: 'Main Course', selling_price: 1450, is_active: true, is_fixed_menu: false, item_code: 'MNU-003', preparation_time_minutes: 20 },
      { id: menuIds[3], property_id: prop1, tenant_id: TID, outlet_id: outRest, name: 'Truffle Mushroom Risotto', category: 'Main Course', selling_price: 1180, is_active: true, is_fixed_menu: false, item_code: 'MNU-004', preparation_time_minutes: 18 },
      { id: menuIds[4], property_id: prop1, tenant_id: TID, outlet_id: outRs, name: 'Club Sandwich & Fries', category: 'Light Bites', selling_price: 780, is_active: true, is_fixed_menu: false, item_code: 'MNU-005', preparation_time_minutes: 15 },
      { id: menuIds[5], property_id: prop1, tenant_id: TID, outlet_id: outRs, name: 'Yirgacheffe Macchiato & Croissant', category: 'Beverages', selling_price: 380, is_active: true, is_fixed_menu: false, item_code: 'MNU-006', preparation_time_minutes: 5 },
      { id: menuIds[6], property_id: prop1, tenant_id: TID, outlet_id: outBar, name: 'Tej Honey Mule Cocktail', category: 'Cocktails', selling_price: 650, is_active: true, is_fixed_menu: false, item_code: 'MNU-007', preparation_time_minutes: 4 },
      { id: menuIds[7], property_id: prop1, tenant_id: TID, outlet_id: outBar, name: 'St. George Draft Beer', category: 'Beverages', selling_price: 250, is_active: true, is_fixed_menu: false, item_code: 'MNU-008', preparation_time_minutes: 2 },
    ]);

    total += await upsertRows('ingredients', [
      { id: id(0x002c, 1), property_id: prop1, tenant_id: TID, name: 'Beef Tenderloin', category: 'Food', unit_of_measure: 'kg', par_level: 50, reorder_point: 15, current_cost: 920, is_active: true },
      { id: id(0x002c, 2), property_id: prop1, tenant_id: TID, name: 'Nile Perch Fillet', category: 'Food', unit_of_measure: 'kg', par_level: 30, reorder_point: 10, current_cost: 780, is_active: true },
      { id: id(0x002c, 3), property_id: prop1, tenant_id: TID, name: 'Yirgacheffe Roasted Beans', category: 'Beverage', unit_of_measure: 'kg', par_level: 25, reorder_point: 8, current_cost: 650, is_active: true },
      { id: id(0x002c, 4), property_id: prop1, tenant_id: TID, name: 'Arborio Rice', category: 'Food', unit_of_measure: 'kg', par_level: 20, reorder_point: 5, current_cost: 420, is_active: true },
    ]);

    total += await upsertRows('recipes', [
      { id: id(0x002d, 1), property_id: prop1, tenant_id: TID, menu_item_id: menuIds[1], name: 'Special Derek Tibs Recipe', yield: 1, portions: 1 },
      { id: id(0x002d, 2), property_id: prop1, tenant_id: TID, menu_item_id: menuIds[2], name: 'Grilled Nile Perch Recipe', yield: 1, portions: 1 },
    ]);

    total += await upsertRows('fb_room_service_menu_items', [
      { id: id(0x002e, 1), tenant_id: TID, menu_item_id: menuIds[4], outlet_id: outRs, is_available_24h: true, is_active: true },
      { id: id(0x002e, 2), tenant_id: TID, menu_item_id: menuIds[5], outlet_id: outRs, is_available_24h: true, is_active: true },
      { id: id(0x002e, 3), tenant_id: TID, menu_item_id: menuIds[1], outlet_id: outRs, is_available_24h: false, available_from: '11:00', available_until: '22:30', is_active: true },
    ]);

    total += await upsertRows('orders', [
      { id: id(0x0030, 1), property_id: prop1, tenant_id: TID, outlet_id: outRest, customer_type: 'In-House Guest', guest_folio_id: folioIds[0], reservation_id: resIds[0], guest_name: 'Dr. Elena Rostova', status: 'Paid', subtotal: 2782.6, tax_amount: 417.4, discount_amount: 0, service_charge: 0, total_amount: 3200, payment_method: 'RoomCharge', is_complimentary: false, meal_period: 'Dinner', created_at: isoOffset(-1, 20), updated_at: now },
      { id: id(0x0030, 2), property_id: prop1, tenant_id: TID, outlet_id: outBar, customer_type: 'Walk-In Guest', guest_name: 'Walk-in Guest', status: 'Open', subtotal: 1130.43, tax_amount: 169.57, discount_amount: 0, service_charge: 0, total_amount: 1300, is_complimentary: false, meal_period: 'Dinner', created_at: now, updated_at: now },
    ]);

    total += await upsertRows('fb_room_service_orders', [
      { id: id(0x002f, 1), tenant_id: TID, order_id: id(0x0030, 1), room_number: '301', guest_name: 'Dr. Elena Rostova', guest_id: guestIds[0], reservation_id: resIds[0], order_type: 'Immediate', total_amount: 1160, special_instructions: 'Extra napkins please', status: 'Delivered', charge_to_room: true, folio_id: folioIds[0], created_at: now, updated_at: now },
      { id: id(0x002f, 2), tenant_id: TID, order_id: null, room_number: '101', guest_name: 'Samuel Tesfaye', guest_id: guestIds[1], reservation_id: resIds[1], order_type: 'Immediate', total_amount: 900, status: 'In Progress', charge_to_room: true, folio_id: folioIds[1], created_at: now, updated_at: now },
    ]);

    return total;
  });

  // 12. Unified Inventory & Procurement
  const uStoreMain = id(0x0031, 1);
  const uStoreFood = id(0x0031, 2);
  const uStoreBev = id(0x0031, 3);
  const uStoreHk = id(0x0031, 4);
  const uStoreEng = id(0x0031, 5);
  const uItems = Array.from({ length: 6 }, (_, i) => id(0x0032, i + 1));

  await seedSection('Unified Inventory & Procurement', async () => {
    let total = 0;
    total += await upsertRows('uinv_stores', [
      { id: uStoreMain, property_id: prop1, tenant_id: TID, store_code: 'UINV-ST-MAIN', store_name: 'Central Receiving Store', store_type: 'Main', department: 'Inventory', is_active: true, created_at: now, updated_at: now },
      { id: uStoreFood, property_id: prop1, tenant_id: TID, store_code: 'UINV-ST-FOOD', store_name: 'Main Kitchen Food Store', store_type: 'Department', department: 'Food & Beverage', is_active: true, created_at: now, updated_at: now },
      { id: uStoreBev, property_id: prop1, tenant_id: TID, store_code: 'UINV-ST-BEV', store_name: 'Beverage Cellar & Bar Store', store_type: 'Department', department: 'Food & Beverage', is_active: true, created_at: now, updated_at: now },
      { id: uStoreHk, property_id: prop1, tenant_id: TID, store_code: 'UINV-ST-HK', store_name: 'Housekeeping Linen & Amenity Store', store_type: 'Department', department: 'Housekeeping', is_active: true, created_at: now, updated_at: now },
      { id: uStoreEng, property_id: prop1, tenant_id: TID, store_code: 'UINV-ST-ENG', store_name: 'Engineering Spare Parts Store', store_type: 'Department', department: 'Engineering', is_active: true, created_at: now, updated_at: now },
    ]);

    const itemSpecs = [
      { id: uItems[0], code: 'ITEM-001', name: 'Beef Tenderloin Prime', cat: 'Food', type: 'Consumable', uom: 'kg', cost: 920, par: 50, store: uStoreFood },
      { id: uItems[1], code: 'ITEM-002', name: 'Yirgacheffe Coffee Beans', cat: 'Beverage', type: 'Consumable', uom: 'kg', cost: 650, par: 30, store: uStoreBev },
      { id: uItems[2], code: 'ITEM-003', name: 'St. George Beer Crate (24x330ml)', cat: 'Beverage', type: 'Consumable', uom: 'crate', cost: 1100, par: 40, store: uStoreBev },
      { id: uItems[3], code: 'ITEM-004', name: 'Artisanal Bath Soap 40g', cat: 'Guest Amenities', type: 'Consumable', uom: 'pcs', cost: 35, par: 500, store: uStoreHk },
      { id: uItems[4], code: 'ITEM-005', name: 'King Fitted Sheet 400TC', cat: 'Linens', type: 'Reusable', uom: 'pcs', cost: 1850, par: 120, store: uStoreHk },
      { id: uItems[5], code: 'ITEM-006', name: 'HVAC Air Filter 20x20', cat: 'Engineering', type: 'Spare Part', uom: 'pcs', cost: 480, par: 25, store: uStoreEng },
    ];

    total += await upsertRows(
      'uinv_items',
      itemSpecs.map((it) => ({
        id: it.id,
        property_id: prop1,
        tenant_id: TID,
        item_code: it.code,
        item_name: it.name,
        category: it.cat,
        item_type: it.type,
        unit_of_measure: it.uom,
        inventory_controlled: true,
        batch_controlled: false,
        expiry_controlled: it.cat === 'Food',
        fefo_required: it.cat === 'Food',
        fifo_required: true,
        min_stock: Math.round(it.par * 0.25),
        reorder_point: Math.round(it.par * 0.4),
        safety_stock: Math.round(it.par * 0.15),
        par_level: it.par,
        default_store_id: it.store,
        costing_method: 'WeightedAverage',
        last_cost: it.cost,
        avg_cost: it.cost,
        standard_cost: it.cost,
        is_active: true,
        created_at: now,
        updated_at: now,
      }))
    );

    total += await upsertRows(
      'uinv_stock_balances',
      itemSpecs.map((it, idx) => ({
        id: id(0x0033, idx + 1),
        property_id: prop1,
        tenant_id: TID,
        item_id: it.id,
        store_id: it.store,
        on_hand: Math.round(it.par * 0.8),
        reserved: 0,
        allocated: 0,
        on_order: 0,
        in_transit: 0,
        damaged: 0,
        quarantined: 0,
        expired: 0,
        status: 'Available',
        unit_cost: it.cost,
        last_movement_date: now,
        created_at: now,
        updated_at: now,
      }))
    );

    total += await upsertRows(
      'uinv_stock_ledger',
      itemSpecs.map((it, idx) => ({
        id: id(0x0034, idx + 1),
        property_id: prop1,
        tenant_id: TID,
        item_id: it.id,
        store_id: it.store,
        transaction_type: 'Opening Balance',
        reference: 'OPEN-SAMPLE-2026',
        quantity_in: Math.round(it.par * 0.8),
        quantity_out: 0,
        balance: Math.round(it.par * 0.8),
        unit_cost: it.cost,
        value: Math.round(it.par * 0.8) * it.cost,
        performed_by: 'Sample Admin',
        reason: 'Initial tenant stock',
        transaction_date: now,
        created_at: now,
      }))
    );

    // Legacy inventory & vendors for compatibility
    total += await upsertRows('inventory_suppliers', [
      { id: id(0x0035, 1), property_id: prop1, tenant_id: TID, code: 'SUP-001', name: 'Addis Fresh Produce PLC', contact_person: 'Girma Tadesse', phone: '+251 911 555 010', email: 'orders@addisfresh.et', status: 'Active', rating: 5 },
      { id: id(0x0035, 2), property_id: prop1, tenant_id: TID, code: 'SUP-002', name: 'BGI Ethiopia', contact_person: 'Dawit Hailu', phone: '+251 11 466 0000', email: 'sales@bgiethiopia.com', status: 'Active', rating: 5 },
    ]);

    total += await upsertRows('vendors', [
      { id: id(0x0036, 1), property_id: prop1, tenant_id: TID, name: 'Addis Fresh Produce PLC', contact_name: 'Girma Tadesse', email: 'orders@addisfresh.et', phone: '+251 911 555 010', category: 'Food & Beverage', status: 'Active', balance: 42000, created_at: now, updated_at: now },
      { id: id(0x0036, 2), property_id: prop1, tenant_id: TID, name: 'Ethio Telecom', contact_name: 'Enterprise Billing', email: 'corp@ethiotelecom.et', phone: '+251 11 550 0000', category: 'Utilities', status: 'Active', balance: 18500, created_at: now, updated_at: now },
    ]);

    return total;
  });

  // 13. Engineering & Maintenance
  await seedSection('Engineering & Maintenance', async () => {
    let total = 0;
    total += await upsertRows('eng_technicians', [
      { id: id(0x0037, 1), property_id: prop1, tenant_id: TID, name: 'Henok Solomon', role: 'Supervisor', shift: 'Morning', status: 'Available', is_active: true, zone: 'All Floors', jobs_completed: 42, avg_response_min: 12, workload: 40, skills: ['HVAC', 'Electrical', 'BMS'], created_at: now, updated_at: now },
      { id: id(0x0037, 2), property_id: prop1, tenant_id: TID, name: 'Fikadu Bekele', role: 'Plumber', shift: 'Morning', status: 'On Task', is_active: true, zone: 'Floors 1-2', jobs_completed: 35, avg_response_min: 18, workload: 75, skills: ['Plumbing', 'Boilers'], created_at: now, updated_at: now },
    ]);

    total += await upsertRows('spare_parts', [
      { id: id(0x0038, 1), property_id: prop1, tenant_id: TID, part_number: 'SP-HVAC-01', part_name: 'HVAC Air Filter 20x20', category: 'HVAC', unit: 'pcs', min_stock: 10, max_stock: 40, current_stock: 20, unit_cost: 480, location: 'Engineering Store A1', created_at: now, updated_at: now },
      { id: id(0x0038, 2), property_id: prop1, tenant_id: TID, part_number: 'SP-PLM-04', part_name: 'Grohe Shower Mixer Cartridge', category: 'Plumbing', unit: 'pcs', min_stock: 5, max_stock: 20, current_stock: 8, unit_cost: 2400, location: 'Engineering Store B2', created_at: now, updated_at: now },
    ]);

    total += await upsertRows('pm_schedules', [
      { id: id(0x0039, 1), property_id: prop1, tenant_id: TID, schedule_name: 'Chiller Plant Weekly Inspection', frequency: 'Weekly', interval_days: 7, next_due_date: dayOffset(2), last_completed_date: dayOffset(-5), assigned_technician: 'Henok Solomon', priority: 'High', status: 'Active', created_at: now, updated_at: now },
      { id: id(0x0039, 2), property_id: prop1, tenant_id: TID, schedule_name: 'Generator Load Test', frequency: 'Monthly', interval_days: 30, next_due_date: dayOffset(10), last_completed_date: dayOffset(-20), assigned_technician: 'Henok Solomon', priority: 'High', status: 'Active', created_at: now, updated_at: now },
    ]);

    total += await upsertRows('work_requests', [
      { id: id(0x003a, 1), property_id: prop1, tenant_id: TID, wr_number: 'WR-SGH-001', request_date: dayOffset(0), source: 'Housekeeping', source_type: 'Internal', location: 'Room 206', room_number: '206', priority: 'High', type: 'Plumbing', description: 'Shower mixer valve dripping', status: 'Approved', requested_by: 'Chaltu Bekele', attachments: 0, created_at: now, updated_at: now },
    ]);

    total += await upsertRows('work_orders', [
      { id: id(0x003b, 1), property_id: prop1, tenant_id: TID, wo_number: 'WO-SGH-001', title: 'Replace Shower Mixer Cartridge - Room 206', description: 'Replace leaking Grohe cartridge and test water pressure', type: 'Corrective', priority: 'High', status: 'In Progress', assigned_to: 'Fikadu Bekele', room_number: '206', cost_estimate: 2400, created_date: dayOffset(0), scheduled_date: dayOffset(0) },
    ]);

    return total;
  });

  // 14. Finance & Accounting
  const apVendor1 = id(0x003e, 1);
  const apBill1 = id(0x003f, 1);
  const bank1 = id(0x003d, 1);
  const je1 = id(0x0040, 1);

  await seedSection('Finance & Accounting', async () => {
    let total = 0;
    const coa = [
      { id: id(0x003c, 1), property_id: prop1, tenant_id: TID, code: '1000', name: 'Cash on Hand', category: 'Asset', balance: 45000, currency: 'ETB', is_active: true },
      { id: id(0x003c, 2), property_id: prop1, tenant_id: TID, code: '1100', name: 'CBE Operating Account', category: 'Asset', balance: 2450000, currency: 'ETB', is_active: true },
      { id: id(0x003c, 3), property_id: prop1, tenant_id: TID, code: '1200', name: 'Accounts Receivable', category: 'Asset', balance: 272000, currency: 'ETB', is_active: true },
      { id: id(0x003c, 4), property_id: prop1, tenant_id: TID, code: '2000', name: 'Accounts Payable', category: 'Liability', balance: 145000, currency: 'ETB', is_active: true },
      { id: id(0x003c, 5), property_id: prop1, tenant_id: TID, code: '2100', name: 'VAT Output Payable (15%)', category: 'Liability', balance: 98500, currency: 'ETB', is_active: true },
      { id: id(0x003c, 6), property_id: prop1, tenant_id: TID, code: '3000', name: 'Retained Earnings', category: 'Equity', balance: 1500000, currency: 'ETB', is_active: true },
      { id: id(0x003c, 7), property_id: prop1, tenant_id: TID, code: '4000', name: 'Room Revenue', category: 'Revenue', balance: 1250000, currency: 'ETB', is_active: true },
      { id: id(0x003c, 8), property_id: prop1, tenant_id: TID, code: '4100', name: 'F&B Revenue', category: 'Revenue', balance: 480000, currency: 'ETB', is_active: true },
      { id: id(0x003c, 9), property_id: prop1, tenant_id: TID, code: '4200', name: 'Spa & Wellness Revenue', category: 'Revenue', balance: 120000, currency: 'ETB', is_active: true },
      { id: id(0x003c, 10), property_id: prop1, tenant_id: TID, code: '5000', name: 'Cost of Goods Sold - F&B', category: 'Expense', balance: 165000, currency: 'ETB', is_active: true },
      { id: id(0x003c, 11), property_id: prop1, tenant_id: TID, code: '5100', name: 'Payroll & Benefits Expense', category: 'Expense', balance: 410000, currency: 'ETB', is_active: true },
    ];
    total += await upsertRows('chart_of_accounts', coa);

    const periodStart = new Date();
    periodStart.setDate(1);
    const periodEnd = new Date(periodStart.getFullYear(), periodStart.getMonth() + 1, 0);
    total += await upsertRows('accounting_periods', [
      { id: id(0x0041, 1), property_id: prop1, tenant_id: TID, period_name: `${periodStart.toLocaleString('en-US', { month: 'short' })} ${periodStart.getFullYear()}`, period_start: periodStart.toISOString().slice(0, 10), period_end: periodEnd.toISOString().slice(0, 10), status: 'Open', journal_count: 1, created_at: now, updated_at: now },
    ]);

    total += await upsertRows('bank_accounts', [
      { id: bank1, property_id: prop1, tenant_id: TID, account_name: 'CBE Main Operating', bank_name: 'Commercial Bank of Ethiopia', account_number: '1000123456789', account_type: 'Checking', currency: 'ETB', is_active: true, is_default_for_sales: true, is_default_for_expenses: true, opening_balance: 2000000, current_balance: 2450000, balance: 2450000, status: 'Active', created_at: now, updated_at: now },
    ]);

    total += await upsertRows('ap_vendors', [
      { id: apVendor1, property_id: prop1, tenant_id: TID, vendor_code: 'APV-001', name: 'Addis Fresh Produce PLC', tin: '0044556677', payment_terms: 'Net 30', category: 'Food & Beverage', is_withholding_agent: true, withholding_rate: 2, contact_person: 'Girma Tadesse', email: 'orders@addisfresh.et', phone: '+251 911 555 010', is_active: true, current_balance: 46000, created_at: now, updated_at: now },
    ]);

    total += await upsertRows('ap_bills', [
      { id: apBill1, property_id: prop1, tenant_id: TID, bill_number: 'BILL-2026-001', vendor_id: apVendor1, bill_date: dayOffset(-5), due_date: dayOffset(25), description: 'Weekly fresh produce & meats delivery', status: 'Approved', subtotal: 40000, tax_amount: 6000, withholding_amount: 800, total_amount: 46000, paid_amount: 0, currency: 'ETB', created_at: now, updated_at: now },
    ]);

    total += await upsertRows('journal_entries', [
      { id: je1, property_id: prop1, tenant_id: TID, entry_date: dayOffset(-1), reference: 'JE-SGH-0001', description: 'Daily Room Revenue Recognition', status: 'Posted', created_by: 'Rahel Desta', amount: 46500, lines: [{ account: '1200', debit: 46500, credit: 0 }, { account: '4000', debit: 0, credit: 46500 }], attachments: [], total_debit: 46500, total_credit: 46500, posted_at: now, created_at: now, updated_at: now },
    ]);

    total += await upsertRows('journal_lines', [
      { id: id(0x0042, 1), property_id: prop1, tenant_id: TID, journal_entry_id: je1, line_number: 1, account_code: '1200', account_name: 'Accounts Receivable', debit: 46500, credit: 0, is_reversing: false, created_at: now },
      { id: id(0x0042, 2), property_id: prop1, tenant_id: TID, journal_entry_id: je1, line_number: 2, account_code: '4000', account_name: 'Room Revenue', debit: 0, credit: 46500, is_reversing: false, created_at: now },
    ]);

    total += await upsertRows('fixed_assets', [
      { id: id(0x0043, 1), property_id: prop1, tenant_id: TID, asset_code: 'FA-001', asset_name: 'Cummins 500kVA Standby Generator', asset_category: 'Machinery & Plant', location: 'Utility Plant', purchase_date: '2024-01-15', purchase_cost: 3200000, salvage_value: 200000, useful_life_years: 10, depreciation_method: 'Straight Line', accumulated_depreciation: 600000, net_book_value: 2600000, status: 'Active' },
    ]);

    total += await upsertRows('admin_tax_rules', [
      { id: id(0x0044, 1), property_id: prop1, tenant_id: TID, code: 'VAT-15', name: 'ERCA Standard VAT 15%', tax_type: 'vat', rate: 15, applies_to: 'all', calc_base: 'subtotal', inclusive: false, active: true, created_at: now, updated_at: now },
      { id: id(0x0044, 2), property_id: prop1, tenant_id: TID, code: 'SVC-10', name: 'Hospitality Service Charge 10%', tax_type: 'service_charge', rate: 10, applies_to: 'rooms,fb', calc_base: 'subtotal', inclusive: false, active: true, created_at: now, updated_at: now },
    ]);

    return total;
  });

  // 15. HR & Employees
  const empDriver1 = id(0x0045, 9);
  await seedSection('HR & Employees', async () => {
    const emps = [
      { id: id(0x0045, 1), name: 'Dawit Mekonnen', email: 'gm@sample.seledabet.com', phone: '+251 911 100 001', department: 'Executive', position: 'General Manager', status: 'Active', hire_date: '2023-01-10', salary: 85000, basic_salary: 70000, allowance_amount: 15000, avatar_initials: 'DM', employee_number: 'EMP-001' },
      { id: id(0x0045, 2), name: 'Selamawit Tadesse', email: 'fo@sample.seledabet.com', phone: '+251 911 100 002', department: 'Front Office', position: 'Front Office Manager', status: 'Active', hire_date: '2023-03-15', salary: 42000, basic_salary: 36000, allowance_amount: 6000, avatar_initials: 'ST', employee_number: 'EMP-002' },
      { id: id(0x0045, 3), name: 'Tigist Bekele', email: 'hk@sample.seledabet.com', phone: '+251 911 100 003', department: 'Housekeeping', position: 'Executive Housekeeper', status: 'Active', hire_date: '2023-04-01', salary: 35000, basic_salary: 30000, allowance_amount: 5000, avatar_initials: 'TB', employee_number: 'EMP-003' },
      { id: id(0x0045, 4), name: 'Yohannes Girma', email: 'fb@sample.seledabet.com', phone: '+251 911 100 004', department: 'Food & Beverage', position: 'F&B Director', status: 'Active', hire_date: '2023-02-20', salary: 48000, basic_salary: 40000, allowance_amount: 8000, avatar_initials: 'YG', employee_number: 'EMP-004' },
      { id: id(0x0045, 5), name: 'Rahel Desta', email: 'finance@sample.seledabet.com', phone: '+251 911 100 005', department: 'Finance', position: 'Finance Controller', status: 'Active', hire_date: '2023-01-25', salary: 55000, basic_salary: 45000, allowance_amount: 10000, avatar_initials: 'RD', employee_number: 'EMP-005' },
      { id: id(0x0045, 6), name: 'Henok Solomon', email: 'eng@sample.seledabet.com', phone: '+251 911 100 006', department: 'Engineering', position: 'Chief Engineer', status: 'Active', hire_date: '2023-05-12', salary: 45000, basic_salary: 38000, allowance_amount: 7000, avatar_initials: 'HS', employee_number: 'EMP-006' },
      { id: id(0x0045, 7), name: 'Almaz Tadesse', email: 'almaz.t@sample.seledabet.com', phone: '+251 911 100 007', department: 'Housekeeping', position: 'Room Attendant', status: 'Active', hire_date: '2024-01-05', salary: 14000, basic_salary: 12000, allowance_amount: 2000, avatar_initials: 'AT', employee_number: 'EMP-007' },
      { id: id(0x0045, 8), name: 'Liya Tesfaye', email: 'liya.t@sample.seledabet.com', phone: '+251 911 100 008', department: 'Spa & Wellness', position: 'Lead Spa Therapist', status: 'Active', hire_date: '2024-02-10', salary: 22000, basic_salary: 18000, allowance_amount: 4000, avatar_initials: 'LT', employee_number: 'EMP-008' },
      { id: empDriver1, name: 'Tewodros Assefa', email: 'transport@sample.seledabet.com', phone: '+251 911 100 009', department: 'Transportation', position: 'VIP Chauffeur', status: 'Active', hire_date: '2023-08-01', salary: 19000, basic_salary: 16000, allowance_amount: 3000, avatar_initials: 'TA', employee_number: 'EMP-009' },
    ];
    return await upsertRows(
      'employees',
      emps.map((e) => ({ ...e, property_id: prop1, tenant_id: TID, employment_type: 'Full-time', nationality: 'Ethiopia', created_at: now, updated_at: now }))
    );
  });

  // 16. Sales & Banquet Events
  await seedSection('Sales CRM & Banquet Events', async () => {
    let total = 0;
    const lead1 = id(0x0046, 1);
    const propSal1 = id(0x0047, 1);
    const venueBallroom = id(0x0048, 1);
    const venueBoard = id(0x0048, 2);

    total += await upsertRows('sales_leads', [
      { id: lead1, property_id: prop1, tenant_id: TID, lead_number: 'LD-SGH-001', lead_name: 'UNICEF Annual Planning Retreat', company: 'UNICEF Ethiopia', contact_person: 'Dr. Marta Lemma', contact_email: 'mlemma@unicef.org', contact_phone: '+251 11 518 4000', source: 'Referral', stage: 'Proposal Sent', opportunity_value: 450000, expected_close_date: dayOffset(14), priority: 'High' },
    ]);

    total += await upsertRows('sales_proposals', [
      { id: propSal1, property_id: prop1, tenant_id: TID, proposal_number: 'PRP-SGH-001', lead_id: lead1, title: 'UNICEF 3-Day Retreat & 25 Rooms', event_type: 'Conference', guest_count: 80, room_nights: 75, proposed_revenue: 450000, discount_percent: 10, status: 'Sent', valid_until: dayOffset(21), sent_date: dayOffset(-2) },
    ]);

    total += await upsertRows('sales_contracts', [
      { id: id(0x0049, 1), property_id: prop1, tenant_id: TID, contract_number: 'CTR-SGH-001', corporate_account_id: corp2, title: 'AU Health Summit Master Agreement', event_type: 'Summit', start_date: dayOffset(5), end_date: dayOffset(8), guest_count: 120, room_nights: 45, total_value: 680000, deposit_amount: 200000, deposit_paid: true, status: 'Signed', signed_by_client: 'Amina Diallo', signed_date: dayOffset(-7) },
    ]);

    total += await upsertRows('banquet_venues', [
      { id: venueBallroom, property_id: prop1, tenant_id: TID, venue_name: 'Grand Addis Ballroom', venue_type: 'Ballroom', capacity: 450, area: 650, floor: 'Mezzanine', features: ['4K LED Wall', 'Simultaneous Translation Booths', 'Stage', 'Divisible'], layouts: ['Theater', 'Banquet', 'Classroom'], hourly_rate: 12000, daily_rate: 85000, is_active: true },
      { id: venueBoard, property_id: prop1, tenant_id: TID, venue_name: 'Entoto Executive Boardroom', venue_type: 'Boardroom', capacity: 24, area: 85, floor: '2nd Floor', features: ['Video Conferencing', 'Smart Board', 'Espresso Station'], layouts: ['Boardroom'], hourly_rate: 3500, daily_rate: 22000, is_active: true },
    ]);

    total += await upsertRows('banquet_events', [
      { id: id(0x004a, 1), property_id: prop1, event_name: 'AU Regional Health Summit', event_date: dayOffset(5), end_date: dayOffset(8), client_name: 'African Union Commission', client_id: corp2, organizer_name: 'Amina Diallo', event_type: 'Conference', guest_count: 120, venue_ids: [venueBallroom], status: 'Confirmed', estimated_revenue: 340000, deposit_amount: 100000, notes: 'Includes morning/afternoon coffee breaks & buffet lunch' },
      { id: id(0x004a, 2), property_id: prop1, event_name: 'Safaricom Leadership Workshop', event_date: dayOffset(2), end_date: dayOffset(2), client_name: 'Safaricom Ethiopia', client_id: corp3, organizer_name: 'Daniel Hailu', event_type: 'Corporate Meeting', guest_count: 20, venue_ids: [venueBoard], status: 'Confirmed', estimated_revenue: 48000, deposit_amount: 24000 },
    ]);

    return total;
  });

  // 17. Spa & Wellness
  await seedSection('Spa & Wellness', async () => {
    let total = 0;
    const tr1 = id(0x004b, 1);
    const tr2 = id(0x004b, 2);
    const th1 = id(0x004c, 1);
    const sr1 = id(0x004d, 1);

    total += await upsertRows('spa_treatments', [
      { id: tr1, property_id: prop1, tenant_id: TID, name: 'Signature Swedish Massage', category: 'Massage', duration_minutes: 60, price: 2300, is_active: true, is_popular: true, therapist_qualifications: ['Massage Therapy'], description: 'Full-body relaxing massage with warm aromatic oils', created_at: now, updated_at: now },
      { id: tr2, property_id: prop1, tenant_id: TID, name: 'Ethiopian Coffee & Honey Scrub', category: 'Body Treatment', duration_minutes: 45, price: 1900, is_active: true, is_popular: true, therapist_qualifications: ['Body Treatments'], description: 'Exfoliating Yirgacheffe coffee & highland honey scrub', created_at: now, updated_at: now },
    ]);

    total += await upsertRows('spa_therapists', [
      { id: th1, property_id: prop1, tenant_id: TID, name: 'Liya Tesfaye', title: 'Senior Spa Therapist', specialties: ['Swedish Massage', 'Deep Tissue', 'Body Scrub'], status: 'Available', certifications: ['CIDESCO', 'Aromatherapy'], languages: ['Amharic', 'English'], employment_type: 'Full-time', rating: 4.9, role: 'Therapist', shift: 'Morning', workload: 50, created_at: now, updated_at: now },
    ]);

    total += await upsertRows('spa_rooms', [
      { id: sr1, property_id: prop1, tenant_id: TID, name: 'Serenity Suite 1', room_type: 'Single Treatment', category: 'Treatment Room', capacity: 1, status: 'Available', current_occupancy: 0, equipment: ['Heated Table', 'Diffuser'], features: ['Private Shower', 'Soundproofing'], is_bookable: true, created_at: now, updated_at: now },
    ]);

    total += await upsertRows('spa_appointments', [
      { id: id(0x004e, 1), property_id: prop1, tenant_id: TID, guest_id: guestIds[0], guest_name: 'Dr. Elena Rostova', treatment_id: tr1, treatment: 'Signature Swedish Massage', therapist_id: th1, therapist: 'Liya Tesfaye', room_id: sr1, room: 'Serenity Suite 1', appointment_date: dayOffset(0), start_time: '16:00', duration_minutes: 60, status: 'Confirmed', source: 'GuestPortal', amount: 2300, created_at: now, updated_at: now },
    ]);

    return total;
  });

  // 18. Transportation & Security
  await seedSection('Transportation & Security', async () => {
    let total = 0;
    const veh1 = id(0x004f, 1);
    const drv1 = id(0x0050, 1);

    total += await upsertRows('transport_config_items', [
      { id: id(0x0051, 1), property_id: prop1, tenant_id: TID, item_group: 'transport_type', name: 'Airport Transfer (Bole ADD)', active: true, base_rate: 1500, capacity: 4, sort_order: 1, created_at: now, updated_at: now },
      { id: id(0x0051, 2), property_id: prop1, tenant_id: TID, item_group: 'transport_type', name: 'VIP City Chauffeur (Half Day)', active: true, base_rate: 4500, capacity: 3, sort_order: 2, created_at: now, updated_at: now },
    ]);

    total += await upsertRows('transport_vehicles', [
      { id: veh1, property_id: prop1, tenant_id: TID, vehicle_number: 'SGH-VIP-01', registration_number: 'AA-3-B45890', make: 'Mercedes-Benz', model: 'E-Class', year: 2024, color: 'Obsidian Black', category: 'Sedan', capacity: 3, fuel_type: 'Hybrid', status: 'Active', purchase_price: 8500000, current_value: 7900000, mileage: 14200, fuel_level: 90, utilization: 65, condition: 'Excellent', created_at: now, updated_at: now },
    ]);

    total += await upsertRows('transport_drivers', [
      { id: drv1, property_id: prop1, tenant_id: TID, employee_id: empDriver1, license_number: 'ET-DL-883920', license_category: 'Public 1', certifications: ['Defensive Driving', 'VIP Protocol'], assigned_vehicle: veh1, shift: 'Day', incidents: 0, total_trips: 148, performance: 98, status: 'Active', created_at: now, updated_at: now },
    ]);

    total += await upsertRows('transport_requests', [
      { id: id(0x0052, 1), property_id: prop1, tenant_id: TID, request_number: 'TR-SGH-001', guest_id: guestIds[3], guest_name: 'Fatima Al-Mansoor', reservation_id: resIds[5], type: 'Airport Pickup', source: 'Front Office', pickup_location: 'Bole International Airport (ADD)', destination: 'Sample Grand Hotel & Spa', scheduled_time: isoOffset(0, 15), passenger_count: 2, luggage_count: 3, status: 'Assigned', priority: 'High', assigned_vehicle: veh1, driver_id: drv1, amount: 1500, created_at: now, updated_at: now },
    ]);

    total += await upsertRows('airport_shuttle_requests', [
      { id: id(0x0053, 1), property_id: prop1, tenant_id: TID, guest_id: guestIds[3], reservation_id: resIds[5], guest_name: 'Fatima Al-Mansoor', scheduled_date: dayOffset(0), scheduled_time: '15:00', shuttle_type: 'Pickup', flight_number: 'ET 601', flight_time: '14:40', status: 'Confirmed', quantity: 2, pickup_location: 'Bole Terminal 2', dropoff_location: 'Sample Grand Hotel', created_at: now, updated_at: now },
    ]);

    total += await upsertRows('sec_incidents', [
      { id: id(0x0054, 1), property_id: prop1, tenant_id: TID, incident_type: 'Unattended Luggage', location: 'Main Lobby', priority: 'Low', status: 'Resolved', reported_at: isoOffset(-1, 16), reported_by: 'Lobby Security', description: 'Owner located at reception within 5 minutes', created_at: now, updated_at: now },
    ]);

    return total;
  });

  // 19. Admin Control Plane (Departments, Feature Flags, Devices)
  await seedSection('Admin Control Plane', async () => {
    let total = 0;
    total += await upsertRows('admin_departments', [
      { id: id(0x0055, 1), property_id: prop1, tenant_id: TID, code: 'FO', name: 'Front Office', head_name: 'Selamawit Tadesse', cost_center: 'CC-100', status: 'active', created_at: now, updated_at: now },
      { id: id(0x0055, 2), property_id: prop1, tenant_id: TID, code: 'HK', name: 'Housekeeping', head_name: 'Tigist Bekele', cost_center: 'CC-200', status: 'active', created_at: now, updated_at: now },
      { id: id(0x0055, 3), property_id: prop1, tenant_id: TID, code: 'FB', name: 'Food & Beverage', head_name: 'Yohannes Girma', cost_center: 'CC-300', status: 'active', created_at: now, updated_at: now },
      { id: id(0x0055, 4), property_id: prop1, tenant_id: TID, code: 'FIN', name: 'Finance & Accounting', head_name: 'Rahel Desta', cost_center: 'CC-400', status: 'active', created_at: now, updated_at: now },
    ]);

    total += await upsertRows('admin_feature_flags', [
      { id: id(0x0056, 1), property_id: prop1, tenant_id: TID, flag_key: 'guest_mobile_checkin', name: 'Guest Mobile Check-in', description: 'Enable online pre-arrival & mobile check-in', enabled: true, rollout_pct: 100, environment: 'production', created_at: now, updated_at: now },
      { id: id(0x0056, 2), property_id: prop1, tenant_id: TID, flag_key: 'digital_room_keys', name: 'Digital Room Keys', description: 'Allow BLE/mobile key issuance', enabled: true, rollout_pct: 100, environment: 'production', created_at: now, updated_at: now },
    ]);

    total += await upsertRows('admin_devices', [
      { id: id(0x0057, 1), property_id: prop1, tenant_id: TID, name: 'Front Desk Key Encoder #1', device_type: 'RFID Encoder', location: 'Reception Desk 1', ip_address: '10.0.10.50', status: 'online', created_at: now, updated_at: now },
    ]);

    return total;
  });

  // Summary
  const failed = results.filter((r) => !r.ok);
  const totalRows = results.reduce((sum, r) => sum + (r.count || 0), 0);
  console.log(`\n=== Done: ${results.length - failed.length}/${results.length} sections succeeded (${totalRows} rows upserted) ===`);
  if (failed.length > 0) {
    console.log('\nFailures:');
    for (const f of failed) console.log(`  - ${f.section}: ${f.error}`);
    process.exit(1);
  }
  console.log('\nSample Tenant Login Credentials (password: Sample@2026!):');
  console.log('  Admin:       admin@sample.seledabet.com');
  console.log('  GM:          gm@sample.seledabet.com');
  console.log('  FrontOffice: fo@sample.seledabet.com');
  console.log('  Housekeeping:hk@sample.seledabet.com');
  console.log('  F&B:         fb@sample.seledabet.com');
  console.log('  Finance:     finance@sample.seledabet.com');
  console.log('  Inventory:   inv@sample.seledabet.com');
  console.log('  Procurement: proc@sample.seledabet.com');
  console.log('  Sales:       sales@sample.seledabet.com');
  console.log('  Operations:  ops@sample.seledabet.com');
  console.log('  Engineering: eng@sample.seledabet.com');
  console.log('  Transport:   transport@sample.seledabet.com');
  console.log('\nGuest Portal Test Guest:');
  console.log('  Name: Dr. Elena Rostova  |  Bootstrap Password: ' + guestIds[0]);
  console.log('  Or direct link: /guest/dashboard?guestId=' + guestIds[0] + '&reservationId=' + resIds[0]);
}

main().catch((err) => {
  console.error('Fatal seed error:', err);
  process.exit(1);
});
