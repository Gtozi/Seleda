import type { Request, Response, NextFunction } from 'express';
import { getGlobalSettings } from '../services/settingsService';
import { resolveTenantPortalFlags } from '../services/sharedServices';
import { hasSupabaseAdminConfig, supabaseAdmin } from '../supabaseAdmin';
import { isAdminSubdomain } from './subdomain';

/**
 * Enforce SuperAdmin / Tenant Admin module toggles at the API layer.
 * Blocks requests to disabled department portals with HTTP 403.
 */
export function requireModuleEnabled(moduleKey: string) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      // Never block platform super-admins operating on the admin subdomain
      if (isAdminSubdomain(req) && req.user?.isSuperAdmin) {
        return next();
      }

      let tenantSettings: Record<string, any> | null = req.tenant?.settings || null;
      if (!tenantSettings && req.user?.activeTenantId && hasSupabaseAdminConfig && supabaseAdmin) {
        const { data: tenantRow } = await supabaseAdmin
          .from('tenants')
          .select('settings')
          .eq('id', req.user.activeTenantId)
          .maybeSingle();
        tenantSettings = tenantRow?.settings || null;
      }

      const globalSettings = await getGlobalSettings();
      const flags = resolveTenantPortalFlags(globalSettings, tenantSettings);

      if (flags.effectiveModuleToggles[moduleKey] === false) {
        return res.status(403).json({
          error: `Module "${moduleKey}" is disabled for this tenant`,
          code: 'MODULE_DISABLED',
        });
      }
      return next();
    } catch (error) {
      console.error('[moduleGuard] Error checking module toggle:', error);
      return res.status(503).json({ error: 'Unable to verify module availability' });
    }
  };
}
