/**
 * Shared null-safety helpers for Admin API responses.
 * Same semantics as the hardened FrontOffice/ExecutiveBI helpers:
 * tolerates malformed or wrapped payloads ({ data: [...] }, { items: [...] }, etc.)
 * and coerces scalar fields before they reach JSX.
 */

export const asArray = (v: any): any[] => {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') {
    for (const k of [
      'data', 'items', 'records', 'rows', 'results',
      'users', 'properties', 'property', 'outlets', 'departments', 'roles', 'permissions',
      'settings', 'backups', 'audits', 'audit', 'requests', 'integrations', 'attributes',
      'room_types', 'roomTypes', 'schedulers', 'jobs', 'health', 'rules', 'portals',
      'reports', 'channels', 'tenants', 'events', 'logs', 'modules', 'kpis',
      'alerts', 'tables', 'connections', 'backups', 'subtabs', 'tabs', 'entries',
      'list', 'payload', 'response',
    ]) {
      if (Array.isArray(v[k])) return v[k];
    }
    // First array-valued property as a last resort
    for (const k of Object.keys(v)) {
      if (Array.isArray(v[k]) && v[k].length > 0) return v[k];
    }
  }
  return [];
};

export const asObject = (v: any): Record<string, any> =>
  v && typeof v === 'object' && !Array.isArray(v) ? v : {};

export const toText = (v: any): string =>
  v == null ? '' : typeof v === 'object' ? '' : String(v);

export const nullableText = (v: any): string | null => {
  const t = toText(v).trim();
  return t === '' ? null : t;
};

export const num = (v: any, fallback = 0): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
};

export const bool = (v: any, fallback = false): boolean => {
  if (typeof v === 'boolean') return v;
  if (v == null) return fallback;
  const s = String(v).toLowerCase();
  if (['true', '1', 'yes', 'y', 'on'].includes(s)) return true;
  if (['false', '0', 'no', 'n', 'off'].includes(s)) return false;
  return fallback;
};

export const toTextArray = (v: any): string[] => asArray(v).map(toText).filter(t => t !== '');

/** Coerce a value into one of the allowed enum members, else fallback. */
export const enumOr = <T extends string>(v: any, allowed: readonly T[], fallback: T): T => {
  const s = toText(v).trim();
  return (allowed as readonly string[]).includes(s) ? (s as T) : fallback;
};

/** Safe Date → locale string; returns fallback for null/invalid. */
export const fmtDateTime = (v: any, fallback = '--'): string => {
  if (v == null || v === '') return fallback;
  const d = new Date(v);
  return isNaN(d.getTime()) ? fallback : d.toLocaleString();
};

export const fmtDate = (v: any, fallback = '--'): string => {
  if (v == null || v === '') return fallback;
  const d = new Date(v);
  return isNaN(d.getTime()) ? fallback : d.toLocaleDateString();
};

export const fmtTime = (v: any, fallback = '--'): string => {
  if (v == null || v === '') return fallback;
  const d = new Date(v);
  return isNaN(d.getTime()) ? fallback : d.toLocaleTimeString();
};

/** Safe toISOString for unguarded call sites — returns null on invalid. */
export const safeIso = (v: any): string | null => {
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d.toISOString();
};

/** Render any value safely inside JSX — objects become JSON or ''. */
export const renderText = (v: any): string => {
  if (v == null) return '';
  if (typeof v === 'object') {
    try { return JSON.stringify(v); } catch { return ''; }
  }
  return String(v);
};
