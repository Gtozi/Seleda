/**
 * Client-side session time limit & server-expiration enforcement.
 *
 * - Tracks real user activity across browser tabs via localStorage.
 * - Uses wall-clock timestamps so OS sleep / background tab throttling cannot
 *   delay logout once the session time limit has elapsed.
 * - Intercepts `/api/*` 401 SESSION_EXPIRED responses so revoked or server-timed-out
 *   sessions immediately log the user out on the client.
 * - Marks automated background polls with `X-Background-Poll: 1` so periodic
 *   inactivity refreshes do not artificially reset the server's idle timer.
 */

import { useEffect, useRef } from 'react';
import { isDemoMode } from './demoMode';

export type SessionLogoutReason = 'timeout' | 'server_expired' | 'cross_tab_logout';
export type SessionScope = 'staff' | 'guest';

const ACTIVITY_EVENTS = [
  'mousemove',
  'mousedown',
  'keydown',
  'click',
  'scroll',
  'touchstart',
  'pointerdown',
] as const;

const SESSION_PROBE_PATHS = new Set([
  '/api/auth/verify',
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/verify-password',
  '/api/auth/change-password',
  '/api/auth/verify-mfa',
  '/api/guest-portal/auth/session',
  '/api/guest-portal/auth/login',
  '/api/guest-portal/auth/logout',
  '/api/guest-portal/auth/change-password',
]);

let interceptorInstalled = false;
let backgroundPollDepth = 0;
const expiredListeners = new Set<() => void>();

const activityKey = (scope: SessionScope) => `seleda_last_activity_${scope}`;
const logoutKey = (scope: SessionScope) => `seleda_logout_broadcast_${scope}`;

/**
 * Execute `fn` while tagging any synchronously initiated `/api/*` fetch calls
 * with `X-Background-Poll: 1` so the server validates without sliding `last_activity`.
 */
export function runWithBackgroundPoll<T>(fn: () => T): T {
  backgroundPollDepth += 1;
  try {
    return fn();
  } finally {
    backgroundPollDepth = Math.max(0, backgroundPollDepth - 1);
  }
}

/**
 * Notify other open tabs in the same browser that a logout occurred.
 */
export function broadcastSessionLogout(scope: SessionScope = 'staff'): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(logoutKey(scope), String(Date.now()));
  } catch {
    // Ignore storage quota/privacy mode errors
  }
}

function notifyServerExpired(): void {
  expiredListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Ignore listener errors
    }
  });
}

function mergeBackgroundHeader(
  input: RequestInfo | URL,
  init?: RequestInit
): RequestInit | undefined {
  if (backgroundPollDepth <= 0) return init;
  const headers = new Headers(
    init?.headers || (input instanceof Request ? input.headers : undefined)
  );
  if (!headers.has('X-Background-Poll')) {
    headers.set('X-Background-Poll', '1');
  }
  return { ...init, headers };
}

/**
 * Install a global `window.fetch` wrapper once at app startup (before demoMode
 * wraps `window.fetch`). Safe to call multiple times.
 */
export function installSessionFetchInterceptor(): void {
  if (typeof window === 'undefined' || interceptorInstalled) return;
  interceptorInstalled = true;

  const baseFetch = window.fetch.bind(window);
  window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    let pathname = '';
    let isApiCall = false;
    try {
      const rawUrl =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      const parsed = new URL(rawUrl, window.location.origin);
      pathname = parsed.pathname;
      isApiCall = pathname.startsWith('/api/');
    } catch {
      // Fall through cleanly on malformed URLs
    }

    const nextInit = isApiCall ? mergeBackgroundHeader(input, init) : init;
    const response = await baseFetch(input, nextInit);

    if (
      isApiCall &&
      response.status === 401 &&
      !isDemoMode() &&
      !SESSION_PROBE_PATHS.has(pathname) &&
      expiredListeners.size > 0
    ) {
      try {
        const body = await response.clone().json();
        if (body?.code === 'SESSION_EXPIRED') {
          notifyServerExpired();
        }
      } catch {
        // Non-JSON 401 — ignore
      }
    }

    return response;
  }) as typeof window.fetch;
}

export interface UseSessionTimeoutOptions {
  enabled: boolean;
  /** Session inactivity time limit in minutes (defaults to 480 if <= 0). */
  timeoutMinutes?: number | null;
  /** Separate activity tracking for staff ERP/POS/Admin vs Guest Portal. */
  storageScope?: SessionScope;
  /** Resets the activity timestamp whenever a new user signs in. */
  identityKey?: string | null;
  onTimeout: (reason: SessionLogoutReason) => void | Promise<void>;
}

/**
 * Automatically logs out the active session when the configured session time
 * limit is reached or when the server reports `SESSION_EXPIRED`.
 */
export function useSessionTimeout({
  enabled,
  timeoutMinutes,
  storageScope = 'staff',
  identityKey,
  onTimeout,
}: UseSessionTimeoutOptions): void {
  const onTimeoutRef = useRef(onTimeout);
  onTimeoutRef.current = onTimeout;

  const triggeredRef = useRef(false);
  const lastActivityRef = useRef<number>(Date.now());
  const lastPersistedRef = useRef<number>(0);

  const effectiveMinutes =
    typeof timeoutMinutes === 'number' && Number.isFinite(timeoutMinutes) && timeoutMinutes > 0
      ? timeoutMinutes
      : 480;
  const timeoutMs = effectiveMinutes * 60 * 1000;

  // Reset activity baseline whenever a session begins or user identity changes
  useEffect(() => {
    if (!enabled) {
      triggeredRef.current = false;
      return;
    }
    triggeredRef.current = false;
    const now = Date.now();
    lastActivityRef.current = now;
    lastPersistedRef.current = now;
    try {
      window.localStorage.setItem(activityKey(storageScope), String(now));
    } catch {
      // Ignore storage errors
    }
  }, [enabled, storageScope, identityKey]);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    const actKey = activityKey(storageScope);
    const outKey = logoutKey(storageScope);

    const triggerLogout = (reason: SessionLogoutReason) => {
      if (triggeredRef.current) return;
      triggeredRef.current = true;
      if (reason !== 'cross_tab_logout') {
        broadcastSessionLogout(storageScope);
      }
      Promise.resolve(onTimeoutRef.current(reason)).catch((err) => {
        console.error('[sessionTimeout] Logout handler failed:', err);
      });
    };

    const recordActivity = () => {
      if (triggeredRef.current) return;
      const now = Date.now();
      lastActivityRef.current = now;
      if (now - lastPersistedRef.current >= 2000) {
        lastPersistedRef.current = now;
        try {
          window.localStorage.setItem(actKey, String(now));
        } catch {
          // Ignore storage errors
        }
      }
    };

    const checkLimit = () => {
      if (triggeredRef.current) return;
      let stored = 0;
      try {
        stored = Number(window.localStorage.getItem(actKey)) || 0;
      } catch {
        stored = 0;
      }
      const latestActivity = Math.max(lastActivityRef.current, stored);
      if (Date.now() - latestActivity >= timeoutMs) {
        triggerLogout('timeout');
      }
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        checkLimit();
      }
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key === outKey && e.newValue) {
        triggerLogout('cross_tab_logout');
      }
    };

    const handleServerExpired = () => {
      triggerLogout('server_expired');
    };

    ACTIVITY_EVENTS.forEach((evt) => {
      window.addEventListener(evt, recordActivity, { passive: true, capture: true });
    });
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', checkLimit);
    window.addEventListener('storage', handleStorage);
    expiredListeners.add(handleServerExpired);

    const checkIntervalMs = Math.min(5000, Math.max(1000, Math.floor(timeoutMs / 4)));
    const intervalId = window.setInterval(checkLimit, checkIntervalMs);

    return () => {
      window.clearInterval(intervalId);
      ACTIVITY_EVENTS.forEach((evt) => {
        window.removeEventListener(evt, recordActivity, true);
      });
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', checkLimit);
      window.removeEventListener('storage', handleStorage);
      expiredListeners.delete(handleServerExpired);
    };
  }, [enabled, timeoutMs, storageScope]);
}
