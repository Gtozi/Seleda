import { Router } from 'express';
import { authenticate, requirePermission } from '../middleware/auth';
import { hasSupabaseAdminConfig, supabaseAdmin } from '../supabaseAdmin';
import { getGlobalSettings, invalidateGlobalSettingsCache } from '../services/settingsService';
import { writeAuditEvent } from '../services/sharedServices';
import { mergeTenantErpSettings } from './settings.routes';
import { invalidateTenantCache } from '../middleware/tenant';
import { getTenantPropertyIds, tenantOwnsProperty } from '../services/tenantScope';
import { mergeGuestPortalConfig } from '../../config/guestPortalConfig';

const router = Router();
const guard = [authenticate, requirePermission('settings:manage')];

const dbReady = (res: any) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    res.status(503).json({ error: 'Database not configured' });
    return false;
  }
  return true;
};

// ── Guest Portal Config (Emergency Contacts, Request Types, Preferences, Payment Methods) ──

router.get('/config', ...guard, async (req: any, res) => {
  if (!dbReady(res)) return;
  try {
    const rawGlobal = (await getGlobalSettings()) || {};
    const activeTenantId = req.user?.activeTenantId || req.tenant?.id;
    let tenantSettings: Record<string, any> | null = req.tenant?.settings || null;
    if (activeTenantId && (!req.tenant || req.tenant.id !== activeTenantId)) {
      const { data: tenantRow } = await supabaseAdmin!
        .from('tenants')
        .select('settings')
        .eq('id', activeTenantId)
        .maybeSingle();
      tenantSettings = tenantRow?.settings || null;
    }
    const merged = mergeTenantErpSettings(rawGlobal, tenantSettings);
    res.json({ config: mergeGuestPortalConfig(merged.guest_portal_config) });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to load guest portal config' });
  }
});

router.put('/config', ...guard, async (req: any, res) => {
  if (!dbReady(res)) return;
  try {
    const sanitized = mergeGuestPortalConfig(req.body?.config ?? req.body);
    const activeTenantId = req.user?.activeTenantId || req.tenant?.id;

    if (activeTenantId && !req.user?.isSuperAdmin) {
      const { data: tenantRow, error: fetchErr } = await supabaseAdmin!
        .from('tenants')
        .select('id, code, settings')
        .eq('id', activeTenantId)
        .maybeSingle();
      if (fetchErr || !tenantRow) return res.status(404).json({ error: 'Tenant not found' });

      const currentSettings = (tenantRow.settings && typeof tenantRow.settings === 'object') ? tenantRow.settings : {};
      const currentErp = (currentSettings.erpSettings && typeof currentSettings.erpSettings === 'object')
        ? currentSettings.erpSettings
        : {};
      const nextSettings = {
        ...currentSettings,
        erpSettings: {
          ...currentErp,
          guest_portal_config: sanitized,
        },
      };
      const { error: updErr } = await supabaseAdmin!
        .from('tenants')
        .update({ settings: nextSettings })
        .eq('id', activeTenantId);
      if (updErr) return res.status(500).json({ error: updErr.message });
      if (tenantRow.code) invalidateTenantCache(tenantRow.code);
    } else {
      const rawGlobal = await getGlobalSettings();
      if (!rawGlobal?.id) return res.status(404).json({ error: 'Global settings record not found' });
      const { error: updErr } = await supabaseAdmin!
        .from('global_settings')
        .update({ guest_portal_config: sanitized })
        .eq('id', rawGlobal.id);
      if (updErr) return res.status(500).json({ error: updErr.message });
      invalidateGlobalSettingsCache();
    }

    await writeAuditEvent(req.user?.id, 'update', 'guest_portal_config', activeTenantId || 'global', {
      updatedBy: req.user?.username || req.user?.email,
    });
    res.json({ config: sanitized });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to save guest portal config' });
  }
});

// ── Guest FAQs CRUD (`guest_faqs`) ─────────────────────────────────────────

router.get('/faqs', ...guard, async (req: any, res) => {
  if (!dbReady(res)) return;
  try {
    const propIds = await getTenantPropertyIds(req);
    let q = supabaseAdmin!
      .from('guest_faqs')
      .select('id, property_id, category, question, answer, sort_order, is_active, created_at, updated_at')
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });
    if (propIds !== null) {
      q = q.or(`property_id.is.null,property_id.in.(${propIds.join(',') || '00000000-0000-0000-0000-000000000000'})`);
    }
    const { data, error } = await q;
    if (error) return res.status(500).json({ error: error.message });
    res.json({ faqs: data || [] });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to load FAQs' });
  }
});

router.post('/faqs', ...guard, async (req: any, res) => {
  if (!dbReady(res)) return;
  try {
    const question = String(req.body?.question || '').trim();
    const answer = String(req.body?.answer || '').trim();
    const category = String(req.body?.category || 'General').trim() || 'General';
    const propertyId = req.body?.property_id ? String(req.body.property_id).trim() : null;
    const sortOrder = Number.isFinite(Number(req.body?.sort_order)) ? Number(req.body.sort_order) : 0;
    const isActive = req.body?.is_active !== false;

    if (!question || !answer) {
      return res.status(400).json({ error: 'Question and answer are required' });
    }
    if (propertyId && !(await tenantOwnsProperty(req, propertyId))) {
      return res.status(403).json({ error: 'Property not in tenant scope' });
    }

    const { data, error } = await supabaseAdmin!
      .from('guest_faqs')
      .insert({
        property_id: propertyId || null,
        category,
        question,
        answer,
        sort_order: sortOrder,
        is_active: isActive,
      })
      .select()
      .single();
    if (error) return res.status(500).json({ error: error.message });
    res.status(201).json({ faq: data });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to create FAQ' });
  }
});

router.patch('/faqs/:id', ...guard, async (req: any, res) => {
  if (!dbReady(res)) return;
  try {
    const { id } = req.params;
    const { data: existing, error: findErr } = await supabaseAdmin!
      .from('guest_faqs')
      .select('id, property_id')
      .eq('id', id)
      .maybeSingle();
    if (findErr) return res.status(500).json({ error: findErr.message });
    if (!existing) return res.status(404).json({ error: 'FAQ not found' });
    if (existing.property_id && !(await tenantOwnsProperty(req, existing.property_id))) {
      return res.status(403).json({ error: 'Property not in tenant scope' });
    }

    const patch: Record<string, any> = { updated_at: new Date().toISOString() };
    if (req.body?.question !== undefined) patch.question = String(req.body.question).trim();
    if (req.body?.answer !== undefined) patch.answer = String(req.body.answer).trim();
    if (req.body?.category !== undefined) patch.category = String(req.body.category).trim() || 'General';
    if (req.body?.sort_order !== undefined) patch.sort_order = Number(req.body.sort_order) || 0;
    if (req.body?.is_active !== undefined) patch.is_active = Boolean(req.body.is_active);
    if (req.body?.property_id !== undefined) {
      const nextProp = req.body.property_id ? String(req.body.property_id).trim() : null;
      if (nextProp && !(await tenantOwnsProperty(req, nextProp))) {
        return res.status(403).json({ error: 'Property not in tenant scope' });
      }
      patch.property_id = nextProp;
    }

    const { data, error } = await supabaseAdmin!
      .from('guest_faqs')
      .update(patch)
      .eq('id', id)
      .select()
      .single();
    if (error) return res.status(500).json({ error: error.message });
    res.json({ faq: data });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to update FAQ' });
  }
});

router.delete('/faqs/:id', ...guard, async (req: any, res) => {
  if (!dbReady(res)) return;
  try {
    const { id } = req.params;
    const { data: existing, error: findErr } = await supabaseAdmin!
      .from('guest_faqs')
      .select('id, property_id')
      .eq('id', id)
      .maybeSingle();
    if (findErr) return res.status(500).json({ error: findErr.message });
    if (!existing) return res.status(404).json({ error: 'FAQ not found' });
    if (existing.property_id && !(await tenantOwnsProperty(req, existing.property_id))) {
      return res.status(403).json({ error: 'Property not in tenant scope' });
    }

    const { error } = await supabaseAdmin!.from('guest_faqs').delete().eq('id', id);
    if (error) return res.status(500).json({ error: error.message });
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to delete FAQ' });
  }
});

export default router;
