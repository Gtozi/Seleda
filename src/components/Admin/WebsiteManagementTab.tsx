import React, { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  ExternalLink,
  Globe,
  Inbox,
  LayoutTemplate,
  Loader2,
  Mail,
  Phone,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { BASE_DOMAIN, getApiBaseUrl } from '../../lib/subdomain';
import {
  DEFAULT_LANDING_CONFIG,
  type LandingBillingCycle,
  type LandingConfig,
  type LandingCurrency,
  type LandingModule,
  type LandingModuleIcon,
  type LandingPricingPlan,
} from '../../config/landingConfig';
import { asArray, asObject, toText, nullableText, num, bool, enumOr, toTextArray, fmtDateTime } from './shared/apiSafety';

interface WebsiteLead {
  id: string;
  lead_number?: string;
  lead_name: string;
  company?: string | null;
  contact_person?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
  stage: string;
  priority: string;
  notes?: string | null;
  created_at: string;
}

const MODULE_ICONS: { value: LandingModuleIcon; label: string }[] = [
  { value: 'hotel', label: 'Hotel / PMS' },
  { value: 'globe', label: 'Globe / Web' },
  { value: 'utensils', label: 'Utensils / F&B' },
  { value: 'credit-card', label: 'Card / Finance' },
  { value: 'wrench', label: 'Wrench / Engineering' },
  { value: 'users', label: 'Users / HR' },
  { value: 'shield', label: 'Shield / Security' },
  { value: 'trending-up', label: 'Trending / Revenue' },
  { value: 'sparkles', label: 'Sparkles / AI' },
  { value: 'building', label: 'Building / Property' },
  { value: 'layers', label: 'Layers / Platform' },
  { value: 'lock', label: 'Lock / Compliance' },
];

const LEAD_STAGES = ['Prospect', 'Contacted', 'Qualified', 'Proposal', 'Won', 'Lost'] as const;
const LEAD_PRIORITIES = ['Low', 'Medium', 'High'] as const;

const stageBadgeCls = (stage: string) => {
  switch (stage) {
    case 'Won':
      return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400';
    case 'Lost':
      return 'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-400';
    case 'Proposal':
    case 'Qualified':
      return 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400';
    case 'Contacted':
      return 'bg-sky-100 text-sky-700 dark:bg-sky-900/30 dark:text-sky-400';
    default:
      return 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400';
  }
};

const isLocalHost = () =>
  typeof window !== 'undefined' &&
  (window.location.hostname.includes('localhost') || window.location.hostname.includes('127.0.0.1'));

const extractSubdomainFromNotes = (notes?: string | null, company?: string | null): string => {
  if (notes) {
    const match = notes.match(/Preferred subdomain:\s*([a-z0-9-]+)\./i);
    if (match?.[1]) return match[1].toLowerCase();
  }
  return (company || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
};

const MODULE_ICON_VALUES = MODULE_ICONS.map((m) => m.value) as LandingModuleIcon[];
const LANDING_CURRENCIES: LandingCurrency[] = ['ETB', 'USD'];
const LANDING_CYCLES: LandingBillingCycle[] = ['monthly', 'annual'];

const strOr = (v: any, fallback: string): string => {
  const t = toText(v);
  return t === '' ? fallback : t;
};

const normalizeLandingConfig = (raw: any): LandingConfig => {
  const o = asObject(raw);
  const d = DEFAULT_LANDING_CONFIG;
  return {
    ...d,
    brandTagline: strOr(o.brandTagline, d.brandTagline),
    showSignIn: bool(o.showSignIn, d.showSignIn),
    signInLabel: strOr(o.signInLabel, d.signInLabel),
    headerCtaLabel: strOr(o.headerCtaLabel, d.headerCtaLabel),
    heroBadge: strOr(o.heroBadge, d.heroBadge),
    heroTitle: strOr(o.heroTitle, d.heroTitle),
    heroSubtitle: strOr(o.heroSubtitle, d.heroSubtitle),
    heroPrimaryCta: strOr(o.heroPrimaryCta, d.heroPrimaryCta),
    heroSecondaryCta: strOr(o.heroSecondaryCta, d.heroSecondaryCta),
    heroStats: asArray(o.heroStats).map((s: any, i: number) => ({
      label: strOr(asObject(s).label, `Stat ${i + 1}`),
      value: strOr(asObject(s).value, ''),
    })),
    modulesEyebrow: strOr(o.modulesEyebrow, d.modulesEyebrow),
    modulesTitle: strOr(o.modulesTitle, d.modulesTitle),
    modulesSubtitle: strOr(o.modulesSubtitle, d.modulesSubtitle),
    modules: asArray(o.modules).map((m: any, i: number) => {
      const mo = asObject(m);
      return {
        id: strOr(mo.id, `module-${i}`),
        icon: enumOr<LandingModuleIcon>(mo.icon, MODULE_ICON_VALUES, 'building'),
        title: strOr(mo.title, `Module ${i + 1}`),
        desc: strOr(mo.desc, ''),
      };
    }),
    pricingEyebrow: strOr(o.pricingEyebrow, d.pricingEyebrow),
    pricingTitle: strOr(o.pricingTitle, d.pricingTitle),
    annualDiscountPercent: num(o.annualDiscountPercent, d.annualDiscountPercent),
    defaultCurrency: enumOr<LandingCurrency>(o.defaultCurrency, LANDING_CURRENCIES, d.defaultCurrency),
    defaultBillingCycle: enumOr<LandingBillingCycle>(o.defaultBillingCycle, LANDING_CYCLES, d.defaultBillingCycle),
    plans: asArray(o.plans).map((p: any, i: number) => {
      const po = asObject(p);
      return {
        id: strOr(po.id, `plan-${i}`),
        name: strOr(po.name, `Plan ${i + 1}`),
        tagline: strOr(po.tagline, ''),
        badge: nullableText(po.badge) ?? undefined,
        monthlyEtb: num(po.monthlyEtb, 0),
        monthlyUsd: num(po.monthlyUsd, 0),
        limits: strOr(po.limits, ''),
        features: toTextArray(po.features),
        ctaLabel: nullableText(po.ctaLabel) ?? undefined,
      };
    }),
    contactEyebrow: strOr(o.contactEyebrow, d.contactEyebrow),
    contactTitle: strOr(o.contactTitle, d.contactTitle),
    contactDescription: strOr(o.contactDescription, d.contactDescription),
    contactEmail: strOr(o.contactEmail, d.contactEmail),
    contactPhone: strOr(o.contactPhone, d.contactPhone),
    contactAddress: strOr(o.contactAddress, d.contactAddress),
    slaNote: strOr(o.slaNote, d.slaNote),
    subscribeEnabled: bool(o.subscribeEnabled, d.subscribeEnabled),
    formTitle: strOr(o.formTitle, d.formTitle),
    submitButtonLabel: strOr(o.submitButtonLabel, d.submitButtonLabel),
    footerText: strOr(o.footerText, d.footerText),
  };
};

const normalizeLead = (l: any, i: number): WebsiteLead => {
  const o = asObject(l);
  return {
    ...o,
    id: toText(o.id) || `lead-${i}`,
    lead_number: nullableText(o.lead_number ?? o.leadNumber) ?? undefined,
    lead_name: toText(o.lead_name ?? o.leadName ?? o.name) || 'Subscription Inquiry',
    company: nullableText(o.company),
    contact_person: nullableText(o.contact_person ?? o.contactPerson),
    contact_email: nullableText(o.contact_email ?? o.contactEmail ?? o.email),
    contact_phone: nullableText(o.contact_phone ?? o.contactPhone ?? o.phone),
    stage: enumOr<string>(o.stage, LEAD_STAGES as unknown as string[], 'Prospect'),
    priority: enumOr<string>(o.priority, LEAD_PRIORITIES as unknown as string[], 'Medium'),
    notes: nullableText(o.notes),
    created_at: toText(o.created_at ?? o.createdAt),
  };
};

export const WebsiteManagementTab: React.FC<{ onTenantsChanged?: () => void }> = ({ onTenantsChanged }) => {
  const [subTab, setSubTab] = useState<'content' | 'leads'>('content');
  const [section, setSection] = useState<'hero' | 'modules' | 'pricing' | 'contact'>('hero');

  const [config, setConfig] = useState<LandingConfig>(DEFAULT_LANDING_CONFIG);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const [leads, setLeads] = useState<WebsiteLead[]>([]);
  const [loadingLeads, setLoadingLeads] = useState(true);
  const [stageFilter, setStageFilter] = useState<string>('All');
  const [provisionLead, setProvisionLead] = useState<WebsiteLead | null>(null);
  const [provName, setProvName] = useState('');
  const [provCode, setProvCode] = useState('');
  const [provEmail, setProvEmail] = useState('');
  const [provPhone, setProvPhone] = useState('');
  const [provisioning, setProvisioning] = useState(false);
  const [provError, setProvError] = useState<string | null>(null);

  const apiBase = getApiBaseUrl();
  const previewUrl = isLocalHost()
    ? `${window.location.origin}/?subdomain=www`
    : `https://www.${BASE_DOMAIN}`;

  const loadConfig = useCallback(async () => {
    setLoadingConfig(true);
    setNotice(null);
    try {
      const res = await fetch(`${apiBase}/api/admin/website/config`, { credentials: 'include' });
      const data = asObject(await res.json().catch(() => ({})));
      if (res.ok && data.config) {
        setConfig(normalizeLandingConfig(data.config));
        setDirty(false);
      } else {
        setNotice({ type: 'error', message: toText(data.error) || 'Failed to load website configuration' });
      }
    } catch {
      setNotice({ type: 'error', message: 'Failed to connect to website config API' });
    } finally {
      setLoadingConfig(false);
    }
  }, [apiBase]);

  const loadLeads = useCallback(async () => {
    setLoadingLeads(true);
    try {
      const res = await fetch(`${apiBase}/api/admin/website/leads`, { credentials: 'include' });
      const data = asObject(await res.json().catch(() => ({})));
      if (res.ok) {
        setLeads(asArray(asObject(data).leads ?? data).map((l: any, i: number) => normalizeLead(l, i)));
      }
    } catch {
      // handled silently in leads tab
    } finally {
      setLoadingLeads(false);
    }
  }, [apiBase]);

  useEffect(() => {
    loadConfig();
    loadLeads();
  }, [loadConfig, loadLeads]);

  const updateField = <K extends keyof LandingConfig>(key: K, value: LandingConfig[K]) => {
    setConfig((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
    setNotice(null);
  };

  const handleSave = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch(`${apiBase}/api/admin/website/config`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ config }),
      });
      const data = asObject(await res.json().catch(() => ({})));
      if (res.ok && data.config) {
        setConfig(normalizeLandingConfig(data.config));
        setDirty(false);
        setNotice({
          type: 'success',
          message: `Published to www.${BASE_DOMAIN}. Changes appear live on the website.`,
        });
      } else {
        setNotice({ type: 'error', message: toText(data.error) || 'Failed to save website configuration' });
      }
    } catch {
      setNotice({ type: 'error', message: 'Failed to save website configuration' });
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = () => {
    if (!confirm('Reset all www landing page content & pricing to factory defaults? Click Save Changes afterwards to publish.')) return;
    setConfig(DEFAULT_LANDING_CONFIG);
    setDirty(true);
    setNotice({ type: 'success', message: 'Reset to defaults in editor. Click "Publish Changes" to apply to www.' });
  };

  const handleUpdateLead = async (id: string, patch: Partial<Pick<WebsiteLead, 'stage' | 'priority' | 'notes'>>) => {
    try {
      const res = await fetch(`${apiBase}/api/admin/website/leads/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(patch),
      });
      const data = asObject(await res.json().catch(() => ({})));
      if (res.ok && data.lead) {
        const lead = normalizeLead(data.lead, 0);
        setLeads((prev) => prev.map((l) => (l.id === id ? lead : l)));
      }
    } catch {
      // ignore
    }
  };

  const handleDeleteLead = async (id: string) => {
    if (!confirm('Delete this subscription inquiry?')) return;
    try {
      const res = await fetch(`${apiBase}/api/admin/website/leads/${id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (res.ok) {
        setLeads((prev) => prev.filter((l) => l.id !== id));
      }
    } catch {
      // ignore
    }
  };

  const openProvisionModal = (lead: WebsiteLead) => {
    setProvisionLead(lead);
    setProvName(lead.company || lead.lead_name.replace(/^ERP Subscription\s*[—-]\s*/i, ''));
    setProvCode(extractSubdomainFromNotes(lead.notes, lead.company));
    setProvEmail(lead.contact_email || '');
    setProvPhone(lead.contact_phone || '');
    setProvError(null);
  };

  const handleProvision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!provisionLead) return;
    setProvisioning(true);
    setProvError(null);
    try {
      const res = await fetch(`${apiBase}/api/admin/website/leads/${provisionLead.id}/provision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          name: provName.trim(),
          code: provCode.trim().toLowerCase(),
          email: provEmail.trim(),
          phone: provPhone.trim(),
        }),
      });
      const data = asObject(await res.json().catch(() => ({})));
      if (!res.ok) {
        setProvError(toText(data.error) || 'Failed to provision tenant');
        return;
      }
      if (data.lead) {
        const lead = normalizeLead(data.lead, 0);
        setLeads((prev) => prev.map((l) => (l.id === provisionLead.id ? lead : l)));
      }
      setProvisionLead(null);
      onTenantsChanged?.();
      const tenant = asObject(data.tenant);
      setNotice({
        type: 'success',
        message: `Tenant "${toText(tenant.name)}" (${toText(tenant.code)}.${BASE_DOMAIN}) provisioned and lead marked Won.`,
      });
    } catch {
      setProvError('Network error while provisioning tenant');
    } finally {
      setProvisioning(false);
    }
  };

  const inputCls =
    'w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-900 dark:text-white text-sm';
  const labelCls = 'block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1';

  const prospectCount = leads.filter((l) => l.stage === 'Prospect').length;
  const filteredLeads = stageFilter === 'All' ? leads : leads.filter((l) => l.stage === stageFilter);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Globe size={22} className="text-indigo-600 dark:text-indigo-400" />
            Public Website Management
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Manage landing page content, pricing plans, and subscription inquiries for{' '}
            <span className="font-mono text-indigo-600 dark:text-indigo-400">www.{BASE_DOMAIN}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={previewUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-2 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center gap-1.5 text-sm"
          >
            <ExternalLink size={15} /> Preview www
          </a>
          {subTab === 'content' && (
            <>
              <button
                type="button"
                onClick={handleResetDefaults}
                disabled={loadingConfig || saving}
                className="px-3 py-2 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center gap-1.5 text-sm disabled:opacity-50"
              >
                <RotateCcw size={15} /> Reset Defaults
              </button>
              <button
                type="button"
                onClick={() => handleSave()}
                disabled={!dirty || loadingConfig || saving}
                className="px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors flex items-center gap-2 text-sm font-medium disabled:opacity-50"
              >
                {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                {saving ? 'Publishing...' : 'Publish Changes'}
              </button>
            </>
          )}
        </div>
      </div>

      {notice && (
        <div
          className={`px-4 py-3 rounded-lg border text-sm ${
            notice.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
          }`}
        >
          {notice.message}
        </div>
      )}

      {/* Sub-tabs */}
      <div className="flex gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <button
          type="button"
          onClick={() => setSubTab('content')}
          className={`px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition-colors ${
            subTab === 'content'
              ? 'bg-indigo-600 text-white'
              : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
          }`}
        >
          <LayoutTemplate size={16} /> Page Content &amp; Pricing
        </button>
        <button
          type="button"
          onClick={() => setSubTab('leads')}
          className={`px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition-colors ${
            subTab === 'leads'
              ? 'bg-indigo-600 text-white'
              : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
          }`}
        >
          <Inbox size={16} /> Subscription Leads
          {prospectCount > 0 && (
            <span className="px-1.5 py-0.5 text-[11px] font-bold rounded-full bg-amber-400 text-slate-950">
              {prospectCount}
            </span>
          )}
        </button>
      </div>

      {/* Sub-tab 1: Page Content & Pricing */}
      {subTab === 'content' && (
        loadingConfig ? (
          <div className="bg-white dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 p-10 text-center text-slate-500 flex items-center justify-center gap-2">
            <Loader2 size={18} className="animate-spin" /> Loading website configuration...
          </div>
        ) : (
          <div className="space-y-6">
            {/* Section Pills */}
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'hero', label: 'Hero & Header' },
                { id: 'modules', label: `Modules (${config.modules.length})` },
                { id: 'pricing', label: `Pricing Plans (${config.plans.length})` },
                { id: 'contact', label: 'Contact, Form & Footer' },
              ].map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSection(s.id as any)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                    section === s.id
                      ? 'bg-slate-900 dark:bg-indigo-500 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            {section === 'hero' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-6 space-y-4">
                  <h3 className="font-semibold text-slate-900 dark:text-white border-b border-slate-200 dark:border-slate-700 pb-2">
                    Header &amp; Navigation
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className={labelCls}>Brand Tagline</label>
                      <input
                        type="text"
                        value={config.brandTagline}
                        onChange={(e) => updateField('brandTagline', e.target.value)}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Header CTA Label</label>
                      <input
                        type="text"
                        value={config.headerCtaLabel}
                        onChange={(e) => updateField('headerCtaLabel', e.target.value)}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Sign In Button Label</label>
                      <input
                        type="text"
                        value={config.signInLabel}
                        onChange={(e) => updateField('signInLabel', e.target.value)}
                        className={inputCls}
                      />
                    </div>
                    <div className="flex items-end pb-2">
                      <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={config.showSignIn}
                          onChange={(e) => updateField('showSignIn', e.target.checked)}
                          className="rounded border-slate-300"
                        />
                        Show Sign In links
                      </label>
                    </div>
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-6 space-y-4">
                  <h3 className="font-semibold text-slate-900 dark:text-white border-b border-slate-200 dark:border-slate-700 pb-2">
                    Hero Copy &amp; CTAs
                  </h3>
                  <div>
                    <label className={labelCls}>Hero Badge</label>
                    <input
                      type="text"
                      value={config.heroBadge}
                      onChange={(e) => updateField('heroBadge', e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Hero Headline (H1)</label>
                    <input
                      type="text"
                      value={config.heroTitle}
                      onChange={(e) => updateField('heroTitle', e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Hero Subtitle</label>
                    <textarea
                      rows={3}
                      value={config.heroSubtitle}
                      onChange={(e) => updateField('heroSubtitle', e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className={labelCls}>Primary CTA Button</label>
                      <input
                        type="text"
                        value={config.heroPrimaryCta}
                        onChange={(e) => updateField('heroPrimaryCta', e.target.value)}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Secondary CTA Button</label>
                      <input
                        type="text"
                        value={config.heroSecondaryCta}
                        onChange={(e) => updateField('heroSecondaryCta', e.target.value)}
                        className={inputCls}
                      />
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-2 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-6 space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-2">
                    <h3 className="font-semibold text-slate-900 dark:text-white">Hero Highlight Stats</h3>
                    <button
                      type="button"
                      onClick={() =>
                        updateField('heroStats', [...config.heroStats, { label: 'New Metric', value: 'Value' }])
                      }
                      className="px-2.5 py-1 text-xs font-medium bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 rounded-lg flex items-center gap-1"
                    >
                      <Plus size={14} /> Add Stat
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {config.heroStats.map((stat, idx) => (
                      <div key={idx} className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 space-y-2 relative">
                        <button
                          type="button"
                          onClick={() =>
                            updateField(
                              'heroStats',
                              config.heroStats.filter((_, i) => i !== idx)
                            )
                          }
                          className="absolute top-2 right-2 text-slate-400 hover:text-rose-500"
                          title="Remove stat"
                        >
                          <Trash2 size={14} />
                        </button>
                        <div>
                          <label className={labelCls}>Label</label>
                          <input
                            type="text"
                            value={stat.label}
                            onChange={(e) => {
                              const next = [...config.heroStats];
                              next[idx] = { ...stat, label: e.target.value };
                              updateField('heroStats', next);
                            }}
                            className={inputCls}
                          />
                        </div>
                        <div>
                          <label className={labelCls}>Value</label>
                          <input
                            type="text"
                            value={stat.value}
                            onChange={(e) => {
                              const next = [...config.heroStats];
                              next[idx] = { ...stat, value: e.target.value };
                              updateField('heroStats', next);
                            }}
                            className={inputCls}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {section === 'modules' && (
              <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-6 space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-b border-slate-200 dark:border-slate-700 pb-5">
                  <div>
                    <label className={labelCls}>Section Eyebrow</label>
                    <input
                      type="text"
                      value={config.modulesEyebrow}
                      onChange={(e) => updateField('modulesEyebrow', e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Section Title</label>
                    <input
                      type="text"
                      value={config.modulesTitle}
                      onChange={(e) => updateField('modulesTitle', e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={labelCls}>Section Subtitle</label>
                    <textarea
                      rows={2}
                      value={config.modulesSubtitle}
                      onChange={(e) => updateField('modulesSubtitle', e.target.value)}
                      className={inputCls}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-slate-900 dark:text-white">Feature / Module Cards</h3>
                  <button
                    type="button"
                    onClick={() => {
                      const nextMod: LandingModule = {
                        id: `mod-${Date.now()}`,
                        icon: 'sparkles',
                        title: 'New Module',
                        desc: 'Describe what this module does for hotels.',
                      };
                      updateField('modules', [...config.modules, nextMod]);
                    }}
                    className="px-3 py-1.5 text-xs font-medium bg-indigo-600 text-white rounded-lg flex items-center gap-1.5"
                  >
                    <Plus size={14} /> Add Module Card
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {config.modules.map((mod, idx) => (
                    <div key={mod.id} className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono text-slate-400">Card #{idx + 1}</span>
                        <button
                          type="button"
                          onClick={() =>
                            updateField(
                              'modules',
                              config.modules.filter((_, i) => i !== idx)
                            )
                          }
                          className="text-xs text-rose-600 hover:underline flex items-center gap-1"
                        >
                          <Trash2 size={13} /> Remove
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className={labelCls}>Icon</label>
                          <select
                            value={mod.icon}
                            onChange={(e) => {
                              const next = [...config.modules];
                              next[idx] = { ...mod, icon: e.target.value as LandingModuleIcon };
                              updateField('modules', next);
                            }}
                            className={inputCls}
                          >
                            {MODULE_ICONS.map((ic) => (
                              <option key={ic.value} value={ic.value}>{ic.label}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className={labelCls}>Title</label>
                          <input
                            type="text"
                            value={mod.title}
                            onChange={(e) => {
                              const next = [...config.modules];
                              next[idx] = { ...mod, title: e.target.value };
                              updateField('modules', next);
                            }}
                            className={inputCls}
                          />
                        </div>
                      </div>
                      <div>
                        <label className={labelCls}>Description</label>
                        <textarea
                          rows={2}
                          value={mod.desc}
                          onChange={(e) => {
                            const next = [...config.modules];
                            next[idx] = { ...mod, desc: e.target.value };
                            updateField('modules', next);
                          }}
                          className={inputCls}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {section === 'pricing' && (
              <div className="space-y-6">
                <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                  <div>
                    <label className={labelCls}>Section Eyebrow</label>
                    <input
                      type="text"
                      value={config.pricingEyebrow}
                      onChange={(e) => updateField('pricingEyebrow', e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div className="lg:col-span-2">
                    <label className={labelCls}>Section Title</label>
                    <input
                      type="text"
                      value={config.pricingTitle}
                      onChange={(e) => updateField('pricingTitle', e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Annual Discount (%)</label>
                    <input
                      type="number"
                      min={0}
                      max={90}
                      value={config.annualDiscountPercent}
                      onChange={(e) => updateField('annualDiscountPercent', Math.min(90, Math.max(0, Number(e.target.value) || 0)))}
                      className={inputCls}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className={labelCls}>Currency</label>
                      <select
                        value={config.defaultCurrency}
                        onChange={(e) => updateField('defaultCurrency', e.target.value as LandingCurrency)}
                        className={inputCls}
                      >
                        <option value="ETB">ETB</option>
                        <option value="USD">USD</option>
                      </select>
                    </div>
                    <div>
                      <label className={labelCls}>Billing</label>
                      <select
                        value={config.defaultBillingCycle}
                        onChange={(e) => updateField('defaultBillingCycle', e.target.value as LandingBillingCycle)}
                        className={inputCls}
                      >
                        <option value="annual">Annual</option>
                        <option value="monthly">Monthly</option>
                      </select>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-slate-900 dark:text-white">Subscription Plans</h3>
                  <button
                    type="button"
                    onClick={() => {
                      const nextPlan: LandingPricingPlan = {
                        id: `plan-${Date.now()}`,
                        name: 'Custom Plan',
                        tagline: 'Tailored for your property',
                        monthlyEtb: 25000,
                        monthlyUsd: 199,
                        limits: '1 Property · Up to 50 Rooms',
                        features: ['Front Office & Reservations', 'Direct Booking Engine'],
                        ctaLabel: 'Subscribe to Custom Plan',
                      };
                      updateField('plans', [...config.plans, nextPlan]);
                    }}
                    className="px-3 py-1.5 text-xs font-medium bg-indigo-600 text-white rounded-lg flex items-center gap-1.5"
                  >
                    <Plus size={14} /> Add Plan
                  </button>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                  {config.plans.map((plan, idx) => (
                    <div key={plan.id} className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-mono text-slate-400">Plan #{idx + 1}</span>
                        {config.plans.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              updateField(
                                'plans',
                                config.plans.filter((_, i) => i !== idx)
                              )
                            }
                            className="text-xs text-rose-600 hover:underline flex items-center gap-1"
                          >
                            <Trash2 size={13} /> Remove
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className={labelCls}>Plan Name</label>
                          <input
                            type="text"
                            value={plan.name}
                            onChange={(e) => {
                              const next = [...config.plans];
                              next[idx] = { ...plan, name: e.target.value };
                              updateField('plans', next);
                            }}
                            className={inputCls}
                          />
                        </div>
                        <div>
                          <label className={labelCls}>Highlight Badge</label>
                          <input
                            type="text"
                            value={plan.badge || ''}
                            placeholder="e.g. Most Popular"
                            onChange={(e) => {
                              const next = [...config.plans];
                              next[idx] = { ...plan, badge: e.target.value || undefined };
                              updateField('plans', next);
                            }}
                            className={inputCls}
                          />
                        </div>
                      </div>

                      <div>
                        <label className={labelCls}>Tagline</label>
                        <input
                          type="text"
                          value={plan.tagline}
                          onChange={(e) => {
                            const next = [...config.plans];
                            next[idx] = { ...plan, tagline: e.target.value };
                            updateField('plans', next);
                          }}
                          className={inputCls}
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className={labelCls}>Monthly (ETB)</label>
                          <input
                            type="number"
                            min={0}
                            value={plan.monthlyEtb}
                            onChange={(e) => {
                              const next = [...config.plans];
                              next[idx] = { ...plan, monthlyEtb: Number(e.target.value) || 0 };
                              updateField('plans', next);
                            }}
                            className={inputCls}
                          />
                        </div>
                        <div>
                          <label className={labelCls}>Monthly (USD)</label>
                          <input
                            type="number"
                            min={0}
                            value={plan.monthlyUsd}
                            onChange={(e) => {
                              const next = [...config.plans];
                              next[idx] = { ...plan, monthlyUsd: Number(e.target.value) || 0 };
                              updateField('plans', next);
                            }}
                            className={inputCls}
                          />
                        </div>
                      </div>

                      <div>
                        <label className={labelCls}>Limits Summary</label>
                        <input
                          type="text"
                          value={plan.limits}
                          onChange={(e) => {
                            const next = [...config.plans];
                            next[idx] = { ...plan, limits: e.target.value };
                            updateField('plans', next);
                          }}
                          className={inputCls}
                        />
                      </div>

                      <div>
                        <label className={labelCls}>Features (one per line)</label>
                        <textarea
                          rows={5}
                          value={plan.features.join('\n')}
                          onChange={(e) => {
                            const next = [...config.plans];
                            next[idx] = {
                              ...plan,
                              features: e.target.value.split('\n').map((s) => s.trim()).filter(Boolean),
                            };
                            updateField('plans', next);
                          }}
                          className={inputCls}
                        />
                      </div>

                      <div>
                        <label className={labelCls}>Button Label</label>
                        <input
                          type="text"
                          value={plan.ctaLabel || ''}
                          placeholder={`Subscribe to ${plan.name}`}
                          onChange={(e) => {
                            const next = [...config.plans];
                            next[idx] = { ...plan, ctaLabel: e.target.value || undefined };
                            updateField('plans', next);
                          }}
                          className={inputCls}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {section === 'contact' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-6 space-y-4">
                  <h3 className="font-semibold text-slate-900 dark:text-white border-b border-slate-200 dark:border-slate-700 pb-2">
                    Contact &amp; Onboarding Details
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className={labelCls}>Section Eyebrow</label>
                      <input
                        type="text"
                        value={config.contactEyebrow}
                        onChange={(e) => updateField('contactEyebrow', e.target.value)}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Contact Email</label>
                      <input
                        type="email"
                        value={config.contactEmail}
                        onChange={(e) => updateField('contactEmail', e.target.value)}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Contact Phone</label>
                      <input
                        type="text"
                        value={config.contactPhone}
                        onChange={(e) => updateField('contactPhone', e.target.value)}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Office Address</label>
                      <input
                        type="text"
                        value={config.contactAddress}
                        onChange={(e) => updateField('contactAddress', e.target.value)}
                        className={inputCls}
                      />
                    </div>
                  </div>
                  <div>
                    <label className={labelCls}>Contact Heading</label>
                    <input
                      type="text"
                      value={config.contactTitle}
                      onChange={(e) => updateField('contactTitle', e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Contact Description</label>
                    <textarea
                      rows={3}
                      value={config.contactDescription}
                      onChange={(e) => updateField('contactDescription', e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>SLA / Guarantee Note</label>
                    <input
                      type="text"
                      value={config.slaNote}
                      onChange={(e) => updateField('slaNote', e.target.value)}
                      className={inputCls}
                    />
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-6 space-y-4">
                  <h3 className="font-semibold text-slate-900 dark:text-white border-b border-slate-200 dark:border-slate-700 pb-2">
                    Subscription Form &amp; Footer
                  </h3>
                  <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.subscribeEnabled}
                      onChange={(e) => updateField('subscribeEnabled', e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Enable public subscription request form on www.{BASE_DOMAIN}
                  </label>
                  <div>
                    <label className={labelCls}>Form Title</label>
                    <input
                      type="text"
                      value={config.formTitle}
                      onChange={(e) => updateField('formTitle', e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Submit Button Label</label>
                    <input
                      type="text"
                      value={config.submitButtonLabel}
                      onChange={(e) => updateField('submitButtonLabel', e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Footer Subtitle</label>
                    <input
                      type="text"
                      value={config.footerText}
                      onChange={(e) => updateField('footerText', e.target.value)}
                      className={inputCls}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        )
      )}

      {/* Sub-tab 2: Subscription Leads */}
      {subTab === 'leads' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {['All', ...LEAD_STAGES].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStageFilter(st)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    stageFilter === st
                      ? 'bg-indigo-600 text-white'
                      : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={loadLeads}
              disabled={loadingLeads}
              className="px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5"
            >
              <RotateCcw size={14} /> Refresh
            </button>
          </div>

          {loadingLeads ? (
            <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-10 text-center text-slate-500 flex items-center justify-center gap-2">
              <Loader2 size={18} className="animate-spin" /> Loading subscription leads...
            </div>
          ) : filteredLeads.length === 0 ? (
            <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-10 text-center text-slate-500 dark:text-slate-400">
              No subscription inquiries found{stageFilter !== 'All' ? ` in stage "${stageFilter}"` : ''}.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredLeads.map((lead) => (
                <div
                  key={lead.id}
                  className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900 dark:text-white">
                        {lead.company || lead.lead_name}
                      </span>
                      <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${stageBadgeCls(lead.stage)}`}>
                        {lead.stage}
                      </span>
                      {lead.lead_number && (
                        <span className="text-xs font-mono text-slate-400">{lead.lead_number}</span>
                      )}
                      <span className="text-xs text-slate-400">
                        {fmtDateTime(lead.created_at)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
                      {lead.contact_person && <span>Contact: <strong>{lead.contact_person}</strong></span>}
                      {lead.contact_email && (
                        <a href={`mailto:${lead.contact_email}`} className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 hover:underline">
                          <Mail size={12} /> {lead.contact_email}
                        </a>
                      )}
                      {lead.contact_phone && (
                        <a href={`tel:${lead.contact_phone}`} className="inline-flex items-center gap-1 hover:underline">
                          <Phone size={12} /> {lead.contact_phone}
                        </a>
                      )}
                    </div>
                    {lead.notes && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/50 px-3 py-2 rounded-lg">
                        {lead.notes}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      value={lead.stage}
                      onChange={(e) => handleUpdateLead(lead.id, { stage: e.target.value })}
                      className="px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-900 dark:text-white"
                    >
                      {LEAD_STAGES.map((st) => (
                        <option key={st} value={st}>{st}</option>
                      ))}
                    </select>
                    <select
                      value={lead.priority}
                      onChange={(e) => handleUpdateLead(lead.id, { priority: e.target.value })}
                      className="px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-900 dark:text-white"
                    >
                      {LEAD_PRIORITIES.map((pr) => (
                        <option key={pr} value={pr}>{pr}</option>
                      ))}
                    </select>
                    {lead.stage !== 'Won' && (
                      <button
                        type="button"
                        onClick={() => openProvisionModal(lead)}
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5"
                      >
                        <Building2 size={13} /> Provision Tenant
                      </button>
                    )}
                    {lead.stage === 'Won' && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400 px-2">
                        <CheckCircle2 size={14} /> Provisioned
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteLead(lead.id)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg"
                      title="Delete lead"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Provision Tenant Modal */}
      {provisionLead && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-slate-800 rounded-xl shadow-xl max-w-md w-full">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
              <h3 className="text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Building2 size={18} className="text-emerald-600" /> Provision Tenant Workspace
              </h3>
              <button onClick={() => setProvisionLead(null)} className="text-slate-400 hover:text-slate-600">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleProvision} className="p-6 space-y-4">
              {provError && (
                <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                  {provError}
                </div>
              )}
              <div>
                <label className={labelCls}>Tenant / Hotel Name *</label>
                <input
                  type="text"
                  required
                  value={provName}
                  onChange={(e) => setProvName(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Subdomain Code *</label>
                <div className="flex items-center border border-slate-300 dark:border-slate-600 rounded-lg overflow-hidden bg-white dark:bg-slate-700">
                  <input
                    type="text"
                    required
                    value={provCode}
                    onChange={(e) => setProvCode(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                    placeholder="yourhotel"
                    className="flex-1 px-3 py-2 bg-transparent text-sm text-slate-900 dark:text-white focus:outline-none"
                  />
                  <span className="px-3 py-2 text-xs font-mono text-slate-500 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border-l border-slate-300 dark:border-slate-600">
                    .{BASE_DOMAIN}
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Contact Email</label>
                  <input
                    type="email"
                    value={provEmail}
                    onChange={(e) => setProvEmail(e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Contact Phone</label>
                  <input
                    type="text"
                    value={provPhone}
                    onChange={(e) => setProvPhone(e.target.value)}
                    className={inputCls}
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setProvisionLead(null)}
                  className="px-4 py-2 text-sm border border-slate-300 dark:border-slate-600 rounded-lg text-slate-700 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={provisioning}
                  className="px-4 py-2 text-sm font-medium bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg flex items-center gap-1.5 disabled:opacity-50"
                >
                  {provisioning && <Loader2 size={14} className="animate-spin" />}
                  Create Tenant &amp; Mark Won
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
