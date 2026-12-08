/**
 * @license
 * SPDX-License-Identifier: Apache-2.5
 */
import { useState, useEffect, useCallback } from 'react';

// ── Types for dynamic module registry ─────────────────────────

export interface ModuleDefinition {
  id: string;
  department: string;
  label: string;
  icon: string;
  description: string;
  is_active: boolean;
  sort_order: number;
}

export interface PermissionCategoryDefinition {
  id: string;
  label: string;
  icon: string;
  actions: string[];
  sort_order: number;
}

export interface DepartmentPermissionMapping {
  department: string;
  category_id: string;
  sort_order: number;
}

export interface DepartmentMeta {
  id: string;
  label: string;
  icon: string;
  color: string;
}

export interface ModuleRegistry {
  modules: ModuleDefinition[];
  permissionCategories: PermissionCategoryDefinition[];
  departmentPermissionCategories: DepartmentPermissionMapping[];
  departments: DepartmentMeta[];
}

// ── Static fallbacks (used when DB is unavailable or loading) ──

// Permission categories and actions
export const PERMISSION_CATEGORIES = [
  { id: 'users', label: 'User Management', icon: '👥', actions: ['read', 'create', 'update', 'delete'] },
  { id: 'roles', label: 'Role Management', icon: '🔐', actions: ['read', 'create', 'update', 'delete'] },
  { id: 'bookings', label: 'Bookings', icon: '📅', actions: ['read', 'create', 'update', 'delete', 'check_in', 'check_out'] },
  { id: 'rooms', label: 'Rooms', icon: '🛏️', actions: ['read', 'create', 'update', 'delete'] },
  { id: 'guests', label: 'Guests', icon: '👤', actions: ['read', 'create', 'update', 'delete'] },
  { id: 'reports', label: 'Reports', icon: '📊', actions: ['read', 'export'] },
  { id: 'billing', label: 'Billing & Payments', icon: '💳', actions: ['read', 'create', 'update', 'refund'] },
  { id: 'inventory', label: 'Inventory', icon: '📦', actions: ['read', 'create', 'update', 'delete'] },
  { id: 'settings', label: 'System Settings', icon: '⚙️', actions: ['read', 'update'] },
  { id: 'audit', label: 'Audit Logs', icon: '📋', actions: ['read'] },
  { id: 'pos_sales', label: 'POS Sales', icon: '🛒', actions: ['read', 'create', 'update', 'delete', 'refund'] },
  { id: 'pos_inventory', label: 'POS Inventory', icon: '📦', actions: ['read', 'create', 'update', 'delete', 'adjust'] },
  { id: 'pos_reports', label: 'POS Reports', icon: '📊', actions: ['read', 'export', 'view_shifts'] },
  { id: 'pos_settings', label: 'POS Settings', icon: '⚙️', actions: ['read', 'update', 'manage_outlets'] },
];

// Department-specific permission categories
export const DEPARTMENT_PERMISSION_CATEGORIES: Record<string, typeof PERMISSION_CATEGORIES> = {
  fnb: [
    { id: 'pos_sales', label: 'POS Sales', icon: '🛒', actions: ['read', 'create', 'update', 'delete', 'refund', 'void'] },
    { id: 'pos_kitchen', label: 'Kitchen Display', icon: '👨‍🍳', actions: ['read', 'update', 'complete_orders'] },
    { id: 'pos_inventory', label: 'POS Inventory', icon: '📦', actions: ['read', 'create', 'update', 'adjust'] },
    { id: 'pos_cash_management', label: 'Cash Management', icon: '💵', actions: ['read', 'create', 'cash_in', 'cash_out', 'declare_float'] },
    { id: 'pos_reports', label: 'POS Reports', icon: '📊', actions: ['read', 'export', 'view_shifts'] },
    { id: 'pos_settings', label: 'POS Settings', icon: '⚙️', actions: ['read', 'update', 'manage_outlets', 'manage_menus'] },
    { id: 'inventory', label: 'Inventory', icon: '📦', actions: ['read', 'create', 'update'] },
    { id: 'billing', label: 'Billing', icon: '💳', actions: ['read', 'create', 'update'] },
    { id: 'reports', label: 'Reports', icon: '📊', actions: ['read', 'export'] },
  ],
  frontoffice: [
    { id: 'bookings', label: 'Bookings', icon: '📅', actions: ['read', 'create', 'update', 'delete', 'check_in', 'check_out'] },
    { id: 'guests', label: 'Guests', icon: '👤', actions: ['read', 'create', 'update', 'delete'] },
    { id: 'rooms', label: 'Rooms', icon: '🛏️', actions: ['read', 'update'] },
    { id: 'billing', label: 'Billing', icon: '💳', actions: ['read', 'create', 'update'] },
    { id: 'reports', label: 'Reports', icon: '📊', actions: ['read', 'export'] },
  ],
  housekeeping: [
    { id: 'rooms', label: 'Rooms', icon: '🛏️', actions: ['read', 'create', 'update', 'delete'] },
    { id: 'housekeeping', label: 'Housekeeping', icon: '🧹', actions: ['read', 'create', 'update', 'delete'] },
    { id: 'reports', label: 'Reports', icon: '📊', actions: ['read'] },
  ],
  engineering: [
    { id: 'rooms', label: 'Rooms', icon: '🛏️', actions: ['read', 'update'] },
    { id: 'maintenance', label: 'Maintenance', icon: '🔧', actions: ['read', 'create', 'update', 'delete'] },
    { id: 'reports', label: 'Reports', icon: '📊', actions: ['read'] },
  ],
  maintenance: [
    { id: 'rooms', label: 'Rooms', icon: '🛏️', actions: ['read', 'update'] },
    { id: 'maintenance', label: 'Maintenance', icon: '🔧', actions: ['read', 'create', 'update', 'delete'] },
    { id: 'reports', label: 'Reports', icon: '📊', actions: ['read'] },
  ],
  finance: [
    { id: 'billing', label: 'Billing & Payments', icon: '💳', actions: ['read', 'create', 'update', 'refund'] },
    { id: 'reports', label: 'Reports', icon: '📊', actions: ['read', 'export'] },
    { id: 'settings', label: 'Settings', icon: '⚙️', actions: ['read', 'update'] },
  ],
  hr: [
    { id: 'users', label: 'User Management', icon: '👥', actions: ['read', 'create', 'update', 'delete'] },
    { id: 'reports', label: 'Reports', icon: '📊', actions: ['read', 'export'] },
  ],
  inventory: [
    { id: 'inventory', label: 'Inventory', icon: '📦', actions: ['read', 'create', 'update', 'delete'] },
    { id: 'reports', label: 'Reports', icon: '📊', actions: ['read', 'export'] },
  ],
  procurement: [
    { id: 'inventory', label: 'Inventory', icon: '📦', actions: ['read', 'create', 'update'] },
    { id: 'reports', label: 'Reports', icon: '📊', actions: ['read', 'export'] },
  ],
  executive: [
    { id: 'reports', label: 'Reports', icon: '📊', actions: ['read', 'export'] },
    { id: 'billing', label: 'Billing & Payments', icon: '💳', actions: ['read'] },
    { id: 'settings', label: 'Settings', icon: '⚙️', actions: ['read', 'update'] },
    { id: 'audit', label: 'Audit Logs', icon: '📋', actions: ['read'] },
  ],
  admin: [
    { id: 'users', label: 'User Management', icon: '👥', actions: ['read', 'create', 'update', 'delete'] },
    { id: 'roles', label: 'Role Management', icon: '🔐', actions: ['read', 'create', 'update', 'delete'] },
    { id: 'settings', label: 'System Settings', icon: '⚙️', actions: ['read', 'update'] },
    { id: 'audit', label: 'Audit Logs', icon: '📋', actions: ['read'] },
    { id: 'reports', label: 'Reports', icon: '📊', actions: ['read', 'export'] },
  ],
  operations: [
    { id: 'bookings', label: 'Bookings', icon: '📅', actions: ['read', 'update'] },
    { id: 'rooms', label: 'Rooms', icon: '🛏️', actions: ['read', 'update'] },
    { id: 'guests', label: 'Guests', icon: '👤', actions: ['read', 'update'] },
    { id: 'housekeeping', label: 'Housekeeping', icon: '🧹', actions: ['read', 'update'] },
    { id: 'maintenance', label: 'Maintenance', icon: '🔧', actions: ['read', 'update'] },
    { id: 'reports', label: 'Reports', icon: '📊', actions: ['read', 'export'] },
  ],
  sales: [
    { id: 'bookings', label: 'Bookings', icon: '📅', actions: ['read', 'create', 'update'] },
    { id: 'guests', label: 'Guests', icon: '👤', actions: ['read', 'create', 'update'] },
    { id: 'billing', label: 'Billing & Payments', icon: '💳', actions: ['read'] },
    { id: 'reports', label: 'Reports', icon: '📊', actions: ['read', 'export'] },
  ],
  security: [
    { id: 'rooms', label: 'Rooms', icon: '🛏️', actions: ['read'] },
    { id: 'guests', label: 'Guests', icon: '👤', actions: ['read'] },
    { id: 'audit', label: 'Audit Logs', icon: '📋', actions: ['read'] },
    { id: 'reports', label: 'Reports', icon: '📊', actions: ['read', 'export'] },
  ],
  transportation: [
    { id: 'bookings', label: 'Bookings', icon: '📅', actions: ['read', 'update'] },
    { id: 'guests', label: 'Guests', icon: '👤', actions: ['read'] },
    { id: 'billing', label: 'Billing & Payments', icon: '💳', actions: ['read', 'create'] },
    { id: 'reports', label: 'Reports', icon: '📊', actions: ['read', 'export'] },
  ],
  concierge: [
    { id: 'bookings', label: 'Bookings', icon: '📅', actions: ['read', 'create', 'update'] },
    { id: 'guests', label: 'Guests', icon: '👤', actions: ['read', 'create', 'update'] },
    { id: 'billing', label: 'Billing & Payments', icon: '💳', actions: ['read', 'create'] },
    { id: 'reports', label: 'Reports', icon: '📊', actions: ['read'] },
  ],
  'spa-wellness': [
    { id: 'bookings', label: 'Bookings', icon: '📅', actions: ['read', 'create', 'update', 'delete'] },
    { id: 'guests', label: 'Guests', icon: '👤', actions: ['read', 'create', 'update'] },
    { id: 'billing', label: 'Billing & Payments', icon: '💳', actions: ['read', 'create', 'update'] },
    { id: 'inventory', label: 'Inventory', icon: '📦', actions: ['read', 'update'] },
    { id: 'reports', label: 'Reports', icon: '📊', actions: ['read', 'export'] },
  ],
  'banquet-events': [
    { id: 'bookings', label: 'Bookings', icon: '📅', actions: ['read', 'create', 'update', 'delete'] },
    { id: 'guests', label: 'Guests', icon: '👤', actions: ['read', 'create', 'update'] },
    { id: 'billing', label: 'Billing & Payments', icon: '💳', actions: ['read', 'create', 'update'] },
    { id: 'inventory', label: 'Inventory', icon: '📦', actions: ['read', 'update'] },
    { id: 'reports', label: 'Reports', icon: '📊', actions: ['read', 'export'] },
  ],
  revenue: [
    { id: 'bookings', label: 'Bookings', icon: '📅', actions: ['read'] },
    { id: 'rooms', label: 'Rooms', icon: '🛏️', actions: ['read', 'update'] },
    { id: 'billing', label: 'Billing & Payments', icon: '💳', actions: ['read'] },
    { id: 'reports', label: 'Reports', icon: '📊', actions: ['read', 'export'] },
  ],
};

// Module access level: read = view only, edit = create/update/delete
export type ModuleAccessLevel = { read: boolean; edit: boolean };

// Department-specific module access lists — mirrors actual app navigation
export const DEPARTMENT_MODULE_ACCESS: Record<string, Array<{ id: string; label: string; icon: string; description: string }>> = {
  fnb: [
    { id: 'fb_dashboard', label: 'Dashboard', icon: '📊', description: 'F&B overview dashboard' },
    { id: 'fb_stores', label: 'Stores', icon: '🏪', description: 'Consolidated F&B store management' },
    { id: 'fb_meals', label: 'In-House Meals', icon: '🍽️', description: 'In-house meal orders' },
    { id: 'fb_kds', label: 'Kitchen/KDS', icon: '👨‍🍳', description: 'Kitchen Display System' },
    { id: 'fb_menu', label: 'Menu Management', icon: '📋', description: 'Menu items and categories' },
    { id: 'fb_banquets', label: 'Banquets', icon: '🎉', description: 'Banquet events management' },
    { id: 'fb_recipes', label: 'Recipes', icon: '📖', description: 'Recipe management' },
    { id: 'fb_beo', label: 'BEO Builder', icon: '📝', description: 'Banquet Event Order builder' },
    { id: 'fb_waste', label: 'Waste Track', icon: '🗑️', description: 'Food waste tracking' },
    { id: 'fb_suppliers', label: 'Suppliers', icon: '🏭', description: 'F&B supplier management' },
    { id: 'fb_purchase_orders', label: 'Purchase Orders', icon: '🛒', description: 'F&B purchase orders' },
    { id: 'fb_staff', label: 'Staff', icon: '👥', description: 'F&B staff management' },
    { id: 'fb_analytics', label: 'Analytics', icon: '📉', description: 'F&B performance analytics' },
    { id: 'fb_reports', label: 'Reports', icon: '📈', description: 'F&B reports' },
    { id: 'fb_standard_reports', label: 'Standard Reports', icon: '📄', description: 'Standard F&B reports' },
  ],
  frontoffice: [
    { id: 'fo_dashboard', label: 'Dashboard', icon: '📊', description: 'Front Office dashboard' },
    { id: 'fo_reservations', label: 'Reservations', icon: '📅', description: 'Room reservations management' },
    { id: 'fo_folio', label: 'Folio', icon: '💰', description: 'Guest folio and billing' },
    { id: 'fo_crm', label: 'CRM Board', icon: '👤', description: 'Guest CRM management' },
    { id: 'fo_reports', label: 'Reports', icon: '📈', description: 'Front Office reports' },
    { id: 'fo_inventory', label: 'Inventory', icon: '📦', description: 'Front Office inventory' },
    { id: 'fo_standard_reports', label: 'Standard Reports', icon: '📄', description: 'Standard Front Office reports' },
  ],
  housekeeping: [
    { id: 'hk_dashboard', label: 'Dashboard', icon: '📊', description: 'Housekeeping dashboard' },
    { id: 'hk_rooms', label: 'Rooms', icon: '🛏️', description: 'Room status management' },
    { id: 'hk_tasks', label: 'Tasks', icon: '🧹', description: 'Housekeeping tasks' },
    { id: 'hk_laundry', label: 'Laundry', icon: '👔', description: 'Laundry management' },
    { id: 'hk_inventory', label: 'Inventory', icon: '📦', description: 'Housekeeping inventory' },
    { id: 'hk_amenities', label: 'Amenities', icon: '🧴', description: 'Amenities management' },
    { id: 'hk_lostfound', label: 'Lost & Found', icon: '🔍', description: 'Lost and found items' },
    { id: 'hk_staff', label: 'Staff', icon: '👥', description: 'Housekeeping staff' },
    { id: 'hk_reports', label: 'Reports', icon: '📈', description: 'Housekeeping reports' },
    { id: 'hk_standard_reports', label: 'Standard Reports', icon: '📄', description: 'Standard Housekeeping reports' },
  ],
  maintenance: [
    { id: 'eng_dashboard', label: 'Dashboard', icon: '📊', description: 'Engineering dashboard' },
    { id: 'eng_work_requests', label: 'Work Requests', icon: '📋', description: 'Work requests intake' },
    { id: 'eng_workorders', label: 'Work Orders', icon: '🔧', description: 'Work order management' },
    { id: 'eng_corrective_maintenance', label: 'Corrective Maint.', icon: '🛠️', description: 'Corrective maintenance' },
    { id: 'eng_pm', label: 'Preventive Maint.', icon: '📅', description: 'Preventive maintenance schedules' },
    { id: 'eng_equipment_registry', label: 'Equipment Registry', icon: '🏷️', description: 'Equipment and fixed assets' },
    { id: 'eng_building_maintenance', label: 'Building Maint.', icon: '🏢', description: 'Building maintenance tasks' },
    { id: 'eng_energy_management', label: 'Energy Management', icon: '⚡', description: 'Energy metrics and projects' },
    { id: 'eng_spare_parts', label: 'Spare Parts & Tools', icon: '�', description: 'Spare parts and tools' },
    { id: 'eng_vendor_contractor', label: 'Supply & Procurement', icon: '🛒', description: 'Supply and procurement' },
    { id: 'eng_inspections', label: 'Inspections', icon: '🔍', description: 'Equipment inspections' },
    { id: 'eng_calibration', label: 'Calibration', icon: '🎛️', description: 'Calibration management' },
    { id: 'eng_projects', label: 'Projects & Renovations', icon: '🏗️', description: 'Capital projects and renovations' },
    { id: 'eng_communication', label: 'Communication', icon: '�', description: 'Engineering communication center' },
    { id: 'eng_configuration', label: 'Configuration', icon: '⚙️', description: 'Engineering configuration' },
    { id: 'eng_rooms', label: 'Guest Rooms', icon: '🛏️', description: 'Room maintenance issues' },
    { id: 'eng_utilities', label: 'Utilities & Plant', icon: '💡', description: 'Utilities and plant management' },
    { id: 'eng_staff', label: 'Technicians', icon: '�', description: 'Technician staff management' },
    { id: 'eng_compliance', label: 'Safety & Compliance', icon: '✅', description: 'Safety and compliance' },
    { id: 'eng_reports', label: 'Reports', icon: '�', description: 'Engineering reports' },
  ],
  inventory: [
    { id: 'inv_dashboard', label: 'Dashboard', icon: '📊', description: 'Inventory dashboard' },
    { id: 'inv_items', label: 'Item & Material Master', icon: '📦', description: 'Items, materials, and SKUs' },
    { id: 'inv_inventory', label: 'Inventory Control', icon: '📋', description: 'Stock balances, ledger, valuation' },
    { id: 'inv_stores', label: 'Stores & Warehouses', icon: '🏪', description: 'Stores, locations, and zones' },
    { id: 'inv_stock_operations', label: 'Stock Operations', icon: '�', description: 'Issues, transfers, receiving, borrows' },
    { id: 'inv_storekeeping', label: 'Storekeeping', icon: '�', description: 'Put-away, picking, returns, quarantine, serials, expiry' },
    { id: 'inv_stock_control', label: 'Stock Control', icon: '⚙️', description: 'Adjustments, counts, waste, consumption' },
    { id: 'inv_reservations_allocations', label: 'Reservations & Allocations', icon: '�', description: 'Stock reservations and allocations' },
    { id: 'inv_replenishment', label: 'Replenishment & Procurement', icon: '📈', description: 'Replenishment, par levels, supply procurement' },
    { id: 'inv_fixed_assets', label: 'Assets & Resources', icon: '🏗️', description: 'Fixed assets, physical resources, verification' },
    { id: 'inv_reports', label: 'Valuation & Reports', icon: '📄', description: 'Inventory valuation and reports' },
    { id: 'inv_audit', label: 'Audit & Compliance', icon: '🔍', description: 'Periods, audit logs, approvals, journals' },
    { id: 'inv_advanced_operations', label: 'Advanced Operations', icon: '🔧', description: 'Critical spares, compatibility, guest custody, store ops' },
    { id: 'inv_configuration', label: 'Configuration', icon: '⚙️', description: 'Inventory system configuration' },
  ],
  finance: [
    { id: 'fin_dashboard', label: 'Dashboard', icon: '📊', description: 'Finance dashboard' },
    { id: 'fin_gl', label: 'General Ledger', icon: '📚', description: 'General ledger management' },
    { id: 'fin_sales', label: 'Sales', icon: '💰', description: 'Sales records' },
    { id: 'fin_ap', label: 'Accounts Payable', icon: '📤', description: 'Accounts payable' },
    { id: 'fin_ar', label: 'Accounts Receivable', icon: '📥', description: 'Accounts receivable' },
    { id: 'fin_bank_recon', label: 'Bank Reconciliation', icon: '🏦', description: 'Bank reconciliation' },
    { id: 'fin_reports', label: 'Reports', icon: '📈', description: 'Financial reports' },
    { id: 'fin_trial_balance', label: 'Trial Balance', icon: '⚖️', description: 'Trial balance' },
    { id: 'fin_statements', label: 'Financial Statements', icon: '📄', description: 'Financial statements' },
    { id: 'fin_budget', label: 'Budget', icon: '🎯', description: 'Budget management' },
    { id: 'fin_tax', label: 'Tax Compliance', icon: '🧾', description: 'Tax compliance' },
    { id: 'fin_erca_vat', label: 'ERCA VAT', icon: '🏛️', description: 'ERCA VAT management' },
    { id: 'fin_standard_reports', label: 'Standard Reports', icon: '📄', description: 'Standard Finance reports' },
    { id: 'fin_period_close', label: 'Period Close', icon: '🔒', description: 'Period closing' },
    { id: 'fin_assets', label: 'Fixed Assets', icon: '🏢', description: 'Fixed asset management' },
  ],
  hr: [
    { id: 'hr_dashboard', label: 'Dashboard', icon: '📊', description: 'HR dashboard' },
    { id: 'hr_employees', label: 'Employees', icon: '👥', description: 'Employee management' },
    { id: 'hr_attendance', label: 'Attendance', icon: '⏰', description: 'Attendance tracking' },
    { id: 'hr_payroll', label: 'Payroll', icon: '💰', description: 'Payroll management' },
    { id: 'hr_leave', label: 'Leave', icon: '🏖️', description: 'Leave management' },
    { id: 'hr_performance', label: 'Performance', icon: '🎯', description: 'Performance reviews' },
    { id: 'hr_training', label: 'Training', icon: '🎓', description: 'Training management' },
    { id: 'hr_recruitment', label: 'Recruitment', icon: '📝', description: 'Recruitment management' },
    { id: 'hr_reports', label: 'Reports', icon: '📈', description: 'HR reports' },
    { id: 'hr_standard_reports', label: 'Standard Reports', icon: '📄', description: 'Standard HR reports' },
  ],
  procurement: [
    { id: 'proc_dashboard', label: 'Dashboard', icon: '📊', description: 'Procurement dashboard' },
    { id: 'proc_requisitions', label: 'Requisitions', icon: '📋', description: 'Procurement requisitions' },
    { id: 'proc_orders', label: 'Purchase Orders', icon: '🛒', description: 'Purchase order management' },
    { id: 'proc_suppliers', label: 'Suppliers', icon: '🏭', description: 'Supplier management' },
    { id: 'proc_rfq', label: 'RFQ', icon: '📝', description: 'Request for quotation' },
    { id: 'proc_receiving', label: 'Receiving', icon: '📥', description: 'Goods receiving' },
    { id: 'proc_contracts', label: 'Contracts', icon: '📜', description: 'Contract management' },
    { id: 'proc_budget', label: 'Budget', icon: '🎯', description: 'Budget management' },
    { id: 'proc_invoices', label: 'Invoices', icon: '🧾', description: 'Invoice management' },
    { id: 'proc_approvals', label: 'Approvals', icon: '✅', description: 'Approval workflow' },
    { id: 'proc_reports', label: 'Reports', icon: '📈', description: 'Procurement reports' },
    { id: 'proc_standard_reports', label: 'Standard Reports', icon: '📄', description: 'Standard Procurement reports' },
  ],
  security: [
    { id: 'sec_dashboard', label: 'Dashboard', icon: '📊', description: 'Security executive dashboard' },
    { id: 'sec_soc', label: 'Security Operations Center', icon: '🛡️', description: 'Live SOC board: incidents, patrols, CCTV' },
    { id: 'sec_incidents', label: 'Incident Management', icon: '⚠️', description: 'Incident lifecycle management' },
    { id: 'sec_investigations', label: 'Investigations', icon: '🔍', description: 'Case investigations, witnesses, evidence' },
    { id: 'sec_visitors', label: 'Visitor Management', icon: '👥', description: 'Visitor registration and blacklist' },
    { id: 'sec_access', label: 'Access Control', icon: '🔒', description: 'Access grants and schedules' },
    { id: 'sec_keys', label: 'Key & Keycard Management', icon: '🔑', description: 'Physical keys and keycard inventory' },
    { id: 'sec_cctv', label: 'CCTV Management', icon: '📹', description: 'Camera registry and events' },
    { id: 'sec_patrols', label: 'Patrol Management', icon: '👣', description: 'Patrol routes and checkpoint scans' },
    { id: 'sec_lostfound', label: 'Lost & Found Oversight', icon: '🔍', description: 'Lost & found cases and custody' },
    { id: 'sec_emergency', label: 'Emergency Management', icon: '🚨', description: 'Emergency notifications and responses' },
    { id: 'sec_firesafety', label: 'Fire & Life Safety', icon: '🔥', description: 'Fire equipment and activities' },
    { id: 'sec_risk', label: 'Risk Management', icon: '⚠️', description: 'Risk register and mitigation actions' },
    { id: 'sec_businesscontinuity', label: 'Business Continuity', icon: '🛟', description: 'BCP plans and exercises' },
    { id: 'sec_crisis', label: 'Crisis Management', icon: '⚠️', description: 'Crisis events and updates' },
    { id: 'sec_healthsafety', label: 'Health & Safety', icon: '❤️', description: 'Safety inspections and hazards' },
    { id: 'sec_compliance', label: 'Compliance Management', icon: '✅', description: 'Compliance items and audits' },
    { id: 'sec_assetprotection', label: 'Asset Protection', icon: '🛡️', description: 'High-value asset register and checks' },
    { id: 'sec_fraudprevention', label: 'Fraud Prevention', icon: '🕵️', description: 'Fraud cases and alerts' },
    { id: 'sec_evidence', label: 'Evidence Management', icon: '🗄️', description: 'Evidence register and chain of custody' },
    { id: 'sec_communication', label: 'Communication Center', icon: '💬', description: 'Security messages and acknowledgements' },
    { id: 'sec_staff', label: 'Staff Management', icon: '👥', description: 'Security roster, shifts, training' },
    { id: 'sec_requisitions', label: 'Requisitions', icon: '📋', description: 'Department supply requisitions' },
    { id: 'sec_reports', label: 'Reports', icon: '📈', description: 'Security reports registry' },
    { id: 'sec_configuration', label: 'Configuration', icon: '⚙️', description: 'Zones, patrol routes, incident config' },
  ],
  executive: [
    { id: 'exec_executive_dashboard', label: 'Executive Dashboard', icon: '📊', description: 'Executive BI overview' },
    { id: 'exec_enterprise_kpi_center', label: 'Enterprise KPI Center', icon: '🎯', description: 'Cross-property KPIs' },
    { id: 'exec_operational_intelligence', label: 'Operational Intelligence', icon: '🔄', description: 'Operations BI' },
    { id: 'exec_financial_intelligence', label: 'Financial Intelligence', icon: '💰', description: 'Financial BI' },
    { id: 'exec_revenue_intelligence', label: 'Revenue Intelligence', icon: '📈', description: 'Revenue BI' },
    { id: 'exec_guest_intelligence', label: 'Guest Intelligence', icon: '👤', description: 'Guest BI' },
    { id: 'exec_sales_marketing_intelligence', label: 'Sales & Marketing', icon: '📣', description: 'Sales BI' },
    { id: 'exec_benchmarking', label: 'Benchmarking', icon: '⚖️', description: 'Benchmarking analysis' },
    { id: 'exec_forecasting', label: 'Forecasting', icon: '🔮', description: 'Executive forecasting' },
    { id: 'exec_approvals', label: 'Approvals & Decisions', icon: '✅', description: 'Executive approvals' },
    { id: 'exec_reports_center', label: 'Reports Center', icon: '📄', description: 'Executive reports' },
    { id: 'exec_configuration', label: 'Configuration', icon: '⚙️', description: 'Executive BI settings' },
  ],
  admin: [
    { id: 'executive_dashboard', label: 'Dashboard', icon: '📊', description: 'System admin overview' },
    { id: 'tenant_property', label: 'Properties & Org', icon: '🏢', description: 'Organizations and properties' },
    { id: 'user_security', label: 'Users & Access', icon: '🛡️', description: 'Users, roles, and security' },
    { id: 'portal_management', label: 'Portals & Features', icon: '🧩', description: 'Portal toggles and features' },
    { id: 'master_data', label: 'Master Data', icon: '🗄️', description: 'Room types and master data' },
    { id: 'workflow_center', label: 'Rules & Workflows', icon: '🔀', description: 'Approval rules and workflows' },
    { id: 'templates', label: 'Templates', icon: '✉️', description: 'Notification & document templates' },
    { id: 'email_management', label: 'Email Management', icon: '📧', description: 'SMTP and email settings' },
    { id: 'pos_management', label: 'Devices & Terminals', icon: '💻', description: 'Devices and POS terminals' },
    { id: 'rate_tax', label: 'Payment Gateways', icon: '💳', description: 'Gateways and tax rules' },
    { id: 'system_settings', label: 'System Settings', icon: '⚙️', description: 'Global system settings' },
    { id: 'integration_hub', label: 'API Gateway', icon: '🔑', description: 'API keys and webhooks' },
    { id: 'monitoring_health', label: 'System & Operations', icon: '📈', description: 'Backups, scheduler, health' },
    { id: 'reports', label: 'Reports', icon: '📄', description: 'Admin reports' },
  ],
  operations: [
    { id: 'ops_executive_dashboard', label: 'Executive Dashboard', icon: '📊', description: 'Operations overview' },
    { id: 'ops_command_center', label: 'Command Center', icon: '🎛️', description: 'Live operations command center' },
    { id: 'ops_daily_briefing', label: 'Daily Briefing', icon: '📋', description: 'Daily shift briefing' },
    { id: 'ops_morning_meeting', label: 'Morning Meeting', icon: '☕', description: 'Morning meeting notes' },
    { id: 'ops_duty_manager', label: 'Duty Manager', icon: '👔', description: 'Duty manager workspace' },
    { id: 'ops_calendar', label: 'Operational Calendar', icon: '📅', description: 'Operations calendar' },
    { id: 'ops_approvals', label: 'Manager Approvals', icon: '✅', description: 'Operational approvals' },
    { id: 'ops_cross_department_tasks', label: 'Cross-Dept Tasks', icon: '🔄', description: 'Cross-department coordination' },
    { id: 'ops_vip_management', label: 'VIP Management', icon: '⭐', description: 'VIP guest oversight' },
    { id: 'ops_guest_recovery', label: 'Guest Recovery', icon: '💛', description: 'Service recovery' },
    { id: 'ops_escalations', label: 'Escalation Center', icon: '🚨', description: 'Escalations handling' },
    { id: 'ops_flash_reports', label: 'Daily Flash Reports', icon: '📈', description: 'Flash reporting' },
    { id: 'ops_reports', label: 'Reports', icon: '📄', description: 'Operations reports' },
    { id: 'ops_configuration', label: 'Configuration', icon: '⚙️', description: 'Operations settings' },
  ],
  sales: [
    { id: 'sales_dashboard', label: 'Dashboard', icon: '📊', description: 'Sales overview dashboard' },
    { id: 'sales_crm', label: 'CRM', icon: '👥', description: 'Customer relationship management' },
    { id: 'sales_corporate_accounts', label: 'Corporate Accounts', icon: '🏢', description: 'Corporate accounts' },
    { id: 'sales_travel_agents', label: 'Travel Agents', icon: '✈️', description: 'Travel agent partners' },
    { id: 'sales_leads', label: 'Leads', icon: '🎯', description: 'Sales leads pipeline' },
    { id: 'sales_opportunities', label: 'Opportunities', icon: '💼', description: 'Sales opportunities' },
    { id: 'sales_proposals', label: 'Proposals', icon: '📝', description: 'Quotes and proposals' },
    { id: 'sales_contracts', label: 'Contracts', icon: '📜', description: 'Sales contracts' },
    { id: 'sales_campaigns', label: 'Campaigns', icon: '📣', description: 'Marketing campaigns' },
    { id: 'sales_loyalty', label: 'Loyalty', icon: '🏅', description: 'Loyalty programs' },
    { id: 'sales_reputation', label: 'Reputation & Public', icon: '⭐', description: 'Reputation and public profile' },
    { id: 'sales_reports', label: 'Reports', icon: '📄', description: 'Sales reports' },
    { id: 'sales_configuration', label: 'Configuration', icon: '⚙️', description: 'Sales configuration' },
  ],
  transportation: [
    { id: 'trans_dashboard', label: 'Dashboard', icon: '📊', description: 'Transportation dashboard' },
    { id: 'trans_my_trips', label: 'My Trips', icon: '🚗', description: 'Driver assigned trips' },
    { id: 'trans_requests', label: 'Requests', icon: '📋', description: 'Transport requests' },
    { id: 'trans_dispatch', label: 'Dispatch Center', icon: '🚐', description: 'Trip dispatching' },
    { id: 'trans_trips', label: 'Trip Management', icon: '🛣️', description: 'Active and scheduled trips' },
    { id: 'trans_airport', label: 'Airport Transfers', icon: '✈️', description: 'Airport shuttle & pickups' },
    { id: 'trans_shuttle', label: 'Shuttle Management', icon: '🚌', description: 'Scheduled shuttles' },
    { id: 'trans_fleet', label: 'Fleet Management', icon: '🚘', description: 'Fleet overview' },
    { id: 'trans_vehicles', label: 'Vehicle Registry', icon: '🚙', description: 'Vehicles directory' },
    { id: 'trans_drivers', label: 'Driver Management', icon: '🪪', description: 'Drivers and shifts' },
    { id: 'trans_fuel', label: 'Fuel Management', icon: '⛽', description: 'Fuel logs and costs' },
    { id: 'trans_billing', label: 'Billing & Charges', icon: '💳', description: 'Transport charges' },
    { id: 'trans_reports', label: 'Reports', icon: '📈', description: 'Transportation reports' },
    { id: 'trans_configuration', label: 'Configuration', icon: '⚙️', description: 'Transport configuration' },
  ],
  concierge: [
    { id: 'concierge_dashboard', label: 'Executive Dashboard', icon: '📊', description: 'Concierge overview' },
    { id: 'concierge_service_center', label: 'Guest Service Center', icon: '🛎️', description: 'Service hub' },
    { id: 'concierge_guest_profiles', label: 'Guest Profiles', icon: '👤', description: 'Guest preferences & VIP' },
    { id: 'concierge_guest_requests', label: 'Guest Requests', icon: '📋', description: 'Concierge requests' },
    { id: 'concierge_desk', label: 'Concierge Desk', icon: '🗝️', description: 'Front desk concierge' },
    { id: 'concierge_vip_services', label: 'VIP & Butler Services', icon: '👑', description: 'VIP & butler tasks' },
    { id: 'concierge_experience_booking', label: 'Experience Booking', icon: '🎟️', description: 'Experiences & activities' },
    { id: 'concierge_restaurant_reservations', label: 'Restaurant Bookings', icon: '🍽️', description: 'Dining reservations' },
    { id: 'concierge_tour_management', label: 'Tour Management', icon: '🗺️', description: 'Tours & excursions' },
    { id: 'concierge_luggage_services', label: 'Luggage & Parcels', icon: '🧳', description: 'Luggage & parcel tracking' },
    { id: 'concierge_billing_charges', label: 'Billing & Charges', icon: '💳', description: 'Concierge billing' },
    { id: 'concierge_reports', label: 'Reports', icon: '📈', description: 'Concierge reports' },
    { id: 'concierge_configuration', label: 'Configuration', icon: '⚙️', description: 'Concierge settings' },
  ],
  'spa-wellness': [
    { id: 'spa_dashboard', label: 'Executive Dashboard', icon: '📊', description: 'Spa & wellness overview' },
    { id: 'spa_appointments', label: 'Appointments', icon: '📅', description: 'Spa appointment schedule' },
    { id: 'spa_guest_wellness_profiles', label: 'Guest Wellness', icon: '🌿', description: 'Guest wellness profiles' },
    { id: 'spa_memberships', label: 'Memberships', icon: '🏅', description: 'Wellness memberships' },
    { id: 'spa_treatment_catalog', label: 'Treatment Catalog', icon: '💆', description: 'Treatments & services' },
    { id: 'spa_therapists', label: 'Therapists', icon: '🧑‍⚕️', description: 'Therapist management' },
    { id: 'spa_treatment_rooms', label: 'Rooms & Facilities', icon: '🛁', description: 'Treatment rooms' },
    { id: 'spa_retail_shop', label: 'Retail & Inventory', icon: '🛍️', description: 'Spa retail and stock' },
    { id: 'spa_billing_payments', label: 'Billing & Payments', icon: '💳', description: 'Spa billing' },
    { id: 'spa_reports', label: 'Reports', icon: '📈', description: 'Spa reports' },
    { id: 'spa_configuration', label: 'Configuration', icon: '⚙️', description: 'Spa settings' },
  ],
  'banquet-events': [
    { id: 'be_dashboard', label: 'Executive Dashboard', icon: '📊', description: 'Banquet & events overview' },
    { id: 'be_calendar', label: 'Event Calendar', icon: '📅', description: 'Venues and event calendar' },
    { id: 'be_event_setup', label: 'Event Booking', icon: '🎉', description: 'Event bookings setup' },
    { id: 'be_room_blocks', label: 'Room Blocks', icon: '🏨', description: 'Group room blocks' },
    { id: 'be_planning', label: 'Event Planning', icon: '📋', description: 'Event planning & checklists' },
    { id: 'be_catering', label: 'Catering Planning', icon: '🍽️', description: 'Banquet menus & catering' },
    { id: 'be_logistics', label: 'Event Logistics', icon: '🚚', description: 'Equipment & logistics' },
    { id: 'be_beo', label: 'BEO', icon: '📝', description: 'Banquet Event Orders' },
    { id: 'be_execution', label: 'Event Execution', icon: '▶️', description: 'Live event execution' },
    { id: 'be_billing', label: 'Billing & Deposits', icon: '💳', description: 'Event deposits & billing' },
    { id: 'be_reports', label: 'Reports', icon: '📈', description: 'Banquet reports' },
    { id: 'be_configuration', label: 'Configuration', icon: '⚙️', description: 'Banquet settings' },
  ],
  revenue: [
    { id: 'rms_dashboard', label: 'Dashboard', icon: '📊', description: 'Revenue management dashboard' },
    { id: 'rms_recommendations', label: 'Recommendations', icon: '💡', description: 'Pricing recommendations' },
    { id: 'rms_dynamic_pricing', label: 'Dynamic Pricing', icon: '⚡', description: 'Dynamic pricing engine' },
    { id: 'rms_rate_management', label: 'Rate Management', icon: '💲', description: 'Rate plans & overrides' },
    { id: 'rms_channels', label: 'Channel Manager', icon: '🌐', description: 'OTA channels & mapping' },
    { id: 'rms_inventory_controls', label: 'Inventory Controls', icon: '🔒', description: 'Restrictions & overbooking' },
    { id: 'rms_forecasts', label: 'Demand Forecasts', icon: '📈', description: 'Occupancy & demand forecasts' },
    { id: 'rms_competitors', label: 'Competitors', icon: '🏨', description: 'Competitor rate shopping' },
    { id: 'rms_yield_management', label: 'Yield Management', icon: '🎯', description: 'Yield policies & rules' },
    { id: 'rms_group_evaluation', label: 'Group Evaluation', icon: '👥', description: 'Group displacement analysis' },
    { id: 'rms_reports', label: 'Reports', icon: '📄', description: 'Revenue reports' },
    { id: 'rms_configuration', label: 'Configuration', icon: '⚙️', description: 'RMS settings' },
  ],
};

DEPARTMENT_MODULE_ACCESS.engineering = DEPARTMENT_MODULE_ACCESS.maintenance;

export const GENERIC_MODULE_ACCESS = [
  { id: 'dashboard', label: 'Dashboard', icon: '📊', description: 'Main dashboard' },
  { id: 'reports', label: 'Reports', icon: '📈', description: 'General reports' },
  { id: 'settings', label: 'Settings', icon: '⚙️', description: 'System settings' },
  { id: 'users', label: 'Users', icon: '👥', description: 'User management' },
  { id: 'notifications', label: 'Notifications', icon: '🔔', description: 'Alerts and notifications' },
];

// Legacy module access list for backward compatibility
export const MODULE_ACCESS_LIST = [
  { id: 'frontoffice', label: 'Front Office', icon: '🏨' },
  { id: 'housekeeping', label: 'Housekeeping', icon: '🧹' },
  { id: 'fnb', label: 'Food & Beverage', icon: '🍽️' },
  { id: 'engineering', label: 'Engineering', icon: '🔧' },
  { id: 'inventory', label: 'Inventory', icon: '📦' },
  { id: 'finance', label: 'Finance', icon: '💰' },
  { id: 'hr', label: 'Human Resources', icon: '👥' },
  { id: 'executive', label: 'Executive', icon: '👔' },
  { id: 'admin', label: 'Admin', icon: '⚙️' },
  { id: 'procurement', label: 'Procurement', icon: '🛒' },
  { id: 'sales', label: 'Sales & Marketing', icon: '📈' },
  { id: 'operations', label: 'Operations', icon: '🔄' },
  { id: 'pos', label: 'POS', icon: '🛒' },
  { id: 'reports', label: 'Reports', icon: '📊' },
  { id: 'analytics', label: 'Analytics', icon: '📉' },
  { id: 'bookings', label: 'Bookings', icon: '📅' },
  { id: 'guests', label: 'Guests', icon: '👤' },
  { id: 'settings', label: 'Settings', icon: '⚙️' },
];

// Department metadata for UI grouping (covers all 18 ERP departments)
export const DEPARTMENTS = [
  { id: 'executive', label: 'Executive', icon: '👑', color: 'gold' },
  { id: 'fnb', label: 'Food & Beverage', icon: '🍽️', color: 'amber' },
  { id: 'frontoffice', label: 'Front Office', icon: '🏨', color: 'indigo' },
  { id: 'housekeeping', label: 'Housekeeping', icon: '🧹', color: 'sky' },
  { id: 'engineering', label: 'Engineering', icon: '🔧', color: 'orange' },
  { id: 'finance', label: 'Finance', icon: '💰', color: 'emerald' },
  { id: 'hr', label: 'Human Resources', icon: '👥', color: 'violet' },
  { id: 'inventory', label: 'Inventory', icon: '📦', color: 'blue' },
  { id: 'procurement', label: 'Procurement', icon: '🛒', color: 'teal' },
  { id: 'sales', label: 'Sales & Marketing', icon: '📈', color: 'rose' },
  { id: 'operations', label: 'Operations', icon: '🔄', color: 'slate' },
  { id: 'security', label: 'Security', icon: '🛡️', color: 'red' },
  { id: 'admin', label: 'System Admin', icon: '⚙️', color: 'zinc' },
  { id: 'transportation', label: 'Transportation', icon: '🚐', color: 'cyan' },
  { id: 'concierge', label: 'Concierge', icon: '🛎️', color: 'purple' },
  { id: 'spa-wellness', label: 'Spa & Wellness', icon: '💆', color: 'pink' },
  { id: 'banquet-events', label: 'Banquet & Events', icon: '🎉', color: 'fuchsia' },
  { id: 'revenue', label: 'Revenue Management', icon: '📊', color: 'lime' },
];

// POS-specific permission categories
export const POS_PERMISSION_CATEGORIES = [
  { id: 'pos_sales', label: 'POS Sales', icon: '🛒', actions: ['read', 'create', 'update', 'delete', 'refund', 'void'] },
  { id: 'pos_inventory', label: 'POS Inventory', icon: '📦', actions: ['read', 'create', 'update', 'delete', 'adjust', 'transfer'] },
  { id: 'pos_reports', label: 'POS Reports', icon: '📊', actions: ['read', 'export', 'view_shifts', 'view_sales'] },
  { id: 'pos_settings', label: 'POS Settings', icon: '⚙️', actions: ['read', 'update', 'manage_outlets', 'manage_menus'] },
  { id: 'pos_kitchen', label: 'Kitchen Display', icon: '👨‍🍳', actions: ['read', 'update', 'complete_orders'] },
  { id: 'pos_cash_management', label: 'Cash Management', icon: '💵', actions: ['read', 'create', 'update', 'cash_in', 'cash_out', 'declare_float'] },
];

interface PermissionCheckboxProps {
  category: string;
  action: string;
  checked: boolean;
  onChange: (category: string, action: string, checked: boolean) => void;
}

export const ACTION_LABELS: Record<string, string> = {
  read: 'View',
  create: 'Create',
  update: 'Edit',
  delete: 'Delete',
  check_in: 'Check In',
  check_out: 'Check Out',
  export: 'Export',
  refund: 'Refund',
  void: 'Void',
  adjust: 'Adjust',
  transfer: 'Transfer',
  view_shifts: 'View Shifts',
  view_sales: 'View Sales',
  manage_outlets: 'Manage Outlets',
  manage_menus: 'Manage Menus',
  complete_orders: 'Complete Orders',
  cash_in: 'Cash In',
  cash_out: 'Cash Out',
  declare_float: 'Declare Float',
};

export function formatActionLabel(action: string): string {
  return ACTION_LABELS[action] || action.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

export function formatPermissionCode(code: string): { category: string; action: string; label: string } {
  const parts = code.split(':');
  if (parts.length >= 2) {
    const category = parts[0];
    const action = parts.slice(1).join(':');
    return { category, action, label: `${formatActionLabel(action)}` };
  }
  return { category: code, action: '', label: code };
}

export function PermissionCheckbox({ category, action, checked, onChange }: PermissionCheckboxProps) {
  const actionLabels = ACTION_LABELS;

  return (
    <label className="flex items-center gap-2 cursor-pointer group">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(category, action, e.target.checked)}
        className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
      />
      <span className="text-xs text-slate-600 group-hover:text-slate-900 transition">
        {actionLabels[action] || action}
      </span>
    </label>
  );
}

interface PermissionChecklistProps {
  permissions: Record<string, string[]>;
  onChange: (category: string, action: string, checked: boolean) => void;
  categories?: typeof PERMISSION_CATEGORIES;
  maxHeight?: string;
  registry?: ModuleRegistry | null;
}

export function PermissionChecklist({
  permissions,
  onChange,
  categories,
  maxHeight = 'max-h-64',
  registry = null,
}: PermissionChecklistProps) {
  const effectiveCategories = categories || getDynamicPermissionCategories(registry);
  return (
    <div className={`${maxHeight} overflow-y-auto pr-2 space-y-3`}>
      {effectiveCategories.map((category) => (
        <div key={category.id} className="bg-slate-50 rounded-xl p-3 border border-slate-200">
          <div className="flex items-center gap-2 mb-2">
            <span className="text-sm">{category.icon}</span>
            <span className="text-xs font-bold text-slate-700">{category.label}</span>
          </div>
          <div className="flex flex-wrap gap-3">
            {category.actions.map((action) => (
              <PermissionCheckbox
                key={action}
                category={category.id}
                action={action}
                checked={permissions[category.id]?.includes(action) || false}
                onChange={onChange}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export default PermissionChecklist;

// ── Dynamic Module Registry Hook ─────────────────────────────────

let _cachedRegistry: ModuleRegistry | null = null;
let _fetchPromise: Promise<ModuleRegistry | null> | null = null;

export function useModuleRegistry(): {
  registry: ModuleRegistry | null;
  loading: boolean;
  refetch: () => void;
} {
  const [registry, setRegistry] = useState<ModuleRegistry | null>(_cachedRegistry);
  const [loading, setLoading] = useState(!_cachedRegistry);

  const fetchRegistry = useCallback(async () => {
    if (_fetchPromise) return _fetchPromise;
    _fetchPromise = (async () => {
      try {
        const res = await fetch('/api/admin/module-registry');
        if (!res.ok) return null;
        const data = await res.json();
        if (data && data.modules) {
          _cachedRegistry = data as ModuleRegistry;
          return data as ModuleRegistry;
        }
        return null;
      } catch {
        return null;
      } finally {
        _fetchPromise = null;
      }
    })();
    return _fetchPromise;
  }, []);

  useEffect(() => {
    if (_cachedRegistry) {
      setRegistry(_cachedRegistry);
      setLoading(false);
      return;
    }
    let mounted = true;
    setLoading(true);
    fetchRegistry().then((data) => {
      if (mounted && data) {
        setRegistry(data);
      }
      if (mounted) setLoading(false);
    });
    return () => { mounted = false; };
  }, [fetchRegistry]);

  const refetch = useCallback(() => {
    _cachedRegistry = null;
    _fetchPromise = null;
    setLoading(true);
    fetchRegistry().then((data) => {
      if (data) setRegistry(data);
      setLoading(false);
    });
  }, [fetchRegistry]);

  return { registry, loading, refetch };
}

// Build dynamic PERMISSION_CATEGORIES from registry (falls back to static)
export function getDynamicPermissionCategories(registry: ModuleRegistry | null): typeof PERMISSION_CATEGORIES {
  if (!registry?.permissionCategories?.length) return PERMISSION_CATEGORIES;
  return registry.permissionCategories.map((pc) => ({
    id: pc.id,
    label: pc.label,
    icon: pc.icon,
    actions: pc.actions,
  }));
}

// Build dynamic DEPARTMENT_MODULE_ACCESS from registry (falls back to static)
export function getDynamicDepartmentModuleAccess(
  registry: ModuleRegistry | null
): typeof DEPARTMENT_MODULE_ACCESS {
  if (!registry?.modules?.length) return DEPARTMENT_MODULE_ACCESS;
  const result: Record<string, Array<{ id: string; label: string; icon: string; description: string }>> = {};
  for (const mod of registry.modules) {
    if (!mod.is_active) continue;
    if (!result[mod.department]) result[mod.department] = [];
    result[mod.department].push({
      id: mod.id,
      label: mod.label,
      icon: mod.icon,
      description: mod.description,
    });
  }
  // Merge with static for any departments not in DB
  for (const [dept, mods] of Object.entries(DEPARTMENT_MODULE_ACCESS)) {
    if (!result[dept]) result[dept] = mods;
  }
  return result;
}

// Build dynamic DEPARTMENT_PERMISSION_CATEGORIES from registry (falls back to static)
export function getDynamicDepartmentPermissionCategories(
  registry: ModuleRegistry | null
): typeof DEPARTMENT_PERMISSION_CATEGORIES {
  if (!registry?.departmentPermissionCategories?.length || !registry?.permissionCategories?.length) {
    return DEPARTMENT_PERMISSION_CATEGORIES;
  }
  const catMap = new Map(registry.permissionCategories.map((pc) => [pc.id, pc]));
  const result: Record<string, typeof PERMISSION_CATEGORIES> = {};
  for (const mapping of registry.departmentPermissionCategories) {
    const cat = catMap.get(mapping.category_id);
    if (!cat) continue;
    if (!result[mapping.department]) result[mapping.department] = [];
    result[mapping.department].push({
      id: cat.id,
      label: cat.label,
      icon: cat.icon,
      actions: cat.actions,
    });
  }
  // Merge with static for any departments not in DB
  for (const [dept, cats] of Object.entries(DEPARTMENT_PERMISSION_CATEGORIES)) {
    if (!result[dept]) result[dept] = cats;
  }
  return result;
}

// Build dynamic DEPARTMENTS from registry (merges static fallback so all 18 departments always appear)
export function getDynamicDepartments(registry: ModuleRegistry | null): typeof DEPARTMENTS {
  if (!registry?.departments?.length) return DEPARTMENTS;
  const fromDb = registry.departments.map((d) => ({
    id: d.id,
    label: d.label,
    icon: d.icon,
    color: d.color,
  }));
  const seen = new Set(fromDb.map((d) => d.id));
  for (const d of DEPARTMENTS) {
    if (!seen.has(d.id)) fromDb.push(d);
  }
  return fromDb;
}

// Department-to-permission-module + code-prefix aliases so all DB-seeded permissions appear under their department
export const DEPARTMENT_PERMISSION_ALIASES: Record<string, { modules: string[]; prefixes: string[] }> = {
  fnb: { modules: ['fnb', 'pos', 'pos_sales', 'pos_kitchen', 'pos_inventory', 'pos_cash_management', 'pos_reports', 'pos_settings', 'inventory', 'billing', 'reports'], prefixes: ['fb:', 'pos:', 'pos_'] },
  frontoffice: { modules: ['frontoffice', 'reservation', 'reservations', 'folio', 'room', 'rooms', 'bookings', 'guests', 'billing', 'reports'], prefixes: ['reservation:', 'folio:', 'room:', 'guest:', 'fo:'] },
  housekeeping: { modules: ['housekeeping', 'rooms', 'room', 'hk', 'reports'], prefixes: ['hk:', 'room:'] },
  engineering: { modules: ['engineering', 'maintenance', 'rooms', 'eng', 'reports'], prefixes: ['eng:', 'maintenance:', 'room:'] },
  maintenance: { modules: ['maintenance', 'engineering', 'rooms', 'eng', 'reports'], prefixes: ['eng:', 'maintenance:', 'room:'] },
  finance: { modules: ['finance', 'folio', 'rates', 'billing', 'reports', 'settings', 'audit'], prefixes: ['fin:', 'finance:', 'folio:', 'rates:', 'billing:', 'accounting:'] },
  hr: { modules: ['hr', 'users', 'reports'], prefixes: ['hr:', 'users:'] },
  inventory: { modules: ['inventory', 'uinv', 'reports'], prefixes: ['inventory:', 'uinv:', 'inv:'] },
  procurement: { modules: ['procurement', 'inventory', 'reports'], prefixes: ['procurement:', 'proc:', 'inventory:'] },
  executive: { modules: ['executive', 'exec', 'reports', 'billing', 'settings', 'audit'], prefixes: ['exec:', 'reports:', 'audit:'] },
  admin: { modules: ['admin', 'users', 'roles', 'settings', 'audit', 'reports', 'property'], prefixes: ['users:', 'roles:', 'settings:', 'audit:', 'property:', 'admin:', 'guest:notifications'] },
  operations: { modules: ['operations', 'ops', 'bookings', 'rooms', 'guests', 'housekeeping', 'maintenance', 'reports'], prefixes: ['ops:', 'operations:'] },
  sales: { modules: ['sales', 'bookings', 'guests', 'billing', 'reports'], prefixes: ['sales:', 'crm:', 'banquet:'] },
  security: { modules: ['security', 'sec', 'rooms', 'guests', 'audit', 'reports'], prefixes: ['sec:', 'security:', 'audit:'] },
  transportation: { modules: ['transportation', 'transport', 'bookings', 'guests', 'billing', 'reports'], prefixes: ['transport:', 'trans:'] },
  concierge: { modules: ['concierge', 'bookings', 'guests', 'billing', 'reports'], prefixes: ['concierge:', 'guest:'] },
  'spa-wellness': { modules: ['spa-wellness', 'spa', 'bookings', 'guests', 'billing', 'inventory', 'reports'], prefixes: ['spa:'] },
  'banquet-events': { modules: ['banquet-events', 'banquet', 'fnb', 'bookings', 'guests', 'billing', 'inventory', 'reports'], prefixes: ['banquet:', 'fb:banquet', 'be:'] },
  revenue: { modules: ['revenue', 'rms', 'rates', 'bookings', 'rooms', 'billing', 'reports'], prefixes: ['rms:', 'rates:', 'revenue:'] },
};

// Filter a list of permission objects (from /api/admin/permissions) to only those
// relevant to the given department (checking DB module mapping, department aliases, and code prefixes).
// Falls back to all permissions if department is empty or no mapping is found.
export function filterPermissionsByDepartment(
  allPermissions: Array<{ id: string; code: string; module: string; description?: string }>,
  department: string | undefined | null,
  registry: ModuleRegistry | null
): Array<{ id: string; code: string; module: string; description?: string }> {
  if (!department) return allPermissions;
  const deptCategories = getDynamicDepartmentPermissionCategories(registry);
  const categoryIds = deptCategories[department] || [];
  const aliases = DEPARTMENT_PERMISSION_ALIASES[department];
  if (categoryIds.length === 0 && !aliases) return allPermissions;

  const validModules = new Set<string>([
    ...categoryIds.map(c => c.id),
    ...(aliases?.modules || []),
    department,
  ]);
  const prefixes = aliases?.prefixes || [];

  return allPermissions.filter((p) => {
    const mod = String(p.module || '').toLowerCase();
    const code = String(p.code || '').toLowerCase();
    if (validModules.has(mod)) return true;
    return prefixes.some(prefix => code.startsWith(prefix));
  });
}

// Build a human-readable label for a permission module name
export function getModuleLabel(moduleName: string, registry: ModuleRegistry | null): string {
  const cats = getDynamicPermissionCategories(registry);
  const cat = cats.find(c => c.id === moduleName);
  if (cat) return cat.label;
  const dept = DEPARTMENTS.find(d => d.id === moduleName || (moduleName === 'fnb' && d.id === 'fnb'));
  if (dept) return dept.label;
  return moduleName.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

// ── Module Access Selector ────────────────────────────────────────────

interface ModuleAccessSelectorProps {
  moduleAccess: Record<string, ModuleAccessLevel | boolean>;
  onChange: (moduleId: string, key: 'read' | 'edit', value: boolean) => void;
  department?: string;
  registry?: ModuleRegistry | null;
}

// Note: fine-grained action permissions are configured exclusively via the
// RBAC "permissions" checklist (role_permissions table, see PermissionChecklist
// component + rbacPermissionCodes). This selector only controls module/tab
// visibility (read/edit) and intentionally does not duplicate action-level
// permission editing to avoid two divergent sources of truth.
export function ModuleAccessSelector({
  moduleAccess,
  onChange,
  department,
  registry = null,
}: ModuleAccessSelectorProps) {
  const dynamicModuleAccess = getDynamicDepartmentModuleAccess(registry);
  const [browseDept, setBrowseDept] = useState<string>(department || 'frontoffice');

  useEffect(() => {
    if (department) setBrowseDept(department);
  }, [department]);

  const activeDept = department || browseDept;
  const moduleList =
    activeDept && dynamicModuleAccess[activeDept]
      ? dynamicModuleAccess[activeDept]
      : GENERIC_MODULE_ACCESS;

  const getAccess = (id: string): ModuleAccessLevel => {
    const v = moduleAccess[id];
    if (typeof v === 'boolean') return { read: v, edit: false };
    if (v && typeof v === 'object') return { read: !!v.read, edit: !!v.edit };
    return { read: false, edit: false };
  };

  const handleToggle = (modId: string, key: 'read' | 'edit', nextVal: boolean) => {
    const current = getAccess(modId);
    if (key === 'edit') {
      onChange(modId, 'edit', nextVal);
      if (nextVal && !current.read) {
        onChange(modId, 'read', true);
      }
    } else {
      onChange(modId, 'read', nextVal);
      if (!nextVal && current.edit) {
        onChange(modId, 'edit', false);
      }
    }
  };

  const setAll = (read: boolean, edit: boolean) => {
    for (const mod of moduleList) {
      onChange(mod.id, 'read', read);
      onChange(mod.id, 'edit', edit);
    }
  };

  const enabledCount = moduleList.filter(
    (m) => getAccess(m.id).read || getAccess(m.id).edit
  ).length;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {!department ? (
          <select
            value={browseDept}
            onChange={(e) => setBrowseDept(e.target.value)}
            className="px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 outline-none"
          >
            {DEPARTMENTS.map((d) => (
              <option key={d.id} value={d.id}>{d.icon} {d.label} Modules</option>
            ))}
            <option value="generic">General Modules</option>
          </select>
        ) : (
          <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
            {enabledCount} of {moduleList.length} modules enabled
          </span>
        )}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setAll(true, false)}
            className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline"
          >
            All Read
          </button>
          <button
            type="button"
            onClick={() => setAll(true, true)}
            className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
          >
            All Read+Edit
          </button>
          {enabledCount > 0 && (
            <button
              type="button"
              onClick={() => setAll(false, false)}
              className="text-[10px] font-bold text-slate-500 hover:text-rose-600"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
        {moduleList.map((mod) => {
          const access = getAccess(mod.id);
          const hasAny = access.read || access.edit;

          return (
            <div key={mod.id} className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
              <div
                className={`flex items-center gap-2 px-3 py-2.5 transition-all ${
                  hasAny
                    ? 'bg-indigo-50/70 dark:bg-indigo-500/10 border-transparent'
                    : 'bg-slate-50 dark:bg-slate-900/50 border-transparent'
                }`}
              >
                <span className="text-sm shrink-0">{mod.icon}</span>
                <div className="flex-1 min-w-0">
                  <div className={`text-xs font-bold ${hasAny ? 'text-indigo-700 dark:text-indigo-300' : 'text-slate-600 dark:text-slate-300'}`}>
                    {mod.label}
                  </div>
                  <div className="text-[9px] text-slate-400 dark:text-slate-500 truncate">{mod.description}</div>
                </div>
                <div className="flex gap-1 shrink-0 items-center">
                  <button
                    type="button"
                    onClick={() => handleToggle(mod.id, 'read', !access.read)}
                    className={`px-2 py-1 rounded-lg text-[9px] font-bold transition-all ${
                      access.read
                        ? 'bg-emerald-500 text-white shadow-sm'
                        : 'bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-300 dark:hover:bg-slate-600'
                    }`}
                  >
                    Read
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggle(mod.id, 'edit', !access.edit)}
                    className={`px-2 py-1 rounded-lg text-[9px] font-bold transition-all ${
                      access.edit
                        ? 'bg-indigo-500 text-white shadow-sm'
                        : 'bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-300 dark:hover:bg-slate-600'
                    }`}
                  >
                    Edit
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <p className="text-[10px] text-slate-400 dark:text-slate-500">
        {enabledCount} of {moduleList.length} modules enabled in this view. Fine-grained action permissions are set below under &quot;RBAC Permissions&quot;.
      </p>
    </div>
  );
}
