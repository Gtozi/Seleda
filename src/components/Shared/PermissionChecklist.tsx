/**
 * @license
 * SPDX-License-Identifier: Apache-2.5
 */
import { useState, useEffect, useCallback } from 'react';
import { DEPARTMENT_TABS, type TabConfig } from '../../config/departmentTabs';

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

export interface ModuleAccessItem {
  id: string;
  label: string;
  icon: string;
  description: string;
}

const SECTION_ICONS: Record<string, string> = {
  Reservations: "📅",
  "Front Desk": "🛎️",
  "Guests & Groups": "👥",
  Communications: "💬",
  "Billing & Audit": "💳",
  Operations: "⚙️",
  Support: "📊",
  "Room Operations": "🛏️",
  "Guest Services": "✨",
  "Facilities & Stock": "📦",
  "Team & Comms": "👥",
  "Outlets & Menus": "🍽️",
  "Service & Production": "👨‍🍳",
  "Inventory & Quality": "📦",
  "Team & Guests": "👥",
  "Finance & Analytics": "📈",
  Administration: "⚙️",
  "Work Management": "🔧",
  "Assets & Facilities": "🏢",
  "Quality & Projects": "✅",
  "Resources & Team": "👥",
  "Catalog & Stores": "📦",
  "Stock Flow": "🔄",
  "Supply & Assets": "🏗️",
  Governance: "🛡️",
  Accounting: "📚",
  "Receivables & Payables": "💳",
  "Cash & Assets": "🏦",
  "Planning & Control": "🎯",
  "Compliance & Intel": "📊",
  "Organization & People": "🏢",
  "Talent Acquisition": "📝",
  "Time & Attendance": "⏰",
  "Payroll & Benefits": "💰",
  "Growth & Engagement": "🎓",
  "Self-Service & Ops": "👤",
  "Incidents & Access": "🛡️",
  "Surveillance & Patrol": "📹",
  "Emergency & Risk": "🚨",
  "Compliance & Protection": "🔒",
  "Team & Support": "👥",
  "Dispatch & Trips": "🚐",
  "Service Lines": "✈️",
  "Fleet & Drivers": "🚘",
  "Finance & Support": "💳",
  "Planning & Sourcing": "📋",
  "Purchasing & Receiving": "🛒",
  "Suppliers & Contracts": "🏭",
  "Control & Support": "⚙️",
  "CRM & Accounts": "👥",
  "Sales Pipeline": "🎯",
  "Marketing & Loyalty": "📣",
  "Brand & Feedback": "⭐",
  "Guest Relations": "🛎️",
  "Experiences & Bookings": "🎟️",
  "Concierge Services": "🧳",
  "Operations & Support": "⚙️",
  "Bookings & Guests": "📅",
  "Services & Facilities": "💆",
  "Retail & Billing": "🛍️",
  "Core Intelligence": "📊",
  "Department Intelligence": "🏢",
  "Strategy & Decisions": "🎯",
  "Daily Operations": "📋",
  "Guest & Rooms": "🛏️",
  "Safety & Compliance": "🚨",
  Pipeline: "🎉",
  Planning: "📋",
  Billing: "💳",
  "Pricing & Rates": "💲",
  "Inventory & Channels": "🌐",
  "Demand & Groups": "📈",
  "Intelligence & Strategy": "🧠",
};

function tabIcon(tab: TabConfig): string {
  if (tab.id.includes("dashboard")) return "📊";
  if (tab.id.includes("report") || tab.id.includes("flash")) return "📈";
  if (tab.id.includes("config")) return "⚙️";
  if (tab.id.includes("requisition")) return "📋";
  if (tab.id.includes("staff") || tab.id.includes("employee") || tab.id.includes("therapist") || tab.id.includes("driver")) return "👥";
  if (tab.id.includes("room")) return "🛏️";
  if (tab.id.includes("guest")) return "👤";
  if (tab.id.includes("billing") || tab.id.includes("folio") || tab.id.includes("payment") || tab.id.includes("payroll")) return "💳";
  if (tab.id.includes("inventory")) return "📦";
  if (tab.id.includes("comm")) return "💬";
  return (tab.section && SECTION_ICONS[tab.section]) || "📦";
}

function buildModulesFromTabs(tabs: readonly TabConfig[]): ModuleAccessItem[] {
  const seen = new Map<string, ModuleAccessItem>();
  for (const tab of tabs) {
    if (!tab.modId || seen.has(tab.modId)) continue;
    seen.set(tab.modId, {
      id: tab.modId,
      label: tab.label,
      icon: tabIcon(tab),
      description: tab.section ? tab.section + " — " + tab.label : tab.label,
    });
  }
  return Array.from(seen.values());
}

const ADMIN_MODULES_ACCESS: ModuleAccessItem[] = [
  { id: "executive_dashboard", label: "Dashboard", icon: "📊", description: "System admin overview" },
  { id: "tenant_property", label: "Properties & Org", icon: "🏢", description: "Organization & Access — Properties & Org" },
  { id: "user_security", label: "Users & Access", icon: "🛡️", description: "Organization & Access — Users & Access" },
  { id: "portal_management", label: "Portals & Features", icon: "🧩", description: "Organization & Access — Portals & Features" },
  { id: "master_data", label: "Master Data", icon: "🗄️", description: "Data & Workflows — Master Data" },
  { id: "workflow_center", label: "Rules & Workflows", icon: "🔀", description: "Data & Workflows — Rules & Workflows" },
  { id: "templates", label: "Templates", icon: "✉️", description: "Data & Workflows — Templates" },
  { id: "email_management", label: "Email Management", icon: "📧", description: "Data & Workflows — Email Management" },
  { id: "pos_management", label: "Devices & Terminals", icon: "💻", description: "Infrastructure — Devices & Terminals" },
  { id: "rate_tax", label: "Payment Gateways", icon: "💳", description: "Infrastructure — Payment Gateways" },
  { id: "system_settings", label: "System Settings", icon: "⚙️", description: "Infrastructure — System Settings" },
  { id: "integration_hub", label: "API Gateway", icon: "🔑", description: "Infrastructure — API Gateway" },
  { id: "monitoring_health", label: "System & Operations", icon: "📈", description: "Operations — System & Operations" },
  { id: "reports", label: "Reports", icon: "📄", description: "Operations — Reports" },
];

// Department-specific module access lists — derived directly from DEPARTMENT_TABS + admin modules
export const DEPARTMENT_MODULE_ACCESS: Record<string, ModuleAccessItem[]> = {
  frontoffice: buildModulesFromTabs(DEPARTMENT_TABS.frontoffice),
  housekeeping: buildModulesFromTabs(DEPARTMENT_TABS.housekeeping),
  fnb: buildModulesFromTabs(DEPARTMENT_TABS["f&b"]),
  "f&b": buildModulesFromTabs(DEPARTMENT_TABS["f&b"]),
  maintenance: buildModulesFromTabs(DEPARTMENT_TABS.maintenance),
  engineering: buildModulesFromTabs(DEPARTMENT_TABS.maintenance),
  inventory: buildModulesFromTabs(DEPARTMENT_TABS.inventory),
  finance: buildModulesFromTabs(DEPARTMENT_TABS.finance),
  hr: buildModulesFromTabs(DEPARTMENT_TABS.hr),
  security: buildModulesFromTabs(DEPARTMENT_TABS.security),
  transportation: buildModulesFromTabs(DEPARTMENT_TABS.transportation),
  procurement: buildModulesFromTabs(DEPARTMENT_TABS.procurement),
  sales: buildModulesFromTabs(DEPARTMENT_TABS.sales),
  concierge: buildModulesFromTabs(DEPARTMENT_TABS.concierge),
  "spa-wellness": buildModulesFromTabs(DEPARTMENT_TABS["spa-wellness"]),
  executive: buildModulesFromTabs(DEPARTMENT_TABS.executive),
  operations: buildModulesFromTabs(DEPARTMENT_TABS.operations),
  "banquet-events": buildModulesFromTabs(DEPARTMENT_TABS["banquet-events"]),
  revenue: buildModulesFromTabs(DEPARTMENT_TABS.revenue),
  admin: ADMIN_MODULES_ACCESS,
};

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

// Build dynamic DEPARTMENT_MODULE_ACCESS using live DEPARTMENT_TABS as the
// authoritative source for all 18 ERP portals, only adding DB-only departments.
export function getDynamicDepartmentModuleAccess(
  registry: ModuleRegistry | null
): typeof DEPARTMENT_MODULE_ACCESS {
  const result: Record<string, ModuleAccessItem[]> = { ...DEPARTMENT_MODULE_ACCESS };
  if (registry?.modules?.length) {
    for (const mod of registry.modules) {
      if (!mod.is_active) continue;
      if (!DEPARTMENT_MODULE_ACCESS[mod.department]) {
        if (!result[mod.department]) result[mod.department] = [];
        result[mod.department].push({
          id: mod.id,
          label: mod.label,
          icon: mod.icon,
          description: mod.description,
        });
      }
    }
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
