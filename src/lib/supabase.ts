/// <reference types="vite/client" />
import { createClient } from '@supabase/supabase-js';

// Access public variables safely via import.meta.env
const rawUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

// Automatically sanitize URL to strip trailing rest/v1 or trailing slashes
let cleanUrl = rawUrl.trim();
if (cleanUrl.endsWith('/rest/v1/')) {
  cleanUrl = cleanUrl.slice(0, -9);
} else if (cleanUrl.endsWith('/rest/v1')) {
  cleanUrl = cleanUrl.slice(0, -8);
}
if (cleanUrl.endsWith('/')) {
  cleanUrl = cleanUrl.slice(0, -1);
}

const supabaseUrl = cleanUrl;
const isKeyConfigured = Boolean(supabaseUrl && supabaseAnonKey);

if (!isKeyConfigured) {
  console.warn(
    '⚠️ Supabase configuration is missing. Please add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your environment variables to connect to a live backend.'
  );
}

// Interactive demo mode (src/lib/demoMode.ts) swaps the data layer for an
// in-memory mock by populating these hooks — works for both the real client
// and the unconfigured fallback proxy below.
export const demoHooks: {
  enabled: boolean;
  from?: (table: string) => any;
  channel?: (name: string) => any;
  auth?: any;
  rpc?: (...args: any[]) => Promise<{ data: any; error: any }>;
} = { enabled: false };

const realSupabase = isKeyConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
      db: {
        schema: 'public',
      },
      global: {
        headers: { 'x-connection-pool': 'true' },
      },
      realtime: {
        params: {
          eventsPerSecond: 5,
        },
      },
    })
  : (new Proxy(
      {},
      {
        get: (target, prop) => {
          return () => {
            console.error(
              `❌ Supabase call [${String(prop)}] failed because credentials are not configured in your .env variables yet.`
            );
            return Promise.resolve({
              data: null,
              error: {
                message: 'Supabase credentials missing. Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
              },
            });
          };
        },
      }
    ) as ReturnType<typeof createClient>);

// Demo-aware wrapper: when demoHooks.enabled is set (interactive demo mode),
// `from` / `channel` / `auth` / `rpc` resolve to the in-memory mock instead of
// the real client. All other properties delegate to the real client.
export const supabase = new Proxy(realSupabase, {
  get(target, prop) {
    if (demoHooks.enabled) {
      if (prop === 'from' && demoHooks.from) return demoHooks.from;
      if (prop === 'channel' && demoHooks.channel) return demoHooks.channel;
      if (prop === 'auth' && demoHooks.auth) return demoHooks.auth;
      if (prop === 'rpc' && demoHooks.rpc) return demoHooks.rpc;
    }
    const value = Reflect.get(target, prop);
    return typeof value === 'function' ? value.bind(target) : value;
  },
}) as ReturnType<typeof createClient>;

export const hasSupabaseConfig = isKeyConfigured;
export const hasUserCustomKeys = Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY);
export { supabaseUrl, supabaseAnonKey };
