import React, { useEffect, useState } from 'react';
import {
  Save,
  RotateCcw,
  Plus,
  Trash2,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
  Phone,
  Wrench,
  Sliders,
  Pencil,
  X,
} from 'lucide-react';
import { adminAuthHeaders } from '../shared/ResourceManager';
import {
  DEFAULT_GUEST_PORTAL_CONFIG,
  mergeGuestPortalConfig,
  type GuestPortalConfig,
} from '../../../config/guestPortalConfig';

type SubSection = 'faqs' | 'emergency' | 'requests' | 'options';

interface GuestFaqRow {
  id: string;
  property_id?: string | null;
  category: string;
  question: string;
  answer: string;
  sort_order: number;
  is_active: boolean;
}

const inputCls =
  'w-full px-3 py-2 text-sm border border-gray-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-gray-900 dark:text-white outline-none focus:ring-1 focus:ring-[var(--color-accent-operations)]';
const labelCls = 'text-xs font-medium text-gray-600 dark:text-gray-400 block mb-1';

const HK_ICON_OPTIONS = ['sparkles', 'bed'];
const MAINT_ICON_OPTIONS = ['thermometer', 'tv', 'lightbulb', 'droplets', 'wifi', 'lock', 'zap', 'armchair', 'wrench'];

export const GuestPortalConfigManager: React.FC = () => {
  const [section, setSection] = useState<SubSection>('faqs');
  const [config, setConfig] = useState<GuestPortalConfig>(DEFAULT_GUEST_PORTAL_CONFIG);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; msg: string } | null>(null);

  // FAQs state
  const [faqs, setFaqs] = useState<GuestFaqRow[]>([]);
  const [loadingFaqs, setLoadingFaqs] = useState(true);
  const [faqModal, setFaqModal] = useState<Partial<GuestFaqRow> | null>(null);
  const [savingFaq, setSavingFaq] = useState(false);

  const showToast = (kind: 'success' | 'error', msg: string) => {
    setToast({ kind, msg });
    setTimeout(() => setToast(null), 3500);
  };

  const loadConfig = async () => {
    setLoadingConfig(true);
    try {
      const res = await fetch('/api/admin/guest-portal/config', {
        headers: adminAuthHeaders(),
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setConfig(mergeGuestPortalConfig(data.config));
    } catch (e: any) {
      showToast('error', e?.message || 'Failed to load guest portal config');
    } finally {
      setLoadingConfig(false);
    }
  };

  const loadFaqs = async () => {
    setLoadingFaqs(true);
    try {
      const res = await fetch('/api/admin/guest-portal/faqs', {
        headers: adminAuthHeaders(),
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setFaqs(Array.isArray(data.faqs) ? data.faqs : []);
    } catch (e: any) {
      showToast('error', e?.message || 'Failed to load FAQs');
    } finally {
      setLoadingFaqs(false);
    }
  };

  useEffect(() => {
    loadConfig();
    loadFaqs();
  }, []);

  const saveConfig = async (nextConfig = config) => {
    setSavingConfig(true);
    try {
      const res = await fetch('/api/admin/guest-portal/config', {
        method: 'PUT',
        headers: adminAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify({ config: nextConfig }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setConfig(mergeGuestPortalConfig(data.config));
      showToast('success', 'Guest portal configuration saved');
    } catch (e: any) {
      showToast('error', e?.message || 'Failed to save configuration');
    } finally {
      setSavingConfig(false);
    }
  };

  const saveFaq = async () => {
    if (!faqModal?.question?.trim() || !faqModal?.answer?.trim()) {
      showToast('error', 'Question and answer are required');
      return;
    }
    setSavingFaq(true);
    try {
      const isEdit = Boolean(faqModal.id);
      const url = isEdit
        ? `/api/admin/guest-portal/faqs/${encodeURIComponent(faqModal.id!)}`
        : '/api/admin/guest-portal/faqs';
      const res = await fetch(url, {
        method: isEdit ? 'PATCH' : 'POST',
        headers: adminAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          category: faqModal.category || 'General',
          question: faqModal.question.trim(),
          answer: faqModal.answer.trim(),
          sort_order: Number(faqModal.sort_order) || 0,
          is_active: faqModal.is_active !== false,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setFaqModal(null);
      await loadFaqs();
      showToast('success', isEdit ? 'FAQ updated' : 'FAQ created');
    } catch (e: any) {
      showToast('error', e?.message || 'Failed to save FAQ');
    } finally {
      setSavingFaq(false);
    }
  };

  const deleteFaq = async (id: string) => {
    if (!confirm('Delete this FAQ?')) return;
    try {
      const res = await fetch(`/api/admin/guest-portal/faqs/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: adminAuthHeaders(),
        credentials: 'include',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setFaqs(prev => prev.filter(f => f.id !== id));
      showToast('success', 'FAQ deleted');
    } catch (e: any) {
      showToast('error', e?.message || 'Failed to delete FAQ');
    }
  };

  const toggleFaqActive = async (faq: GuestFaqRow) => {
    try {
      const res = await fetch(`/api/admin/guest-portal/faqs/${encodeURIComponent(faq.id)}`, {
        method: 'PATCH',
        headers: adminAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify({ is_active: !faq.is_active }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setFaqs(prev => prev.map(f => (f.id === faq.id ? { ...f, is_active: !f.is_active } : f)));
    } catch (e: any) {
      showToast('error', e?.message || 'Failed to update FAQ');
    }
  };

  // String-list editor helper (comma/newline or chip add)
  const renderStringListEditor = (
    title: string,
    items: string[],
    onChange: (next: string[]) => void,
    placeholder: string
  ) => (
    <div className="bg-white dark:bg-slate-900/40 rounded-xl border border-gray-200 dark:border-slate-700 p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h4 className="font-semibold text-sm text-gray-900 dark:text-white">{title}</h4>
        <button
          type="button"
          onClick={() => onChange([...items, ''])}
          className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
        >
          <Plus size={14} /> Add
        </button>
      </div>
      <div className="space-y-2">
        {items.map((val, idx) => (
          <div key={idx} className="flex items-center gap-2">
            <input
              type="text"
              value={val}
              placeholder={placeholder}
              onChange={(e) => {
                const next = [...items];
                next[idx] = e.target.value;
                onChange(next);
              }}
              className={inputCls}
            />
            <button
              type="button"
              onClick={() => onChange(items.filter((_, i) => i !== idx))}
              className="p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
            >
              <Trash2 size={15} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {toast && (
        <div
          className={`flex items-center gap-2 px-4 py-3 rounded-xl text-sm font-medium border ${
            toast.kind === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
              : 'bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800'
          }`}
        >
          {toast.kind === 'success' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
          {toast.msg}
        </div>
      )}

      {/* Sub-navigation + Save bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-800 p-3 rounded-xl border border-gray-200 dark:border-slate-700">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'faqs' as const, label: 'Help FAQs', icon: <HelpCircle size={14} /> },
            { id: 'emergency' as const, label: 'Emergency Contacts', icon: <Phone size={14} /> },
            { id: 'requests' as const, label: 'Request Categories', icon: <Wrench size={14} /> },
            { id: 'options' as const, label: 'Preferences & Payments', icon: <Sliders size={14} /> },
          ].map(t => (
            <button
              key={t.id}
              onClick={() => setSection(t.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition ${
                section === t.id
                  ? 'bg-indigo-600 text-white'
                  : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-700'
              }`}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>
        {section !== 'faqs' && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfig(DEFAULT_GUEST_PORTAL_CONFIG)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-200 dark:border-slate-600 text-xs font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-700"
            >
              <RotateCcw size={14} />
              Reset Defaults
            </button>
            <button
              type="button"
              onClick={() => saveConfig()}
              disabled={savingConfig || loadingConfig}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700 disabled:opacity-50"
            >
              {savingConfig ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              Save Changes
            </button>
          </div>
        )}
      </div>

      {/* Section 1: FAQs */}
      {section === 'faqs' && (
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 p-4 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-semibold text-gray-900 dark:text-white">Guest Portal Help Center FAQs</h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Manage questions and answers displayed in the Guest Portal Help Center.
              </p>
            </div>
            <button
              onClick={() => setFaqModal({ category: 'General', question: '', answer: '', sort_order: faqs.length, is_active: true })}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700"
            >
              <Plus size={14} /> Add FAQ
            </button>
          </div>

          {loadingFaqs ? (
            <div className="py-10 flex items-center justify-center text-gray-400">
              <Loader2 size={20} className="animate-spin mr-2" /> Loading FAQs…
            </div>
          ) : faqs.length === 0 ? (
            <p className="py-8 text-center text-sm text-gray-500 dark:text-gray-400">
              No FAQs configured yet. Click "Add FAQ" to create one.
            </p>
          ) : (
            <div className="space-y-2">
              {faqs.map((faq) => (
                <div
                  key={faq.id}
                  className="flex flex-wrap items-start justify-between gap-3 p-3.5 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-900/30"
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300">
                        {faq.category}
                      </span>
                      <span className="text-[11px] text-gray-400">Order: {faq.sort_order}</span>
                      {!faq.is_active && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] bg-gray-200 text-gray-600 dark:bg-slate-700 dark:text-gray-400">
                          Hidden
                        </span>
                      )}
                    </div>
                    <div className="font-medium text-sm text-gray-900 dark:text-white">{faq.question}</div>
                    <div className="text-xs text-gray-600 dark:text-gray-400 mt-1 line-clamp-2">{faq.answer}</div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => toggleFaqActive(faq)}
                      className="px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-slate-600 text-xs text-gray-700 dark:text-gray-300 hover:bg-white dark:hover:bg-slate-700"
                    >
                      {faq.is_active ? 'Hide' : 'Show'}
                    </button>
                    <button
                      onClick={() => setFaqModal(faq)}
                      className="p-2 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-lg"
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      onClick={() => deleteFaq(faq.id)}
                      className="p-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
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

      {/* Section 2: Emergency Contacts */}
      {section === 'emergency' && (
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 p-4 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-semibold text-gray-900 dark:text-white">Emergency & Quick-Dial Directory</h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Shown in Guest Portal → My Stay and Help Center.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                setConfig({
                  ...config,
                  emergencyDirectory: [
                    ...config.emergencyDirectory,
                    { id: `emg-${Date.now()}`, name: '', phone: '', description: '' },
                  ],
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700"
            >
              <Plus size={14} /> Add Contact
            </button>
          </div>
          <div className="space-y-3">
            {config.emergencyDirectory.map((c, idx) => (
              <div key={c.id || idx} className="grid grid-cols-1 sm:grid-cols-4 gap-3 p-3 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-900/30 items-end">
                <div>
                  <label className={labelCls}>Name</label>
                  <input
                    type="text"
                    value={c.name}
                    placeholder="e.g. Security"
                    onChange={(e) => {
                      const next = [...config.emergencyDirectory];
                      next[idx] = { ...c, name: e.target.value };
                      setConfig({ ...config, emergencyDirectory: next });
                    }}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Extension / Phone</label>
                  <input
                    type="text"
                    value={c.phone}
                    placeholder="e.g. 911"
                    onChange={(e) => {
                      const next = [...config.emergencyDirectory];
                      next[idx] = { ...c, phone: e.target.value };
                      setConfig({ ...config, emergencyDirectory: next });
                    }}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Description</label>
                  <input
                    type="text"
                    value={c.description}
                    placeholder="24/7 emergency desk"
                    onChange={(e) => {
                      const next = [...config.emergencyDirectory];
                      next[idx] = { ...c, description: e.target.value };
                      setConfig({ ...config, emergencyDirectory: next });
                    }}
                    className={inputCls}
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      setConfig({
                        ...config,
                        emergencyDirectory: config.emergencyDirectory.filter((_, i) => i !== idx),
                      })
                    }
                    className="p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Section 3: Housekeeping & Maintenance Request Categories */}
      {section === 'requests' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Housekeeping Types */}
          <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="font-semibold text-sm text-gray-900 dark:text-white">Housekeeping Request Types</h4>
              <button
                type="button"
                onClick={() =>
                  setConfig({
                    ...config,
                    housekeepingTypes: [...config.housekeepingTypes, { id: `hk-${Date.now()}`, name: '', iconKey: 'sparkles' }],
                  })
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
              >
                <Plus size={14} /> Add
              </button>
            </div>
            <div className="space-y-2">
              {config.housekeepingTypes.map((item, idx) => (
                <div key={item.id || idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={item.name}
                    placeholder="e.g. Extra Towels"
                    onChange={(e) => {
                      const next = [...config.housekeepingTypes];
                      next[idx] = { ...item, name: e.target.value };
                      setConfig({ ...config, housekeepingTypes: next });
                    }}
                    className={inputCls}
                  />
                  <select
                    value={item.iconKey}
                    onChange={(e) => {
                      const next = [...config.housekeepingTypes];
                      next[idx] = { ...item, iconKey: e.target.value };
                      setConfig({ ...config, housekeepingTypes: next });
                    }}
                    className="px-2.5 py-2 text-sm border border-gray-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-gray-900 dark:text-white"
                  >
                    {HK_ICON_OPTIONS.map(k => (
                      <option key={k} value={k}>{k}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      setConfig({ ...config, housekeepingTypes: config.housekeepingTypes.filter((_, i) => i !== idx) })
                    }
                    className="p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Maintenance Issue Types */}
          <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="font-semibold text-sm text-gray-900 dark:text-white">Maintenance Issue Types</h4>
              <button
                type="button"
                onClick={() =>
                  setConfig({
                    ...config,
                    maintenanceTypes: [...config.maintenanceTypes, { id: `maint-${Date.now()}`, name: '', iconKey: 'wrench' }],
                  })
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
              >
                <Plus size={14} /> Add
              </button>
            </div>
            <div className="space-y-2">
              {config.maintenanceTypes.map((item, idx) => (
                <div key={item.id || idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={item.name}
                    placeholder="e.g. Air Conditioning"
                    onChange={(e) => {
                      const next = [...config.maintenanceTypes];
                      next[idx] = { ...item, name: e.target.value };
                      setConfig({ ...config, maintenanceTypes: next });
                    }}
                    className={inputCls}
                  />
                  <select
                    value={item.iconKey}
                    onChange={(e) => {
                      const next = [...config.maintenanceTypes];
                      next[idx] = { ...item, iconKey: e.target.value };
                      setConfig({ ...config, maintenanceTypes: next });
                    }}
                    className="px-2.5 py-2 text-sm border border-gray-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-gray-900 dark:text-white"
                  >
                    {MAINT_ICON_OPTIONS.map(k => (
                      <option key={k} value={k}>{k}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      setConfig({ ...config, maintenanceTypes: config.maintenanceTypes.filter((_, i) => i !== idx) })
                    }
                    className="p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Section 4: Preferences, Payment Methods, Feedback Categories & Branding Copy */}
      {section === 'options' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 p-4">
            <label className={labelCls}>Home Dashboard Welcome Subtitle</label>
            <input
              type="text"
              value={config.welcomeSubtitle}
              onChange={(e) => setConfig({ ...config, welcomeSubtitle: e.target.value })}
              placeholder="Your home away from home"
              className={inputCls}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {renderStringListEditor(
              'Dietary Options (Profile)',
              config.dietaryOptions,
              (next) => setConfig({ ...config, dietaryOptions: next }),
              'e.g. Vegan'
            )}
            {renderStringListEditor(
              'Allergy Options (Profile)',
              config.allergyOptions,
              (next) => setConfig({ ...config, allergyOptions: next }),
              'e.g. Peanuts'
            )}
            {renderStringListEditor(
              'Accessibility Options (Profile)',
              config.accessibilityOptions,
              (next) => setConfig({ ...config, accessibilityOptions: next }),
              'e.g. Wheelchair Access'
            )}
            {renderStringListEditor(
              'Billing Payment Methods',
              config.paymentMethods,
              (next) => setConfig({ ...config, paymentMethods: next }),
              'e.g. Mobile Money'
            )}
          </div>

          {/* Wallet Method Types & Feedback Categories */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white dark:bg-slate-900/40 rounded-xl border border-gray-200 dark:border-slate-700 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-semibold text-sm text-gray-900 dark:text-white">Wallet Payment Types</h4>
                <button
                  type="button"
                  onClick={() =>
                    setConfig({
                      ...config,
                      walletMethodTypes: [...config.walletMethodTypes, { value: '', label: '' }],
                    })
                  }
                  className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  <Plus size={14} /> Add
                </button>
              </div>
              <div className="space-y-2">
                {config.walletMethodTypes.map((w, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={w.value}
                      placeholder="Key (e.g. MobileWallet)"
                      onChange={(e) => {
                        const next = [...config.walletMethodTypes];
                        next[idx] = { ...w, value: e.target.value };
                        setConfig({ ...config, walletMethodTypes: next });
                      }}
                      className={inputCls}
                    />
                    <input
                      type="text"
                      value={w.label}
                      placeholder="Display Label"
                      onChange={(e) => {
                        const next = [...config.walletMethodTypes];
                        next[idx] = { ...w, label: e.target.value };
                        setConfig({ ...config, walletMethodTypes: next });
                      }}
                      className={inputCls}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setConfig({ ...config, walletMethodTypes: config.walletMethodTypes.filter((_, i) => i !== idx) })
                      }
                      className="p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900/40 rounded-xl border border-gray-200 dark:border-slate-700 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-semibold text-sm text-gray-900 dark:text-white">Feedback Categories</h4>
                <button
                  type="button"
                  onClick={() =>
                    setConfig({
                      ...config,
                      feedbackCategories: [...config.feedbackCategories, { id: '', name: '' }],
                    })
                  }
                  className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  <Plus size={14} /> Add
                </button>
              </div>
              <div className="space-y-2">
                {config.feedbackCategories.map((f, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={f.id}
                      placeholder="Category ID (e.g. Stay)"
                      onChange={(e) => {
                        const next = [...config.feedbackCategories];
                        next[idx] = { ...f, id: e.target.value };
                        setConfig({ ...config, feedbackCategories: next });
                      }}
                      className={inputCls}
                    />
                    <input
                      type="text"
                      value={f.name}
                      placeholder="Display Name"
                      onChange={(e) => {
                        const next = [...config.feedbackCategories];
                        next[idx] = { ...f, name: e.target.value };
                        setConfig({ ...config, feedbackCategories: next });
                      }}
                      className={inputCls}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setConfig({ ...config, feedbackCategories: config.feedbackCategories.filter((_, i) => i !== idx) })
                      }
                      className="p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* FAQ Add/Edit Modal */}
      {faqModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl p-6 max-w-lg w-full space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                {faqModal.id ? 'Edit FAQ' : 'Add FAQ'}
              </h3>
              <button onClick={() => setFaqModal(null)} className="text-gray-400 hover:text-gray-600">
                <X size={18} />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Category</label>
                <input
                  type="text"
                  value={faqModal.category || ''}
                  onChange={(e) => setFaqModal({ ...faqModal, category: e.target.value })}
                  placeholder="General, Check-in, Dining..."
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Sort Order</label>
                <input
                  type="number"
                  value={faqModal.sort_order ?? 0}
                  onChange={(e) => setFaqModal({ ...faqModal, sort_order: parseInt(e.target.value, 10) || 0 })}
                  className={inputCls}
                />
              </div>
            </div>
            <div>
              <label className={labelCls}>Question</label>
              <input
                type="text"
                value={faqModal.question || ''}
                onChange={(e) => setFaqModal({ ...faqModal, question: e.target.value })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Answer</label>
              <textarea
                rows={4}
                value={faqModal.answer || ''}
                onChange={(e) => setFaqModal({ ...faqModal, answer: e.target.value })}
                className={inputCls}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setFaqModal(null)}
                className="px-4 py-2 rounded-xl border border-gray-200 dark:border-slate-600 text-xs font-medium text-gray-700 dark:text-gray-300"
              >
                Cancel
              </button>
              <button
                onClick={saveFaq}
                disabled={savingFaq}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700 disabled:opacity-50"
              >
                {savingFaq ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                Save FAQ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default GuestPortalConfigManager;
