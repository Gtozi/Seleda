import React, { useCallback, useEffect, useState } from 'react';
import {
  Mail,
  Save,
  RotateCcw,
  Send,
  Loader2,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Server,
} from 'lucide-react';
import { getApiBaseUrl } from '../../lib/subdomain';
import { parseApiError, extractErrorMessage } from '../../lib/apiError';
import { fmtDateTime } from './shared/apiSafety';

type EmailProvider = 'log' | 'smtp' | 'resend' | 'sendgrid';

interface EmailConfigState {
  provider: EmailProvider;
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
  hasSmtpPass: boolean;
  hasResendApiKey: boolean;
  hasSendgridApiKey: boolean;
  updatedAt: string | null;
  source: 'database' | 'environment' | 'default' | 'tenant' | 'platform';
  usePlatformDefault: boolean;
  platformProvider?: EmailProvider;
}

const DEFAULT_STATE: EmailConfigState = {
  provider: 'log',
  fromName: 'SELEDA ERP',
  fromEmail: '',
  replyTo: '',
  supportEmail: '',
  smtpHost: '',
  smtpPort: 587,
  smtpSecure: false,
  smtpUser: '',
  smtpPass: '',
  resendApiKey: '',
  sendgridApiKey: '',
  hasSmtpPass: false,
  hasResendApiKey: false,
  hasSendgridApiKey: false,
  updatedAt: null,
  source: 'default',
  usePlatformDefault: true,
};

export const EmailManagementTab: React.FC<{
  defaultTestEmail?: string;
  mode?: 'platform' | 'tenant';
}> = ({ defaultTestEmail = '', mode = 'platform' }) => {
  const isTenantMode = mode === 'tenant';
  const endpointBase = isTenantMode ? '/api/admin/tenant-email-config' : '/api/admin/email-config';
  const [config, setConfig] = useState<EmailConfigState>(DEFAULT_STATE);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'warning' | 'error'; message: string } | null>(null);

  const [testRecipient, setTestRecipient] = useState(defaultTestEmail);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    try {
      const response = await fetch(`${getApiBaseUrl()}${endpointBase}`, {
        credentials: 'include',
      });
      if (!response.ok) {
        const parsed = await parseApiError(response, 'Failed to load email configuration');
        setNotice({ type: 'error', message: parsed.message });
        return;
      }
      const data = await response.json();
      const c = data?.config || {};
      setConfig({
        ...DEFAULT_STATE,
        provider: c.provider || 'log',
        fromName: c.fromName || (isTenantMode ? '' : 'SELEDA ERP'),
        fromEmail: c.fromEmail || '',
        replyTo: c.replyTo || '',
        supportEmail: c.supportEmail || '',
        smtpHost: c.smtpHost || '',
        smtpPort: Number(c.smtpPort) || 587,
        smtpSecure: Boolean(c.smtpSecure),
        smtpUser: c.smtpUser || '',
        smtpPass: '',
        resendApiKey: '',
        sendgridApiKey: '',
        hasSmtpPass: Boolean(c.hasSmtpPass),
        hasResendApiKey: Boolean(c.hasResendApiKey),
        hasSendgridApiKey: Boolean(c.hasSendgridApiKey),
        updatedAt: c.updatedAt || null,
        source: c.source || 'default',
        usePlatformDefault: c.usePlatformDefault !== undefined ? Boolean(c.usePlatformDefault) : true,
        platformProvider: c.platformProvider,
      });
      setDirty(false);
    } catch (err) {
      setNotice({
        type: 'error',
        message: extractErrorMessage(err, 'Failed to load email configuration'),
      });
    } finally {
      setLoading(false);
    }
  }, [endpointBase, isTenantMode]);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const updateField = <K extends keyof EmailConfigState>(key: K, value: EmailConfigState[K]) => {
    setConfig((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const payload: Record<string, unknown> = {
        ...(isTenantMode ? { usePlatformDefault: config.usePlatformDefault } : {}),
        provider: config.provider,
        fromName: config.fromName,
        fromEmail: config.fromEmail,
        replyTo: config.replyTo,
        supportEmail: config.supportEmail,
        smtpHost: config.smtpHost,
        smtpPort: Number(config.smtpPort) || 587,
        smtpSecure: config.smtpSecure,
        smtpUser: config.smtpUser,
      };
      if (config.smtpPass.trim()) payload.smtpPass = config.smtpPass;
      if (config.resendApiKey.trim()) payload.resendApiKey = config.resendApiKey.trim();
      if (config.sendgridApiKey.trim()) payload.sendgridApiKey = config.sendgridApiKey.trim();

      const response = await fetch(`${getApiBaseUrl()}${endpointBase}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const parsed = await parseApiError(response, 'Failed to save email configuration');
        setNotice({ type: 'error', message: parsed.message });
        return;
      }

      const data = await response.json();
      const c = data?.config || {};
      setConfig((prev) => ({
        ...prev,
        ...c,
        smtpPass: '',
        resendApiKey: '',
        sendgridApiKey: '',
      }));
      setDirty(false);
      setNotice({
        type: data?.warning ? 'warning' : 'success',
        message: data?.warning || 'Platform email configuration saved.',
      });
    } catch (err) {
      setNotice({
        type: 'error',
        message: extractErrorMessage(err, 'Failed to save email configuration'),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSendTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setTesting(true);
    setTestResult(null);
    try {
      const response = await fetch(`${getApiBaseUrl()}${endpointBase}/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ to: testRecipient.trim() }),
      });

      if (!response.ok) {
        const parsed = await parseApiError(response, 'Test email failed');
        setTestResult({ type: 'error', message: parsed.message });
        return;
      }

      const data = await response.json();
      setTestResult({
        type: 'success',
        message: `Test email processed via "${data.provider}" for ${data.recipient}${data.messageId ? ` (ID: ${data.messageId})` : ''}.`,
      });
    } catch (err) {
      setTestResult({
        type: 'error',
        message: extractErrorMessage(err, 'Failed to send test email'),
      });
    } finally {
      setTesting(false);
    }
  };

  const inputCls =
    'w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-900 dark:text-white text-sm';

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Email Management</h2>
          <p className="text-slate-600 dark:text-slate-400">
            {isTenantMode
              ? 'Use the platform email server or configure custom SMTP, Resend, or SendGrid delivery for this property subdomain.'
              : 'Configure platform-wide outbound email delivery (SMTP, Resend, SendGrid), sender identity, and test delivery.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadConfig}
            disabled={loading || saving}
            className="px-3 py-2 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors flex items-center gap-1.5 text-sm disabled:opacity-50"
          >
            <RotateCcw size={15} /> Reload
          </button>
          <button
            type="submit"
            form="email-mgmt-form"
            disabled={!dirty || loading || saving}
            className="px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors flex items-center gap-2 text-sm disabled:opacity-50"
          >
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            {saving ? 'Saving...' : 'Save Email Settings'}
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`px-4 py-3 rounded-lg border text-sm flex items-center gap-2 ${
            notice.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
              : notice.type === 'warning'
                ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
          }`}
        >
          {notice.type === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
          <span>{notice.message}</span>
        </div>
      )}

      {loading ? (
        <div className="bg-white dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 p-10 text-center text-slate-500 dark:text-slate-400 flex items-center justify-center gap-2">
          <Loader2 size={18} className="animate-spin" /> Loading email configuration...
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form id="email-mgmt-form" onSubmit={handleSave} className="lg:col-span-2 space-y-6">
            {isTenantMode && (
              <div className="bg-white dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 p-5 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">
                    Use Platform Default Email Server
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {config.usePlatformDefault
                      ? `Currently inheriting the platform provider (${config.platformProvider || config.provider}). Turn off to use your own SMTP/API credentials.`
                      : 'Custom subdomain email configuration is active.'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => updateField('usePlatformDefault', !config.usePlatformDefault)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                    config.usePlatformDefault ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${
                      config.usePlatformDefault ? 'translate-x-5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>
            )}

            {(!isTenantMode || !config.usePlatformDefault) && (
            <>
            {/* Sender Identity */}
            <div className="bg-white dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-3">
                <div className="flex items-center gap-2">
                  <Mail size={18} className="text-indigo-500" />
                  <h3 className="font-semibold text-slate-900 dark:text-white">Sender &amp; Support Identity</h3>
                </div>
                <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                  Source: {config.source}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    From Name
                  </label>
                  <input
                    type="text"
                    value={config.fromName}
                    onChange={(e) => updateField('fromName', e.target.value)}
                    placeholder="SELEDA ERP"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    From Email
                  </label>
                  <input
                    type="email"
                    value={config.fromEmail}
                    onChange={(e) => updateField('fromEmail', e.target.value)}
                    placeholder="noreply@yourdomain.com"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Reply-To Email
                  </label>
                  <input
                    type="email"
                    value={config.replyTo}
                    onChange={(e) => updateField('replyTo', e.target.value)}
                    placeholder="reply@yourdomain.com"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Platform Support Email
                  </label>
                  <input
                    type="email"
                    value={config.supportEmail}
                    onChange={(e) => updateField('supportEmail', e.target.value)}
                    placeholder="support@yourdomain.com"
                    className={inputCls}
                  />
                </div>
              </div>
            </div>

            {/* Provider & Credentials */}
            <div className="bg-white dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 p-6 space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-700 pb-3">
                <Server size={18} className="text-indigo-500" />
                <h3 className="font-semibold text-slate-900 dark:text-white">Delivery Provider</h3>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                  Active Email Provider
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { id: 'log', label: 'Log Only (Dev)' },
                    { id: 'smtp', label: 'SMTP Server' },
                    { id: 'resend', label: 'Resend' },
                    { id: 'sendgrid', label: 'SendGrid' },
                  ].map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => updateField('provider', p.id as EmailProvider)}
                      className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                        config.provider === p.id
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-600'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              {config.provider === 'smtp' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  <div>
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                      SMTP Host *
                    </label>
                    <input
                      type="text"
                      value={config.smtpHost}
                      onChange={(e) => updateField('smtpHost', e.target.value)}
                      placeholder="smtp.mailgun.org"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                      SMTP Port *
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={65535}
                      value={config.smtpPort}
                      onChange={(e) => updateField('smtpPort', Number(e.target.value) || 587)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                      SMTP Username *
                    </label>
                    <input
                      type="text"
                      value={config.smtpUser}
                      onChange={(e) => updateField('smtpUser', e.target.value)}
                      placeholder="postmaster@yourdomain.com"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                      SMTP Password {config.hasSmtpPass && <span className="text-xs text-emerald-600">(Saved)</span>}
                    </label>
                    <input
                      type="password"
                      value={config.smtpPass}
                      onChange={(e) => updateField('smtpPass', e.target.value)}
                      placeholder={config.hasSmtpPass ? 'Leave blank to keep existing password' : 'Enter SMTP password'}
                      className={inputCls}
                    />
                  </div>
                  <div className="sm:col-span-2 flex items-center gap-2">
                    <input
                      id="smtp-secure"
                      type="checkbox"
                      checked={config.smtpSecure}
                      onChange={(e) => updateField('smtpSecure', e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <label htmlFor="smtp-secure" className="text-sm text-slate-700 dark:text-slate-300">
                      Use TLS/SSL (recommended for port 465)
                    </label>
                  </div>
                </div>
              )}

              {config.provider === 'resend' && (
                <div className="pt-2">
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Resend API Key {config.hasResendApiKey && <span className="text-xs text-emerald-600">(Saved)</span>}
                  </label>
                  <input
                    type="password"
                    value={config.resendApiKey}
                    onChange={(e) => updateField('resendApiKey', e.target.value)}
                    placeholder={config.hasResendApiKey ? 'Leave blank to keep existing API key' : 're_...'}
                    className={inputCls}
                  />
                </div>
              )}

              {config.provider === 'sendgrid' && (
                <div className="pt-2">
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    SendGrid API Key {config.hasSendgridApiKey && <span className="text-xs text-emerald-600">(Saved)</span>}
                  </label>
                  <input
                    type="password"
                    value={config.sendgridApiKey}
                    onChange={(e) => updateField('sendgridApiKey', e.target.value)}
                    placeholder={config.hasSendgridApiKey ? 'Leave blank to keep existing API key' : 'SG....'}
                    className={inputCls}
                  />
                </div>
              )}

              {config.provider === 'log' && (
                <p className="text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/40 p-3 rounded-lg">
                  In <strong>Log Only</strong> mode, outbound emails are recorded in server logs without contacting an external mail provider.
                </p>
              )}

              {config.updatedAt && (
                <p className="text-xs text-slate-400">
                  Last updated: {fmtDateTime(config.updatedAt)}
                </p>
              )}
            </div>
            </>
            )}
          </form>

          {/* Test Delivery Panel */}
          <div className="space-y-6">
            <form
              onSubmit={handleSendTest}
              className="bg-white dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 p-6 space-y-4"
            >
              <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-700 pb-3">
                <Send size={18} className="text-indigo-500" />
                <h3 className="font-semibold text-slate-900 dark:text-white">Test Email Delivery</h3>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-400">
                Save your settings first, then send a test email to verify credentials and sender configuration.
              </p>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Recipient Email
                </label>
                <input
                  type="email"
                  required
                  value={testRecipient}
                  onChange={(e) => setTestRecipient(e.target.value)}
                  placeholder="admin@yourdomain.com"
                  className={inputCls}
                />
              </div>

              {testResult && (
                <div
                  className={`px-3 py-2.5 rounded-lg border text-xs ${
                    testResult.type === 'success'
                      ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                      : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {testResult.message}
                </div>
              )}

              <button
                type="submit"
                disabled={testing || !testRecipient.trim()}
                className="w-full px-4 py-2 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg hover:bg-slate-800 dark:hover:bg-white transition-colors flex items-center justify-center gap-2 text-sm font-medium disabled:opacity-50"
              >
                {testing ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
                {testing ? 'Sending Test...' : 'Send Test Email'}
              </button>
            </form>

            <div className="bg-white dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 p-5 space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <ShieldCheck size={16} className="text-emerald-500" />
                Credential Security
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                SMTP passwords and provider API keys are encrypted at rest with AES-256-GCM and are never sent back to the browser after saving.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default EmailManagementTab;
