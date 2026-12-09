import './src/server/env';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';
// Composed API router — single mount point for all route files.
// See ROUTE_DRIVEN_MIGRATION_PLAN.md for the full migration plan.
import apiRouter from './src/server/routes/index';
// Session/auth helpers (used for health endpoint + table initialization).
import {
  IS_FALLBACK_MODE,
  ensureAuditEventsTable,
  ensurePendingAdminChangesTable,
  parseCookies,
  hashToken,
  SESSION_COOKIE,
} from './src/server/services/sessionService';
import { setSessionContext } from './src/server/authHelpers';
import { tenantSubdomainMiddleware, isAdminSubdomain, getTenantCodeFromSubdomain, BASE_DOMAIN } from './src/server/middleware/subdomain';
import { requireActiveTenantSubdomain } from './src/server/middleware/tenant';
import { globalErrorHandler } from './src/server/middleware/errorHandler';

if (typeof globalThis.DOMException === 'undefined') {
  // @ts-ignore
  import('node-domexception').then((mod) => {
    globalThis.DOMException = mod.default;
  }).catch(() => {});
}

const IS_PRODUCTION = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  // Trust the first reverse proxy (Caddy/nginx) so req.ip reflects the real client IP
  // for rate limiting, IP allowlists, device checks, and audit logs.
  app.set('trust proxy', 1);
  // In production with Caddy proxy, use port 3001 for Express
  // Caddy listens on $PORT (3000) and proxies to Express on 3001
  const PORT = Number(process.env.EXPRESS_PORT || process.env.PORT || 3000);

  // Production guard: refuse to start if Supabase env vars are missing or fallback auth is forced
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  if (IS_PRODUCTION && (!supabaseUrl || !process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.FORCE_FALLBACK_AUTH === 'true')) {
    console.error('[FATAL] Valid Supabase config is required and FORCE_FALLBACK_AUTH must be disabled in production. Refusing to start.');
    process.exit(1);
  }

  await ensurePendingAdminChangesTable();
  await ensureAuditEventsTable();

  app.use(express.json({ limit: '10mb' }));

  // Baseline HTTP security headers & seledabet.com / subdomain CORS
  const escapedDomain = BASE_DOMAIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const allowedOriginRe = new RegExp(`^https:\\/\\/([a-z0-9-]+\\.)?${escapedDomain}$`, 'i');
  const devOriginRe = /^http:\/\/([a-z0-9-]+\.)?(localhost|127\.0\.0\.1)(:\d+)?$/i;

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    const origin = req.headers.origin;
    if (origin && (allowedOriginRe.test(origin) || (!IS_PRODUCTION && devOriginRe.test(origin)))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
    }
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    next();
  });

  // Global middleware to set session context for RLS policies
  app.use(async (req, res, next) => {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (token) {
      await setSessionContext(hashToken(token));
    }
    next();
  });

  // Subdomain detection middleware for multi-tenant routing
  app.use(tenantSubdomainMiddleware);

  // Health check endpoint with subdomain info
  app.get('/api/health', (req, res) => {
    const isAdmin = isAdminSubdomain(req);
    const tenantCode = getTenantCodeFromSubdomain(req);
    
    res.json({
      status: 'operational',
      system: 'Hotel Management ERP Global Node',
      authStore: IS_FALLBACK_MODE ? 'development-fallback' : 'database',
      subdomain: {
        isAdmin,
        tenantCode,
        host: req.headers.host,
      },
      timestamp: new Date().toISOString(),
    });
  });

  // ═══════════════════════════════════════════════════════════
  // COMPOSED API ROUTER (Phase 2 — route-driven migration)
  // ═══════════════════════════════════════════════════════════
  // All API routes are now mounted via the composed apiRouter.
  // Inline handlers have been extracted into route files in
  // src/server/routes/. See ROUTE_DRIVEN_MIGRATION_PLAN.md.
  app.use('/api', apiRouter);

  // Global JSON error handler for API & body-parser errors (before SPA fallback)
  app.use(globalErrorHandler);

  // Reject deleted or unknown tenant subdomains before serving the SPA shell
  app.use(requireActiveTenantSubdomain);

  // Vite SPA middleware — registered AFTER all API routes so POST/PUT/DELETE
  // requests to /api/* are matched before Vite intercepts them.
  const isProduction = process.env.NODE_ENV === 'production' || process.argv[1]?.includes('dist/server.cjs') || process.argv[1]?.includes('dist\\server.cjs');
  const distPath = path.join(process.cwd(), 'dist');
  const distIndex = path.join(distPath, 'index.html');
  if (!isProduction && fs.existsSync(distIndex)) {
    try { fs.unlinkSync(distIndex); } catch { /* ignore */ }
  }
  const hasBuiltApp = fs.existsSync(distIndex);
  if (!isProduction && !hasBuiltApp) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false
      },
      appType: 'spa',
      root: process.cwd()
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(distIndex);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[ERP] Core running at http://localhost:${PORT}`);
    console.log(`[ERP] Auth store: database`);
    // Start scheduler
    import('./src/server/scheduler').then(({ loadAndStartJobs }) => {
      loadAndStartJobs().catch(err => console.error('[Scheduler] Failed to start:', err.message));
    });
    // Start channel sync runner (honors each channel's sync_interval_minutes;
    // only live channels with credentials are synced — test-mode is manual only)
    import('./src/server/services/channelSync').then(({ startChannelSyncScheduler }) => {
      startChannelSyncScheduler();
    });
  });
}

startServer();
