/**
 * Pure hostname / subdomain parser shared between browser (`src/lib/subdomain.ts`)
 * and server (`src/server/middleware/subdomain.ts`) without environment globals.
 */

export const ADMIN_SUBDOMAIN = 'admin';
export const WWW_SUBDOMAIN = 'www';

export function isLocalDevHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase().split(':')[0].replace(/\.+$/, '');
  return normalized === 'localhost' || normalized === '127.0.0.1' || normalized.endsWith('.localhost');
}

/**
 * Extract the single subdomain label for `<label>.<baseDomain>` hosts, returning
 * `null` for the apex domain, `www.<baseDomain>`, nested multi-label prefixes,
 * or lookalike domains whose full suffix does not match `.${baseDomain}`.
 */
export function parseSubdomainFromHost(
  rawHost: string,
  rawBaseDomain: string,
  querySubdomain?: string | null
): string | null {
  const host = String(rawHost || '').trim().toLowerCase();
  const hostname = host.split(':')[0].replace(/\.+$/, '');
  const baseDomain = String(rawBaseDomain || '')
    .trim()
    .toLowerCase()
    .split(':')[0]
    .replace(/^\.+|\.+$/g, '');

  if (!hostname) return null;

  if (isLocalDevHostname(hostname)) {
    const query = typeof querySubdomain === 'string' ? querySubdomain.trim().toLowerCase() : '';
    if (query) {
      return query === WWW_SUBDOMAIN ? null : query;
    }
    if (hostname.endsWith('.localhost')) {
      const prefix = hostname.slice(0, -'.localhost'.length);
      if (prefix && !prefix.includes('.') && prefix !== WWW_SUBDOMAIN) {
        return prefix;
      }
    }
    return null;
  }

  if (!baseDomain || hostname === baseDomain) {
    return null;
  }

  const suffix = `.${baseDomain}`;
  if (!hostname.endsWith(suffix)) {
    return null;
  }

  const prefix = hostname.slice(0, -suffix.length);
  if (!prefix || prefix.includes('.') || prefix === WWW_SUBDOMAIN) {
    return null;
  }

  return prefix;
}

const IPV4_PATTERN = /^\d{1,3}(\.\d{1,3}){3}$/;
const DOMAIN_PATTERN = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

function normalizeHostname(raw: string): string {
  return String(raw || '').trim().toLowerCase().split(':')[0].replace(/\.+$/, '');
}

/**
 * Normalize a user-entered custom domain ("https://www.Hotel.com/" →
 * "www.hotel.com"). Returns null for empty input.
 */
export function normalizeCustomDomain(raw: unknown): string | null {
  const value = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/:\d+$/, '')
    .replace(/\.+$/, '');
  return value || null;
}

/** A custom domain must be a public FQDN outside the platform's own domain. */
export function isValidCustomDomain(domain: string, baseDomain: string): boolean {
  const base = normalizeHostname(baseDomain);
  return DOMAIN_PATTERN.test(domain) && domain !== base && !domain.endsWith(`.${base}`);
}

/**
 * True when the request host is a (potential) tenant custom domain: a dotted,
 * non-IP, non-local hostname that is not the platform domain or one of its
 * subdomains. Container-internal hosts (no dot) and IPs are never custom.
 */
export function isCustomDomainHost(rawHost: string, baseDomain: string): boolean {
  const host = normalizeHostname(rawHost);
  if (!host || !host.includes('.') || IPV4_PATTERN.test(host) || isLocalDevHostname(host)) return false;
  const base = normalizeHostname(baseDomain);
  return host !== base && !host.endsWith(`.${base}`);
}
