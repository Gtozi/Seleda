/**
 * Dokploy integration — keeps Traefik routing + Let's Encrypt certificates in
 * sync with tenant custom domains. When SuperAdmin sets a tenant's custom
 * domain, a matching Domain is created on the SELEDA application in Dokploy
 * (Traefik picks it up immediately and issues the certificate on first
 * request); removing/changing it deletes the old one.
 *
 * Env (all required, otherwise sync is skipped):
 *   DOKPLOY_URL             e.g. https://panel.example.com
 *   DOKPLOY_API_KEY         Dokploy → Settings → Profile → API keys
 *   DOKPLOY_APPLICATION_ID  the SELEDA application id
 * Optional:
 *   DOKPLOY_APP_PORT        container port Traefik forwards to (default PORT or 3000)
 */

const DOKPLOY_URL = (process.env.DOKPLOY_URL || '').replace(/\/+$/, '');
const DOKPLOY_API_KEY = process.env.DOKPLOY_API_KEY || '';
const DOKPLOY_APPLICATION_ID = process.env.DOKPLOY_APPLICATION_ID || '';
const DOKPLOY_APP_PORT = Number(process.env.DOKPLOY_APP_PORT || process.env.EXPRESS_PORT || process.env.PORT || 3000);

export const isDokployConfigured = Boolean(DOKPLOY_URL && DOKPLOY_API_KEY && DOKPLOY_APPLICATION_ID);

export interface DokploySyncResult {
  status: 'skipped' | 'synced' | 'error';
  message?: string;
}

interface DokployDomain {
  domainId: string;
  host: string;
}

// Dokploy tRPC (superjson): GET input and POST body are both wrapped in { json }.
async function trpc<T>(method: 'GET' | 'POST', endpoint: string, input: Record<string, unknown>): Promise<T> {
  const url = method === 'GET'
    ? `${DOKPLOY_URL}/api/trpc/${endpoint}?input=${encodeURIComponent(JSON.stringify({ json: input }))}`
    : `${DOKPLOY_URL}/api/trpc/${endpoint}`;
  const res = await fetch(url, {
    method,
    headers: { 'x-api-key': DOKPLOY_API_KEY, 'Content-Type': 'application/json' },
    body: method === 'POST' ? JSON.stringify({ json: input }) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const body: any = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = body?.error?.json?.message || body?.error?.message || `HTTP ${res.status}`;
    throw new Error(`Dokploy ${endpoint}: ${msg}`);
  }
  return (body?.result?.data?.json ?? body) as T;
}

/**
 * Reconcile the Dokploy domain list for a tenant custom domain change.
 * Never throws — failures are reported so the settings save still succeeds.
 */
export async function syncDokployCustomDomain(previous: string | null, next: string | null): Promise<DokploySyncResult> {
  if (previous === next) return { status: 'skipped', message: 'Domain unchanged' };
  if (!isDokployConfigured) {
    return { status: 'skipped', message: 'Dokploy not configured (DOKPLOY_URL / DOKPLOY_API_KEY / DOKPLOY_APPLICATION_ID) — add the domain in Dokploy manually' };
  }

  try {
    const domains = await trpc<DokployDomain[]>('GET', 'domain.byApplicationId', { applicationId: DOKPLOY_APPLICATION_ID });
    const list = Array.isArray(domains) ? domains : [];

    if (previous) {
      for (const d of list.filter(d => d.host?.toLowerCase() === previous)) {
        await trpc('POST', 'domain.delete', { domainId: d.domainId });
      }
    }

    if (next && !list.some(d => d.host?.toLowerCase() === next)) {
      await trpc('POST', 'domain.create', {
        host: next,
        path: '/',
        port: DOKPLOY_APP_PORT,
        https: true,
        certificateType: 'letsencrypt',
        applicationId: DOKPLOY_APPLICATION_ID,
        domainType: 'application',
      });
    }

    return { status: 'synced' };
  } catch (error: any) {
    console.error('[dokploy] custom domain sync failed:', error?.message || error);
    return { status: 'error', message: error?.message || 'Dokploy sync failed' };
  }
}
