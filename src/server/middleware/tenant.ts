/**
 * Tenant Subdomain Resolution Middleware
 *
 * Maps `<code>.seledabet.com` → the matching `tenants` row and attaches it to
 * `req.tenant` so downstream handlers can scope settings, branding, and module
 * toggles per tenant. Because tenant subdomains are wildcard-routed, the tenant
 * "subdomain" is created automatically the moment a tenant row exists — its
 * `code` is the subdomain label.
 */

import { Request, Response, NextFunction } from 'express';
import { getTenantCodeFromSubdomain, BASE_DOMAIN } from './subdomain';
import { isCustomDomainHost } from '../../lib/subdomainParser';
import { hasSupabaseAdminConfig, supabaseAdmin } from '../supabaseAdmin';
import { runWithTenantStore, setResolvedTenantScope, getTenantStore, EMPTY_TENANT_SCOPE } from '../services/tenantScope';

export interface RequestTenant {
  id: string;
  name: string;
  code: string;
  status: string;
  settings: Record<string, any>;
}

declare global {
  namespace Express {
    interface Request {
      tenant?: RequestTenant | null;
    }
  }
}

// Subdomain labels that can never be tenant codes.
export const RESERVED_SUBDOMAINS = new Set([
  'www', 'admin', 'supabase', 'api', 'app', 'mail', 'smtp', 'imap', 'pop',
  'ftp', 'ssh', 'vpn', 'ns1', 'ns2', 'cdn', 'static', 'assets', 'docs',
  'status', 'support', 'help', 'blog', 'dev', 'staging', 'test', 'demo',
]);

// DNS label rules: 1–63 chars, lowercase alnum + hyphens, no leading/trailing
// hyphen. Enforced on tenant create/update so `<code>.seledabet.com` always
// resolves cleanly.
export const TENANT_CODE_PATTERN = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

export function isValidTenantCode(code: string): boolean {
  return TENANT_CODE_PATTERN.test(code) && !RESERVED_SUBDOMAINS.has(code);
}

// Short-lived cache — tenant rows change rarely and this runs per request.
const CACHE_TTL_MS = 60_000;
const tenantCache = new Map<string, { tenant: RequestTenant | null; fetchedAt: number }>();
// Custom domain host → tenant code (null = not a registered custom domain).
const customDomainCache = new Map<string, { code: string | null; fetchedAt: number }>();

export function invalidateTenantCache(code?: string): void {
  // Custom domain mappings are keyed by host, not code — always flush them.
  customDomainCache.clear();
  if (code) tenantCache.delete(code);
  else tenantCache.clear();
}

function requestHostname(req: Request): string {
  return String(req.headers.host || req.hostname || '').split(':')[0].trim().toLowerCase().replace(/\.+$/, '');
}

/**
 * Map a tenant custom domain (tenants.settings.portal.customDomain, exposed as
 * the generated `custom_domain` column — migration 719) to its tenant code.
 */
export async function lookupTenantCodeByCustomDomain(host: string): Promise<string | null> {
  const cached = customDomainCache.get(host);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) return cached.code;
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return null;

  let { data, error } = await supabaseAdmin
    .from('tenants')
    .select('code')
    .eq('custom_domain', host)
    .maybeSingle();
  if (error) {
    // Migration 719 not applied yet — fall back to the JSON path.
    ({ data, error } = await supabaseAdmin
      .from('tenants')
      .select('code')
      .eq('settings->portal->>customDomain', host)
      .maybeSingle());
  }

  const code = !error && data?.code ? String(data.code) : null;
  customDomainCache.set(host, { code, fetchedAt: Date.now() });
  return code;
}

/**
 * Tenant code for the request: `<code>.seledabet.com` subdomain first, then a
 * registered custom domain (e.g. www.hotel-abc.com masking abc.seledabet.com).
 * Unregistered foreign hosts resolve to null and behave like the main domain.
 */
export async function getRequestTenantCode(req: Request): Promise<string | null> {
  const code = getTenantCodeFromSubdomain(req);
  if (code) return code;
  const host = requestHostname(req);
  if (!isCustomDomainHost(host, BASE_DOMAIN)) return null;
  const mapped = await lookupTenantCodeByCustomDomain(host);
  (req as any).customDomain = mapped ? host : null;
  return mapped;
}

export async function lookupTenantByCode(code: string): Promise<RequestTenant | null> {
  const normalized = code.trim().toLowerCase();
  const cached = tenantCache.get(normalized);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.tenant;
  }

  if (!hasSupabaseAdminConfig || !supabaseAdmin) return null;

  const { data, error } = await supabaseAdmin
    .from('tenants')
    .select('id, name, code, status, settings')
    // ilike for case-insensitive match (legacy rows had uppercase codes);
    // escape LIKE wildcards since hostname labels could contain '_'.
    .ilike('code', normalized.replace(/[%_\\]/g, '\\$&'))
    .maybeSingle();

  const tenant = (!error && data)
    ? { id: data.id, name: data.name, code: data.code, status: data.status, settings: data.settings || {} }
    : null;

  tenantCache.set(normalized, { tenant, fetchedAt: Date.now() });
  return tenant;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderSubdomainNotFoundHtml(tenantCode: string, isLocalHost: boolean): string {
  const hostLabel = escapeHtml(`${tenantCode}.${BASE_DOMAIN}`);
  const homeUrl = isLocalHost ? '/' : `https://${escapeHtml(BASE_DOMAIN)}`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Subdomain Not Found</title>
  <style>
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #e2e8f0; display: flex; align-items: center; justify-content: center; min-height: 100vh; }
    .card { max-width: 420px; padding: 2rem; text-align: center; background: #1e293b; border: 1px solid #334155; border-radius: 0.75rem; }
    h1 { margin: 0 0 0.5rem; font-size: 1.25rem; color: #f8fafc; }
    p { margin: 0 0 1.5rem; font-size: 0.875rem; color: #94a3b8; line-height: 1.5; }
    code { color: #cbd5e1; background: #0f172a; padding: 0.125rem 0.375rem; border-radius: 0.25rem; }
    a { display: inline-block; padding: 0.5rem 1rem; background: #4f46e5; color: #fff; text-decoration: none; border-radius: 0.5rem; font-size: 0.875rem; font-weight: 500; }
    a:hover { background: #4338ca; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Subdomain Not Found</h1>
    <p><code>${hostLabel}</code> does not exist or has been removed.</p>
    <a href="${homeUrl}">Go to ${escapeHtml(BASE_DOMAIN)}</a>
  </div>
</body>
</html>`;
}

/**
 * Guard SPA/page requests on tenant subdomains so deleted or unknown tenant
 * subdomains return 404 instead of serving the application shell.
 */
export async function requireActiveTenantSubdomain(req: Request, res: Response, next: NextFunction) {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return next();

  const p = req.path || '/';
  if (
    p.startsWith('/api/') ||
    p.startsWith('/@') ||
    p.startsWith('/src/') ||
    p.startsWith('/node_modules/') ||
    p.startsWith('/assets/') ||
    /\.(?!html$)[a-z0-9]{1,8}$/i.test(p)
  ) {
    return next();
  }

  try {
    const tenantCode = await getRequestTenantCode(req);
    if (!tenantCode) return next();
    const tenant = await lookupTenantByCode(tenantCode);
    if (!tenant || tenant.status !== 'Active') {
      const host = String(req.hostname || req.headers.host || '').split(':')[0].toLowerCase();
      const isLocal = host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost');
      if (req.accepts('html')) {
        return res.status(404).type('html').send(renderSubdomainNotFoundHtml(tenantCode, isLocal));
      }
      return res.status(404).json({ error: 'Unknown or inactive tenant' });
    }
    req.tenant = tenant;
    return next();
  } catch (error) {
    console.error('[tenant] subdomain page check failed:', error);
    return res.status(503).json({ error: 'Tenant resolution failed' });
  }
}

/**
 * Resolve the tenant from the request subdomain. Runs for every API request;
 * it is a no-op (one Map lookup) on the main domain and admin subdomain.
 * Unknown tenant codes get a 404 so typos/inactive tenants fail loudly.
 */
export async function resolveTenant(req: Request, res: Response, next: NextFunction) {
  // Every API request runs inside a tenant ALS store so the supabaseAdmin
  // interceptor can scope queries. The store starts empty; tenant subdomains
  // populate it here, staff sessions populate it in `authenticate`.
  return runWithTenantStore(async () => {
    try {
      const tenantCode = await getRequestTenantCode(req);
      if (!tenantCode) {
        req.tenant = null;
        // Apex/www host: tenant data lives only on tenant subdomains, so
        // install an empty scope — every tenant-scoped query matches nothing.
        const host = String(req.hostname || req.headers.host || '').split(':')[0].toLowerCase();
        if (host === BASE_DOMAIN || host === `www.${BASE_DOMAIN}`) {
          const store = getTenantStore();
          if (store && !store.scope) store.scope = EMPTY_TENANT_SCOPE;
        }
        return next();
      }

      const tenant = await lookupTenantByCode(tenantCode);
      if (!tenant || tenant.status !== 'Active') {
        return res.status(404).json({ error: 'Unknown or inactive tenant' });
      }

      req.tenant = tenant;
      await setResolvedTenantScope(tenant.id);
      next();
    } catch (error) {
      console.error('[tenant] subdomain resolution failed:', error);
      return res.status(503).json({ error: 'Tenant resolution failed' });
    }
  });
}
