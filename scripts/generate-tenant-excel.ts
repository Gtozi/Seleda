/**
 * Generates an Excel (.xlsx) workbook for SuperAdmin tenant data import
 * from scripts/sample-tenant-data.json.
 *
 * Run: npx tsx scripts/generate-tenant-excel.ts
 */
import fs from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';

const INPUT_JSON = path.resolve('scripts/sample-tenant-data.json');
const OUTPUT_XLSX = path.resolve('scripts/tenant-import-template.xlsx');

// Tables supported by POST /api/admin/tenants/:tenantId/import in dependency order
const IMPORTABLE_TABLES = [
  'properties',
  'room_types',
  'rooms',
  'seasons',
  'rate_plans',
  'packages',
  'yield_policies',
  'rms_promotions',
  'corporate_accounts',
  'guests',
  'reservations',
  'chart_of_accounts',
  'folios',
  'folio_lines',
  'folio_payments',
  'cashier_shifts',
  'group_profiles',
  'group_bookings',
  'group_blocks',
  'pre_registrations',
  'guest_services',
  'guest_requests',
  'guest_communications',
  'guest_feedback',
  'lost_found',
  'mobile_check_ins',
  'digital_keys',
  'guest_notifications',
  'guest_faqs',
  'guest_payment_methods',
  'loyalty_transactions',
  'public_testimonials',
  'housekeeping_task_mgmt',
  'hk_linen_stock',
  'hk_amenity_stock',
  'housekeeping_maintenance_issues',
  'housekeeping_communication_messages',
  'outlets',
  'fb_kds_stations',
  'menu_items',
  'ingredients',
  'recipes',
  'fb_room_service_menu_items',
  'orders',
  'fb_room_service_orders',
  'uinv_stores',
  'uinv_items',
  'uinv_stock_balances',
  'uinv_stock_ledger',
  'inventory_suppliers',
  'vendors',
  'eng_technicians',
  'spare_parts',
  'pm_schedules',
  'work_requests',
  'work_orders',
  'accounting_periods',
  'bank_accounts',
  'ap_vendors',
  'ap_bills',
  'journal_entries',
  'journal_lines',
  'fixed_assets',
  'admin_tax_rules',
  'employees',
  'sales_leads',
  'sales_proposals',
  'sales_contracts',
  'banquet_venues',
  'banquet_events',
  'spa_treatments',
  'spa_therapists',
  'spa_rooms',
  'spa_appointments',
  'transport_config_items',
  'transport_vehicles',
  'transport_drivers',
  'transport_requests',
  'airport_shuttle_requests',
  'sec_incidents',
  'admin_departments',
  'admin_feature_flags',
  'admin_devices',
];

// Excel limits sheet names to 31 characters
const SHEET_NAMES: Record<string, string> = {
  housekeeping_communication_messages: 'hk_comm_messages',
};

function serializeCell(val: unknown): string | number | boolean | null {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') return JSON.stringify(val);
  return val as string | number | boolean;
}

function main() {
  if (!fs.existsSync(INPUT_JSON)) {
    console.error(`Missing ${INPUT_JSON}. Run the JSON export first.`);
    process.exit(1);
  }

  const raw = JSON.parse(fs.readFileSync(INPUT_JSON, 'utf-8'));
  const tables: Record<string, Record<string, any>[]> = raw.tables || {};

  const wb = XLSX.utils.book_new();

  // 1. Instructions sheet
  const instructionsRows = [
    { Step: '1', Topic: 'Overview', Details: 'Each tab in this workbook corresponds to a database table in SELEDA ERP. Pre-filled rows are realistic examples from the "sample" tenant.' },
    { Step: '2', Topic: 'Editing Rows', Details: 'Edit existing rows or add new rows below the headers. Keep UUIDs unique (or use fresh UUIDs for new tenants so they do not collide with other tenants).' },
    { Step: '3', Topic: 'tenant_id Column', Details: 'You can leave tenant_id as-is or blank — SuperAdmin automatically stamps the target tenant_id on import.' },
    { Step: '4', Topic: 'JSON Columns', Details: 'Columns containing JSON objects or arrays (like address, amenities, preferences, checklist) must remain valid JSON text.' },
    { Step: '5', Topic: 'Empty Tabs', Details: 'Leave a tab empty (headers only, or delete rows) if you do not want to import records for that table.' },
    { Step: '6', Topic: 'Uploading via SuperAdmin', Details: 'Log in to SuperAdmin -> Tenants -> click "Export/Import Data" on your target tenant -> click "Import Data" -> select this .xlsx file -> click "Import Backup".' },
  ];
  const instSheet = XLSX.utils.json_to_sheet(instructionsRows);
  instSheet['!cols'] = [{ wch: 8 }, { wch: 24 }, { wch: 110 }];
  XLSX.utils.book_append_sheet(wb, instSheet, 'Instructions');

  let sheetCount = 0;
  let rowCount = 0;

  for (const tableName of IMPORTABLE_TABLES) {
    const rows = tables[tableName];
    if (!Array.isArray(rows) || rows.length === 0) continue;

    // Strip tenant_id? Keep it visible or omit; keeping all columns except internal noise is fine,
    // and server overwrites tenant_id with target tenantId anyway.
    const formatted = rows.map((r) => {
      const obj: Record<string, any> = {};
      for (const [k, v] of Object.entries(r)) {
        if (k === 'tenant_id') continue; // stamped automatically by SuperAdmin import
        obj[k] = serializeCell(v);
      }
      return obj;
    });

    const ws = XLSX.utils.json_to_sheet(formatted);
    const headers = Object.keys(formatted[0] || {});
    ws['!cols'] = headers.map((h) => ({ wch: Math.min(42, Math.max(14, h.length + 4)) }));

    const sheetName = SHEET_NAMES[tableName] || tableName;
    if (sheetName.length > 31) {
      throw new Error(`Sheet name too long (${sheetName.length} > 31): ${sheetName}`);
    }
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    sheetCount++;
    rowCount += formatted.length;
  }

  XLSX.writeFile(wb, OUTPUT_XLSX);
  console.log(`Generated ${OUTPUT_XLSX} with ${sheetCount} data sheets (+ Instructions), ${rowCount} sample rows.`);
}

main();
