/**
 * Platform Email Configuration Service
 *
 * Manages Super Admin email provider settings stored in `global_settings.email_config`
 * with AES-256-GCM encryption for secrets (SMTP password, Resend/SendGrid API keys)
 * and environment-variable fallback.
 */

import crypto from 'crypto';
import { hasSupabaseAdminConfig, supabaseAdmin } from '../supabaseAdmin';
import { getGlobalSettings, invalidateGlobalSettingsCache } from './settingsService';
import { invalidateTenantCache } from '../middleware/tenant';
import { getTenantStore } from './tenantScope';

export type EmailProviderType = 'log' | 'smtp' | 'resend' | 'sendgrid';

export interface PlatformEmailConfig {
  provider: EmailProviderType;
  fromName: string;
  fromEmail: string;
  replyTo: string;
  supportEmail: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPass: string;
  resendApiKey: string;
  sendgridApiKey: string;
  updatedAt?: string | null;
}

export interface MaskedPlatformEmailConfig {
  provider: EmailProviderType;
  fromName: string;
  fromEmail: string;
  replyTo: string;
  supportEmail: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  hasSmtpPass: boolean;
  hasResendApiKey: boolean;
  hasSendgridApiKey: boolean;
  updatedAt: string | null;
  source: 'database' | 'environment' | 'default' | 'tenant' | 'platform';
  usePlatformDefault?: boolean;
  platformProvider?: EmailProviderType;
}

export interface TenantEmailConfigInput extends Partial<PlatformEmailConfig> {
  usePlatformDefault?: boolean;
}

const VALID_PROVIDERS = new Set<EmailProviderType>(['log', 'smtp', 'resend', 'sendgrid']);
const ENC_PREFIX = 'enc:v1:';

function getEncryptionKey(): Buffer {
  const secret =
    process.env.SESSION_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    'seleda-dev-email-config-key-change-in-prod';
  return crypto.createHash('sha256').update(secret).digest();
}

function encryptSecret(plain: string): string {
  if (!plain) return '';
  if (plain.startsWith(ENC_PREFIX)) return plain;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptSecret(value: string): string {
  if (!value) return '';
  if (!value.startsWith(ENC_PREFIX)) return value;
  try {
    const parts = value.slice(ENC_PREFIX.length).split(':');
    if (parts.length !== 3) return '';
    const [ivHex, tagHex, dataHex] = parts;
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getEncryptionKey(),
      Buffer.from(ivHex, 'hex'),
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

function envDefaultConfig(): PlatformEmailConfig {
  const rawProvider = String(process.env.EMAIL_PROVIDER || 'log').toLowerCase() as EmailProviderType;
  const provider: EmailProviderType = VALID_PROVIDERS.has(rawProvider) ? rawProvider : 'log';
  return {
    provider,
    fromName: process.env.EMAIL_FROM_NAME || 'SELEDA ERP',
    fromEmail: process.env.EMAIL_FROM || '',
    replyTo: process.env.EMAIL_REPLY_TO || '',
    supportEmail: process.env.SUPPORT_EMAIL || '',
    smtpHost: process.env.SMTP_HOST || '',
    smtpPort: parseInt(process.env.SMTP_PORT || '587', 10) || 587,
    smtpSecure: process.env.SMTP_SECURE === 'true' || process.env.SMTP_PORT === '465',
    smtpUser: process.env.SMTP_USER || '',
    smtpPass: process.env.SMTP_PASS || '',
    resendApiKey: process.env.RESEND_API_KEY || '',
    sendgridApiKey: process.env.SENDGRID_API_KEY || '',
    updatedAt: null,
  };
}

let inMemoryFallback: Partial<PlatformEmailConfig> | null = null;

export async function getEffectiveEmailConfig(tenantId?: string | null): Promise<{
  config: PlatformEmailConfig;
  source: 'database' | 'environment' | 'default' | 'tenant' | 'platform';
}> {
  const effectiveTenantId = tenantId ?? getTenantStore()?.scope?.tenantId ?? null;
  const envCfg = envDefaultConfig();
  let dbRaw: Record<string, any> | null = null;

  try {
    const globalSettings = await getGlobalSettings();
    if (globalSettings?.email_config && typeof globalSettings.email_config === 'object') {
      dbRaw = globalSettings.email_config;
    }
  } catch {
    // Ignore DB read failures and fall back to env/in-memory
  }

  const stored = dbRaw && Object.keys(dbRaw).length > 0 ? dbRaw : inMemoryFallback;
  const hasPlatformDb = Boolean(dbRaw && Object.keys(dbRaw).length > 0);
  const hasEnv = Boolean(
    process.env.EMAIL_PROVIDER ||
      process.env.SMTP_HOST ||
      process.env.RESEND_API_KEY ||
      process.env.SENDGRID_API_KEY,
  );

  const platformConfig: PlatformEmailConfig = stored && Object.keys(stored).length > 0
    ? {
        provider: VALID_PROVIDERS.has(String(stored.provider || envCfg.provider).toLowerCase() as EmailProviderType)
          ? (String(stored.provider || envCfg.provider).toLowerCase() as EmailProviderType)
          : envCfg.provider,
        fromName: typeof stored.fromName === 'string' ? stored.fromName : envCfg.fromName,
        fromEmail: typeof stored.fromEmail === 'string' ? stored.fromEmail : envCfg.fromEmail,
        replyTo: typeof stored.replyTo === 'string' ? stored.replyTo : envCfg.replyTo,
        supportEmail: typeof stored.supportEmail === 'string' ? stored.supportEmail : envCfg.supportEmail,
        smtpHost: typeof stored.smtpHost === 'string' ? stored.smtpHost : envCfg.smtpHost,
        smtpPort: Number(stored.smtpPort) || envCfg.smtpPort,
        smtpSecure: typeof stored.smtpSecure === 'boolean' ? stored.smtpSecure : envCfg.smtpSecure,
        smtpUser: typeof stored.smtpUser === 'string' ? stored.smtpUser : envCfg.smtpUser,
        smtpPass: stored.smtpPass ? decryptSecret(String(stored.smtpPass)) : envCfg.smtpPass,
        resendApiKey: stored.resendApiKey ? decryptSecret(String(stored.resendApiKey)) : envCfg.resendApiKey,
        sendgridApiKey: stored.sendgridApiKey ? decryptSecret(String(stored.sendgridApiKey)) : envCfg.sendgridApiKey,
        updatedAt: typeof stored.updatedAt === 'string' ? stored.updatedAt : null,
      }
    : envCfg;

  // Check tenant-level override if tenantId is in scope
  if (effectiveTenantId && hasSupabaseAdminConfig && supabaseAdmin) {
    try {
      const { data: tenantRow } = await supabaseAdmin
        .from('tenants')
        .select('settings')
        .eq('id', effectiveTenantId)
        .maybeSingle();
      const tc = tenantRow?.settings?.emailConfig;
      if (tc && typeof tc === 'object' && tc.usePlatformDefault === false) {
        const tProvider = String(tc.provider || 'log').toLowerCase() as EmailProviderType;
        return {
          config: {
            provider: VALID_PROVIDERS.has(tProvider) ? tProvider : 'log',
            fromName: typeof tc.fromName === 'string' ? tc.fromName : platformConfig.fromName,
            fromEmail: typeof tc.fromEmail === 'string' ? tc.fromEmail : '',
            replyTo: typeof tc.replyTo === 'string' ? tc.replyTo : '',
            supportEmail: typeof tc.supportEmail === 'string' ? tc.supportEmail : '',
            smtpHost: typeof tc.smtpHost === 'string' ? tc.smtpHost : '',
            smtpPort: Number(tc.smtpPort) || 587,
            smtpSecure: Boolean(tc.smtpSecure),
            smtpUser: typeof tc.smtpUser === 'string' ? tc.smtpUser : '',
            smtpPass: tc.smtpPass ? decryptSecret(String(tc.smtpPass)) : '',
            resendApiKey: tc.resendApiKey ? decryptSecret(String(tc.resendApiKey)) : '',
            sendgridApiKey: tc.sendgridApiKey ? decryptSecret(String(tc.sendgridApiKey)) : '',
            updatedAt: typeof tc.updatedAt === 'string' ? tc.updatedAt : null,
          },
          source: 'tenant',
        };
      }
    } catch {
      // Fall back to platform config
    }
  }

  return {
    config: platformConfig,
    source: hasPlatformDb ? 'database' : hasEnv ? 'environment' : 'default',
  };
}

export function maskEmailConfig(
  config: PlatformEmailConfig,
  source: 'database' | 'environment' | 'default' | 'tenant' | 'platform',
  extra?: { usePlatformDefault?: boolean; platformProvider?: EmailProviderType },
): MaskedPlatformEmailConfig {
  return {
    provider: config.provider,
    fromName: config.fromName,
    fromEmail: config.fromEmail,
    replyTo: config.replyTo,
    supportEmail: config.supportEmail,
    smtpHost: config.smtpHost,
    smtpPort: config.smtpPort,
    smtpSecure: config.smtpSecure,
    smtpUser: config.smtpUser,
    hasSmtpPass: Boolean(config.smtpPass),
    hasResendApiKey: Boolean(config.resendApiKey),
    hasSendgridApiKey: Boolean(config.sendgridApiKey),
    updatedAt: config.updatedAt || null,
    source,
    ...(extra?.usePlatformDefault !== undefined ? { usePlatformDefault: extra.usePlatformDefault } : {}),
    ...(extra?.platformProvider !== undefined ? { platformProvider: extra.platformProvider } : {}),
  };
}

export async function getTenantEmailConfigForAdmin(tenantId: string): Promise<MaskedPlatformEmailConfig> {
  const { config: platformConfig } = await getEffectiveEmailConfig(null);
  if (!hasSupabaseAdminConfig || !supabaseAdmin || !tenantId) {
    return maskEmailConfig(platformConfig, 'platform', {
      usePlatformDefault: true,
      platformProvider: platformConfig.provider,
    });
  }

  const { data: tenantRow } = await supabaseAdmin
    .from('tenants')
    .select('settings')
    .eq('id', tenantId)
    .maybeSingle();

  const tc = tenantRow?.settings?.emailConfig;
  if (!tc || typeof tc !== 'object' || tc.usePlatformDefault !== false) {
    return maskEmailConfig(platformConfig, 'platform', {
      usePlatformDefault: true,
      platformProvider: platformConfig.provider,
    });
  }

  const tProvider = String(tc.provider || 'log').toLowerCase() as EmailProviderType;
  const tenantCfg: PlatformEmailConfig = {
    provider: VALID_PROVIDERS.has(tProvider) ? tProvider : 'log',
    fromName: typeof tc.fromName === 'string' ? tc.fromName : '',
    fromEmail: typeof tc.fromEmail === 'string' ? tc.fromEmail : '',
    replyTo: typeof tc.replyTo === 'string' ? tc.replyTo : '',
    supportEmail: typeof tc.supportEmail === 'string' ? tc.supportEmail : '',
    smtpHost: typeof tc.smtpHost === 'string' ? tc.smtpHost : '',
    smtpPort: Number(tc.smtpPort) || 587,
    smtpSecure: Boolean(tc.smtpSecure),
    smtpUser: typeof tc.smtpUser === 'string' ? tc.smtpUser : '',
    smtpPass: tc.smtpPass ? decryptSecret(String(tc.smtpPass)) : '',
    resendApiKey: tc.resendApiKey ? decryptSecret(String(tc.resendApiKey)) : '',
    sendgridApiKey: tc.sendgridApiKey ? decryptSecret(String(tc.sendgridApiKey)) : '',
    updatedAt: typeof tc.updatedAt === 'string' ? tc.updatedAt : null,
  };

  return maskEmailConfig(tenantCfg, 'tenant', {
    usePlatformDefault: false,
    platformProvider: platformConfig.provider,
  });
}

export async function saveTenantEmailConfig(
  tenantId: string,
  incoming: TenantEmailConfigInput,
): Promise<MaskedPlatformEmailConfig> {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) {
    throw new Error('Database not configured');
  }

  const { data: tenantRow, error: fetchErr } = await supabaseAdmin
    .from('tenants')
    .select('settings')
    .eq('id', tenantId)
    .single();
  if (fetchErr || !tenantRow) {
    throw new Error('Tenant not found');
  }

  const currentSettings = (tenantRow.settings && typeof tenantRow.settings === 'object')
    ? tenantRow.settings
    : {};
  const existingTc = (currentSettings.emailConfig && typeof currentSettings.emailConfig === 'object')
    ? currentSettings.emailConfig
    : {};

  const usePlatformDefault = incoming.usePlatformDefault !== undefined
    ? Boolean(incoming.usePlatformDefault)
    : existingTc.usePlatformDefault !== false;

  const currentPass = existingTc.smtpPass ? decryptSecret(String(existingTc.smtpPass)) : '';
  const currentResend = existingTc.resendApiKey ? decryptSecret(String(existingTc.resendApiKey)) : '';
  const currentSendgrid = existingTc.sendgridApiKey ? decryptSecret(String(existingTc.sendgridApiKey)) : '';

  const rawProvider = String(incoming.provider || existingTc.provider || 'log').toLowerCase() as EmailProviderType;
  const provider: EmailProviderType = VALID_PROVIDERS.has(rawProvider) ? rawProvider : 'log';

  const nextSmtpPass = incoming.smtpPass !== undefined && String(incoming.smtpPass).trim() !== ''
    ? String(incoming.smtpPass)
    : currentPass;
  const nextResend = incoming.resendApiKey !== undefined && String(incoming.resendApiKey).trim() !== ''
    ? String(incoming.resendApiKey).trim()
    : currentResend;
  const nextSendgrid = incoming.sendgridApiKey !== undefined && String(incoming.sendgridApiKey).trim() !== ''
    ? String(incoming.sendgridApiKey).trim()
    : currentSendgrid;

  const updatedAt = new Date().toISOString();
  const storedTc = {
    usePlatformDefault,
    provider,
    fromName: incoming.fromName !== undefined ? String(incoming.fromName).trim() : (existingTc.fromName || ''),
    fromEmail: incoming.fromEmail !== undefined ? String(incoming.fromEmail).trim() : (existingTc.fromEmail || ''),
    replyTo: incoming.replyTo !== undefined ? String(incoming.replyTo).trim() : (existingTc.replyTo || ''),
    supportEmail: incoming.supportEmail !== undefined ? String(incoming.supportEmail).trim() : (existingTc.supportEmail || ''),
    smtpHost: incoming.smtpHost !== undefined ? String(incoming.smtpHost).trim() : (existingTc.smtpHost || ''),
    smtpPort: incoming.smtpPort !== undefined ? Math.min(65535, Math.max(1, Number(incoming.smtpPort) || 587)) : (Number(existingTc.smtpPort) || 587),
    smtpSecure: incoming.smtpSecure !== undefined ? Boolean(incoming.smtpSecure) : Boolean(existingTc.smtpSecure),
    smtpUser: incoming.smtpUser !== undefined ? String(incoming.smtpUser).trim() : (existingTc.smtpUser || ''),
    smtpPass: nextSmtpPass ? encryptSecret(nextSmtpPass) : '',
    resendApiKey: nextResend ? encryptSecret(nextResend) : '',
    sendgridApiKey: nextSendgrid ? encryptSecret(nextSendgrid) : '',
    updatedAt,
  };

  const { error: updateErr } = await supabaseAdmin
    .from('tenants')
    .update({
      settings: {
        ...currentSettings,
        emailConfig: storedTc,
      },
      updated_at: updatedAt,
    })
    .eq('id', tenantId);

  if (updateErr) {
    throw new Error(updateErr.message);
  }

  invalidateTenantCache();
  return getTenantEmailConfigForAdmin(tenantId);
}

export async function saveEmailConfig(
  incoming: Partial<PlatformEmailConfig>,
  updatedByUserId?: string,
): Promise<{ config: MaskedPlatformEmailConfig; persistedToDb: boolean }> {
  const { config: current } = await getEffectiveEmailConfig();

  const nextProvider = incoming.provider && VALID_PROVIDERS.has(incoming.provider)
    ? incoming.provider
    : current.provider;

  const nextPlain: PlatformEmailConfig = {
    provider: nextProvider,
    fromName: incoming.fromName !== undefined ? String(incoming.fromName).trim() : current.fromName,
    fromEmail: incoming.fromEmail !== undefined ? String(incoming.fromEmail).trim() : current.fromEmail,
    replyTo: incoming.replyTo !== undefined ? String(incoming.replyTo).trim() : current.replyTo,
    supportEmail: incoming.supportEmail !== undefined ? String(incoming.supportEmail).trim() : current.supportEmail,
    smtpHost: incoming.smtpHost !== undefined ? String(incoming.smtpHost).trim() : current.smtpHost,
    smtpPort: incoming.smtpPort !== undefined ? Math.min(65535, Math.max(1, Number(incoming.smtpPort) || 587)) : current.smtpPort,
    smtpSecure: incoming.smtpSecure !== undefined ? Boolean(incoming.smtpSecure) : current.smtpSecure,
    smtpUser: incoming.smtpUser !== undefined ? String(incoming.smtpUser).trim() : current.smtpUser,
    smtpPass:
      incoming.smtpPass !== undefined && String(incoming.smtpPass).trim() !== ''
        ? String(incoming.smtpPass)
        : current.smtpPass,
    resendApiKey:
      incoming.resendApiKey !== undefined && String(incoming.resendApiKey).trim() !== ''
        ? String(incoming.resendApiKey).trim()
        : current.resendApiKey,
    sendgridApiKey:
      incoming.sendgridApiKey !== undefined && String(incoming.sendgridApiKey).trim() !== ''
        ? String(incoming.sendgridApiKey).trim()
        : current.sendgridApiKey,
    updatedAt: new Date().toISOString(),
  };

  const storedPayload = {
    provider: nextPlain.provider,
    fromName: nextPlain.fromName,
    fromEmail: nextPlain.fromEmail,
    replyTo: nextPlain.replyTo,
    supportEmail: nextPlain.supportEmail,
    smtpHost: nextPlain.smtpHost,
    smtpPort: nextPlain.smtpPort,
    smtpSecure: nextPlain.smtpSecure,
    smtpUser: nextPlain.smtpUser,
    smtpPass: nextPlain.smtpPass ? encryptSecret(nextPlain.smtpPass) : '',
    resendApiKey: nextPlain.resendApiKey ? encryptSecret(nextPlain.resendApiKey) : '',
    sendgridApiKey: nextPlain.sendgridApiKey ? encryptSecret(nextPlain.sendgridApiKey) : '',
    updatedAt: nextPlain.updatedAt,
  };

  let persistedToDb = false;

  if (hasSupabaseAdminConfig && supabaseAdmin) {
    const { data: existing } = await supabaseAdmin
      .from('global_settings')
      .select('id')
      .limit(1)
      .maybeSingle();

    if (existing?.id) {
      const { error } = await supabaseAdmin
        .from('global_settings')
        .update({
          email_config: storedPayload,
          updated_at: nextPlain.updatedAt,
          ...(updatedByUserId ? { updated_by: updatedByUserId } : {}),
        })
        .eq('id', existing.id);

      if (!error) {
        persistedToDb = true;
        invalidateGlobalSettingsCache();
      } else {
        console.warn('[emailConfigService] Failed to persist email_config to global_settings:', error.message);
      }
    }
  }

  if (!persistedToDb) {
    inMemoryFallback = storedPayload;
  }

  return {
    config: maskEmailConfig(nextPlain, persistedToDb ? 'database' : 'environment'),
    persistedToDb,
  };
}
