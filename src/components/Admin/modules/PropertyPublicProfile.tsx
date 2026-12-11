/**
 * PropertyPublicProfile — Public-facing property profile editor (Admin portal).
 *
 * Live DB-integrated: reads and writes to properties table (metadata, address, contact fields).
 * Uses the shared UI system from Front Office for consistency with F&B, HK, and Engineering.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Globe, Save, ExternalLink, Image as ImageIcon, Building2, Loader2, CheckCircle2, AlertTriangle, Phone, Mail, MapPin, Star, RefreshCw, Upload, LayoutTemplate, RotateCcw } from 'lucide-react';
import StatCard from '../../FrontOffice/StatCard';
import { PageHeader, SectionCard, Badge } from '../../FrontOffice/ui';
import { card, button } from '../../FrontOffice/brandTheme';
import { adminAuthHeaders } from '../shared/ResourceManager';
import { asArray, asObject, toText, nullableText, toTextArray, num } from '../shared/apiSafety';
import { PUBLIC_TAB_HERO_DEFAULTS, sanitizeTabHeroes, type PublicTabHeroKey, type TabHeroConfig, type TabHeroesMap } from '../../../config/publicTabHeroes';
import { normalizePublicImageUrl } from '../../../utils/imageUrl';

interface PropertyRow {
  id: string;
  property_name: string;
  property_code: string;
  property_type: string | null;
  star_rating: number | null;
  contact_email: string | null;
  contact_phone: string | null;
  address: { street?: string; city?: string; country?: string } | null;
  metadata: { description?: string; imageUrl?: string; amenities?: string[]; facilities?: string[]; website?: string } | null;
}

interface Draft {
  description: string;
  imageUrl: string;
  amenities: string;
  facilities: string;
  website: string;
  contact_phone: string;
  contact_email: string;
  star_rating: string;
  street: string;
  city: string;
  country: string;
}

const toDraft = (p: PropertyRow): Draft => ({
  description: p.metadata?.description || '',
  imageUrl: p.metadata?.imageUrl || '',
  amenities: (p.metadata?.amenities || []).join(', '),
  facilities: (p.metadata?.facilities || []).join(', '),
  website: p.metadata?.website || '',
  contact_phone: p.contact_phone || '',
  contact_email: p.contact_email || '',
  star_rating: p.star_rating ? String(p.star_rating) : '',
  street: p.address?.street || '',
  city: p.address?.city || '',
  country: p.address?.country || '',
});

const splitList = (v: string) => Array.from(new Set(v.split(',').map(s => s.trim()).filter(Boolean)));
const authHeaders = adminAuthHeaders;

const normalizeProperty = (p: any, i: number): PropertyRow => {
  const o = asObject(p);
  const meta = asObject(o.metadata);
  const addr = asObject(o.address);
  const star = num(o.star_rating ?? o.starRating, NaN);
  return {
    ...o,
    id: toText(o.id) || `prop-${i}`,
    property_name: toText(o.property_name ?? o.name ?? o.propertyName),
    property_code: toText(o.property_code ?? o.code),
    property_type: nullableText(o.property_type ?? o.type),
    star_rating: Number.isFinite(star) ? Math.min(5, Math.max(0, Math.round(star))) : null,
    contact_email: nullableText(o.contact_email ?? o.contactEmail ?? o.email),
    contact_phone: nullableText(o.contact_phone ?? o.contactPhone ?? o.phone),
    address: Object.keys(addr).length
      ? { street: toText(addr.street), city: toText(addr.city), country: toText(addr.country) }
      : null,
    metadata: Object.keys(meta).length ? ({
      description: toText(meta.description),
      imageUrl: toText(meta.imageUrl ?? meta.image_url ?? meta.photo ?? meta.photoUrl),
      amenities: toTextArray(meta.amenities),
      facilities: toTextArray(meta.facilities),
      website: toText(meta.website),
    } as PropertyRow['metadata']) : null,
  } as PropertyRow;
};

const normalizePublicPage = (s: any): PublicPageDraft => {
  const o = asObject(s);
  const out: PublicPageDraft = { ...EMPTY_PUBLIC_PAGE, tabHeroes: {} };
  (Object.keys(EMPTY_PUBLIC_PAGE) as (keyof PublicPageDraft)[]).forEach(k => {
    if (k === 'tabHeroes') return;
    const v = o[k];
    (out as any)[k] = v == null ? EMPTY_PUBLIC_PAGE[k] : toText(v);
  });
  out.tabHeroes = sanitizeTabHeroes(o.tabHeroes);
  return out;
};

const inputCls = 'w-full bg-slate-50 dark:bg-slate-950 border border-gray-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[var(--color-accent-operations)]';
const labelCls = 'text-xs font-medium text-gray-600 dark:text-gray-400 block mb-1.5';

const Field: React.FC<{ label: string; className?: string; children: React.ReactNode }> = ({ label, className, children }) => (
  <div className={className}><label className={labelCls}>{label}</label>{children}</div>
);

interface PublicPageDraft {
  heroImageUrl: string;
  hotelLogo: string;
  publicFavicon: string;
  customHotelName: string;
  customHotelAddress: string;
  publicTagline: string;
  contactPhone: string;
  contactEmail: string;
  bookingHeroTitle: string;
  bookingHeroDescription: string;
  bookingHeaderSubtitle: string;
  bookingTerms: string;
  tabHeroes: TabHeroesMap;
}

const EMPTY_PUBLIC_PAGE: PublicPageDraft = {
  heroImageUrl: '',
  hotelLogo: '',
  publicFavicon: '',
  customHotelName: '',
  customHotelAddress: '',
  publicTagline: '',
  contactPhone: '',
  contactEmail: '',
  bookingHeroTitle: 'Find your perfect stay',
  bookingHeroDescription: '',
  bookingHeaderSubtitle: 'Direct Reservations',
  bookingTerms: '',
  tabHeroes: {},
};

const IMAGE_VALUE_RE = /^(https?:\/\/|data:image\/[a-zA-Z0-9.+-]+;base64,)/i;

const PropertyPublicProfile: React.FC<{ embedded?: boolean }> = ({ embedded }) => {
  const [pageInitial, setPageInitial] = useState<PublicPageDraft>(EMPTY_PUBLIC_PAGE);
  const [pageDraft, setPageDraft] = useState<PublicPageDraft>(EMPTY_PUBLIC_PAGE);
  const [selectedHeroTab, setSelectedHeroTab] = useState<PublicTabHeroKey>('home');
  const [tenantInfo, setTenantInfo] = useState<{ id: string; name: string; code: string } | null>(null);
  const [savingPage, setSavingPage] = useState(false);

  const [properties, setProperties] = useState<PropertyRow[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/sales/public-page', { credentials: 'include', headers: authHeaders() });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(toText(asObject(json).error) || 'Failed to load public page settings');
      const settings = asObject(json).settings;
      if (settings && typeof settings === 'object') {
        const nextPage = normalizePublicPage(settings);
        setPageInitial(nextPage);
        setPageDraft(nextPage);
      }
      const t = asObject(asObject(json).tenant);
      setTenantInfo((toText(t.id) || toText(t.name) || toText(t.code))
        ? { id: toText(t.id), name: toText(t.name ?? t.tenant_name ?? t.tenantName), code: toText(t.code ?? t.tenant_code ?? t.tenantCode) }
        : null);
      const list = asArray(asObject(json).properties ?? json).map(normalizeProperty);
      setProperties(list);
      setSelectedId(prev => prev || list[0]?.id || '');
    } catch (e: any) {
      setMessage({ type: 'error', text: e.message || 'Failed to load public page settings' });
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const setPageField = (k: keyof PublicPageDraft) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setPageDraft(p => ({ ...p, [k]: e.target.value }));

  const pageDirty = JSON.stringify(pageInitial) !== JSON.stringify(pageDraft);
  const activeTabMeta = useMemo(
    () => PUBLIC_TAB_HERO_DEFAULTS.find(t => t.key === selectedHeroTab) || PUBLIC_TAB_HERO_DEFAULTS[0],
    [selectedHeroTab]
  );
  const activeTabHero: TabHeroConfig = pageDraft.tabHeroes[selectedHeroTab] || {};
  const activeTabImage = activeTabHero.imageUrl || (selectedHeroTab === 'home' ? pageDraft.heroImageUrl : '');
  const activeTabImageOk = !activeTabImage || IMAGE_VALUE_RE.test(activeTabImage.trim());
  const allTabHeroesOk = Object.values(pageDraft.tabHeroes).every(
    h => !h?.imageUrl || IMAGE_VALUE_RE.test(h.imageUrl.trim())
  );
  const heroOk = (!pageDraft.heroImageUrl || IMAGE_VALUE_RE.test(pageDraft.heroImageUrl.trim())) && allTabHeroesOk;

  const setTabHeroField = (tab: PublicTabHeroKey, field: keyof TabHeroConfig, value: string) => {
    setPageDraft(p => {
      const nextTab: TabHeroConfig = { ...(p.tabHeroes[tab] || {}), [field]: value };
      if (!value.trim()) delete nextTab[field];
      const nextHeroes: TabHeroesMap = { ...p.tabHeroes };
      if (Object.keys(nextTab).length > 0) nextHeroes[tab] = nextTab;
      else delete nextHeroes[tab];
      return {
        ...p,
        ...(tab === 'home' && field === 'imageUrl' ? { heroImageUrl: value } : {}),
        tabHeroes: nextHeroes,
      };
    });
  };

  const resetTabHero = (tab: PublicTabHeroKey) => {
    setPageDraft(p => {
      const nextHeroes: TabHeroesMap = { ...p.tabHeroes };
      delete nextHeroes[tab];
      return {
        ...p,
        ...(tab === 'home' ? { heroImageUrl: '' } : {}),
        tabHeroes: nextHeroes,
      };
    });
  };

  const compressImageFile = (file: File, maxW: number, maxH: number, keepAlpha: boolean): Promise<string> =>
    new Promise((resolve, reject) => {
      const readRaw = () => {
        const reader = new FileReader();
        reader.onloadend = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Failed to read image')));
        reader.onerror = () => reject(new Error('Failed to read image'));
        reader.readAsDataURL(file);
      };
      if (file.type === 'image/svg+xml' || typeof document === 'undefined') {
        if (file.size > 1024 * 1024) return reject(new Error('SVG image must be smaller than 1 MB.'));
        return readRaw();
      }
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const scale = Math.min(1, maxW / img.width, maxH / img.height);
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            URL.revokeObjectURL(objectUrl);
            return readRaw();
          }
          ctx.drawImage(img, 0, 0, w, h);
          URL.revokeObjectURL(objectUrl);
          const mime = keepAlpha && (file.type === 'image/png' || file.type === 'image/webp') ? 'image/webp' : 'image/jpeg';
          let dataUrl = canvas.toDataURL(mime, 0.8);
          // Keep each image well under ~450KB so multi-image saves stay
          // below the 1MB proxy body limit.
          if (dataUrl.length > 600_000) {
            dataUrl = canvas.toDataURL('image/jpeg', 0.6);
          }
          if (dataUrl.length > 600_000) {
            const small = document.createElement('canvas');
            small.width = Math.max(1, Math.round(w / 2));
            small.height = Math.max(1, Math.round(h / 2));
            const sctx = small.getContext('2d');
            if (sctx) {
              sctx.drawImage(canvas, 0, 0, small.width, small.height);
              dataUrl = small.toDataURL('image/jpeg', 0.6);
            }
          }
          resolve(dataUrl);
        } catch {
          URL.revokeObjectURL(objectUrl);
          readRaw();
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Could not decode image file.'));
      };
      img.src = objectUrl;
    });

  const handleImageUpload = (field: 'tabHeroImage' | 'hotelLogo' | 'publicFavicon') => async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setMessage({ type: 'error', text: 'Image must be smaller than 10 MB (or paste an image URL instead).' });
      return;
    }
    try {
      const [maxW, maxH, keepAlpha] = field === 'publicFavicon'
        ? [128, 128, true]
        : field === 'hotelLogo'
          ? [512, 512, true]
          : [1600, 900, false];
      const compressed = await compressImageFile(file, maxW, maxH, keepAlpha);
      if (field === 'tabHeroImage') {
        setTabHeroField(selectedHeroTab, 'imageUrl', compressed);
      } else {
        setPageDraft(p => ({ ...p, [field]: compressed }));
      }
    } catch (err: any) {
      setMessage({ type: 'error', text: err?.message || 'Failed to process image' });
    }
  };

  const savePublicPage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!heroOk) {
      setMessage({ type: 'error', text: 'Hero image URL must start with http://, https://, or be an uploaded image' });
      return;
    }
    setSavingPage(true);
    setMessage(null);
    try {
      const payload: Record<string, any> = {};
      (Object.keys(EMPTY_PUBLIC_PAGE) as (keyof PublicPageDraft)[]).forEach(k => {
        if (k === 'tabHeroes') return;
        if (pageDraft[k] !== pageInitial[k]) payload[k] = pageDraft[k];
      });
      const tabHeroesDiff: Record<string, TabHeroConfig | null> = {};
      for (const tab of PUBLIC_TAB_HERO_DEFAULTS) {
        const cur = pageDraft.tabHeroes[tab.key];
        const prev = pageInitial.tabHeroes[tab.key];
        if (JSON.stringify(cur || null) !== JSON.stringify(prev || null)) {
          tabHeroesDiff[tab.key] = cur || null;
        }
      }
      if (Object.keys(tabHeroesDiff).length > 0) {
        payload.tabHeroes = tabHeroesDiff;
        payload.tabHeroesMode = 'merge';
      }

      // Rewrite cloud share links (Google Drive, Dropbox) to direct-display URLs
      for (const k of ['heroImageUrl', 'hotelLogo', 'publicFavicon'] as const) {
        if (typeof payload[k] === 'string') payload[k] = normalizePublicImageUrl(payload[k]);
      }
      if (payload.tabHeroes && typeof payload.tabHeroes === 'object') {
        for (const t of Object.keys(payload.tabHeroes as Record<string, any>)) {
          const th = (payload.tabHeroes as Record<string, any>)[t];
          if (th && typeof th.imageUrl === 'string') th.imageUrl = normalizePublicImageUrl(th.imageUrl);
        }
      }

      const res = await fetch('/api/sales/public-page', {
        method: 'PATCH',
        credentials: 'include',
        headers: authHeaders(),
        body: JSON.stringify(payload),
      });
      if (res.status === 413) {
        throw new Error('Image payload is too large for the server. Try a smaller image or paste an external image URL.');
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(toText(asObject(json).error) || 'Failed to save public page');
      const saved = normalizePublicPage(asObject(json).settings && typeof asObject(json).settings === 'object' ? asObject(json).settings : pageDraft);
      setPageInitial(saved);
      setPageDraft(saved);
      setMessage({ type: 'ok', text: 'Subdomain public page saved — changes are live on the public website.' });
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Failed to save public page' });
    } finally {
      setSavingPage(false);
    }
  };

  const selected = useMemo(() => properties.find(p => p.id === selectedId) || null, [properties, selectedId]);
  useEffect(() => { setDraft(selected ? toDraft(selected) : null); }, [selected]);

  const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft(d => (d ? { ...d, [k]: e.target.value } : d));
  const dirty = !!(selected && draft && JSON.stringify(toDraft(selected)) !== JSON.stringify(draft));
  const imageOk = !draft?.imageUrl || IMAGE_VALUE_RE.test(draft.imageUrl.trim());

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !draft) return;
    if (!imageOk) return setMessage({ type: 'error', text: 'Photo URL must start with http:// or https://' });
    setSaving(true);
    setMessage(null);
    try {
      const star = Number(draft.star_rating);
      const res = await fetch(`/api/sales/public-profile/properties/${selected.id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: authHeaders(),
        body: JSON.stringify({
          contact_phone: draft.contact_phone.trim() || null,
          contact_email: draft.contact_email.trim() || null,
          ...(star >= 1 && star <= 5 ? { star_rating: star } : {}),
          address: { street: draft.street.trim(), city: draft.city.trim(), country: draft.country.trim() },
          metadata: {
            description: draft.description.trim(),
            imageUrl: normalizePublicImageUrl(draft.imageUrl),
            amenities: splitList(draft.amenities),
            facilities: splitList(draft.facilities),
            website: draft.website.trim(),
          },
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(toText(asObject(json).error) || 'Failed to save');
      const respProp = asObject(asObject(json).property);
      setProperties(list => list.map(p => (p.id === selected.id ? normalizeProperty({ ...p, ...respProp, id: selected.id }, 0) : p)));
      setMessage({ type: 'ok', text: 'Saved — the public website updates within seconds.' });
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Failed to save' });
    } finally {
      setSaving(false);
    }
  };

  const withPreview = selected && (selected.metadata?.description || selected.metadata?.imageUrl || selected.metadata?.amenities?.length);
  const amenitiesList = selected?.metadata?.amenities || [];
  const facilitiesList = selected?.metadata?.facilities || [];

  const profileActions = (
    <>
      <button onClick={load} className={button.secondary}>
        <RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> Refresh
      </button>
      <a href="/public-portal?section=properties" target="_blank" rel="noreferrer" className={button.secondary}>
        <Globe size={16} /> View on website <ExternalLink size={12} />
      </a>
    </>
  );

  return (
    <div className="space-y-6 animate-fade-in">
      {embedded ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-gray-500 dark:text-gray-400">Manage public website photo, description, amenities, and contacts.</p>
          <div className="flex items-center gap-2 shrink-0">{profileActions}</div>
        </div>
      ) : (
        <PageHeader
          title="Subdomain Public Page & Profile"
          subtitle={tenantInfo ? `Manage public website hero, branding, and property profiles for ${tenantInfo.name} (${tenantInfo.code})` : 'Manage public website hero, branding, and property profiles.'}
          icon={Globe}
          actions={profileActions}
        />
      )}

      {message && (
        <div className={`p-4 border rounded-2xl ${message.type === 'ok' ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-100 dark:border-emerald-500/20' : 'bg-rose-50 dark:bg-rose-500/10 border-rose-100 dark:border-rose-500/20'}`}>
          <p className={`text-sm font-medium ${message.type === 'ok' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
            {message.type === 'ok' ? <CheckCircle2 size={16} className="inline mr-1.5" /> : <AlertTriangle size={16} className="inline mr-1.5" />}
            {message.text}
          </p>
        </div>
      )}

      <SectionCard
        title="Subdomain Public Page & Hero"
        subtitle={tenantInfo ? `Customize the public landing page for ${tenantInfo.code}` : 'Customize the public landing page, hero banner, branding, and contact details'}
        icon={LayoutTemplate}
        tone="accent"
        pad="lg"
        actions={
          <button
            type="button"
            disabled={!pageDirty || savingPage || !heroOk}
            onClick={savePublicPage}
            className={button.primary}
          >
            {savingPage ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            {savingPage ? 'Saving…' : 'Save Public Page'}
          </button>
        }
      >
        <form onSubmit={savePublicPage} className="space-y-6">
          {/* Per-tab Hero Selector */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <label className={labelCls + ' !mb-0'}>Public Page Tab Heroes ({PUBLIC_TAB_HERO_DEFAULTS.length} tabs)</label>
                <p className="text-xs text-gray-500 dark:text-gray-400">Select a tab on your subdomain public site to customize its hero banner, headline, eyebrow, and subtitle.</p>
              </div>
              <a
                href={activeTabMeta.sectionParam ? `/public-portal?section=${activeTabMeta.sectionParam}` : '/public-portal'}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1"
              >
                Preview {activeTabMeta.label} tab <ExternalLink size={12} />
              </a>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {PUBLIC_TAB_HERO_DEFAULTS.map(tab => {
                const isSelected = tab.key === selectedHeroTab;
                const hasCustom = Boolean(pageDraft.tabHeroes[tab.key]) || (tab.key === 'home' && Boolean(pageDraft.heroImageUrl));
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setSelectedHeroTab(tab.key)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-colors inline-flex items-center gap-1.5 border cursor-pointer ${
                      isSelected
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white shadow-sm'
                        : 'bg-slate-50 dark:bg-slate-900/60 text-slate-700 dark:text-slate-300 border-gray-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {hasCustom && (
                      <span
                        title="Custom hero configured"
                        className={`w-1.5 h-1.5 rounded-full ${isSelected ? 'bg-amber-400 dark:bg-emerald-600' : 'bg-emerald-500'}`}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Hero Image + Live Banner Preview for Selected Tab */}
          <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] gap-6 items-start">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className={labelCls + ' !mb-0'}>{activeTabMeta.label} — Hero Banner Preview</label>
                {(Boolean(pageDraft.tabHeroes[selectedHeroTab]) || (selectedHeroTab === 'home' && Boolean(pageDraft.heroImageUrl))) && (
                  <button
                    type="button"
                    onClick={() => resetTabHero(selectedHeroTab)}
                    className="text-xs text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw size={12} /> Reset tab to default
                  </button>
                )}
              </div>
              <div className="relative aspect-[16/9] rounded-2xl overflow-hidden bg-stone-900 border border-gray-200 dark:border-slate-700">
                <img
                  src={(activeTabImageOk && activeTabImage) || activeTabMeta.defaultImage}
                  alt={`${activeTabMeta.label} hero preview`}
                  className="absolute inset-0 w-full h-full object-cover opacity-80"
                  onError={e => { (e.currentTarget as HTMLImageElement).src = activeTabMeta.defaultImage; }}
                />
                <div className={`absolute inset-0 bg-gradient-to-br ${activeTabMeta.gradient} opacity-50 mix-blend-multiply`} />
                <div className="absolute inset-0 bg-gradient-to-t from-stone-950/85 via-stone-950/35 to-stone-950/20" />
                <div className="relative h-full flex flex-col justify-end p-5 text-white">
                  <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-amber-300 mb-1">
                    {activeTabHero.eyebrow || (selectedHeroTab === 'booking' ? (pageDraft.bookingHeaderSubtitle || activeTabMeta.defaultEyebrow) : activeTabMeta.defaultEyebrow)}
                  </span>
                  <h3 className="text-lg sm:text-xl font-bold leading-tight line-clamp-2">
                    {activeTabHero.title || (
                      selectedHeroTab === 'home'
                        ? (pageDraft.bookingHeroTitle && pageDraft.bookingHeroTitle !== 'Find your perfect stay'
                            ? pageDraft.bookingHeroTitle
                            : `Welcome to ${pageDraft.customHotelName || tenantInfo?.name || 'Our Hotel'}`)
                        : selectedHeroTab === 'booking'
                          ? (pageDraft.bookingHeroTitle || activeTabMeta.defaultTitle)
                          : activeTabMeta.defaultTitle
                    )}
                  </h3>
                  <p className="text-xs text-white/85 mt-1 line-clamp-2">
                    {activeTabHero.subtitle || (
                      selectedHeroTab === 'home'
                        ? (pageDraft.publicTagline || pageDraft.bookingHeroDescription || activeTabMeta.defaultSubtitle)
                        : selectedHeroTab === 'booking'
                          ? (pageDraft.bookingHeroDescription || activeTabMeta.defaultSubtitle)
                          : activeTabMeta.defaultSubtitle
                    )}
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label className={labelCls}>{activeTabMeta.label} Hero Image</label>
                <div className="flex items-center gap-2 mb-2">
                  <label className="px-3 py-1.5 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 rounded-lg text-xs font-medium cursor-pointer hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors inline-flex items-center gap-1.5">
                    <Upload size={13} /> Upload Hero Image
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handleImageUpload('tabHeroImage')}
                    />
                  </label>
                  {activeTabImage && (
                    <button
                      type="button"
                      onClick={() => setTabHeroField(selectedHeroTab, 'imageUrl', '')}
                      className="px-2.5 py-1.5 text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg transition-colors cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>
                <input
                  type="url"
                  value={activeTabImage.startsWith('data:') ? '' : activeTabImage}
                  onChange={e => setTabHeroField(selectedHeroTab, 'imageUrl', e.target.value)}
                  placeholder={activeTabImage.startsWith('data:') ? 'Uploaded hero image (paste URL to replace)' : 'https://... or leave blank for default'}
                  className={inputCls}
                />
                {!activeTabImageOk && <span className="text-xs text-rose-600 mt-1 block">Must start with http:// or https://</span>}
              </div>

              <Field label={`${activeTabMeta.label} Hero Headline`}>
                <input
                  value={activeTabHero.title || ''}
                  onChange={e => setTabHeroField(selectedHeroTab, 'title', e.target.value)}
                  placeholder={activeTabMeta.defaultTitle}
                  className={inputCls}
                />
              </Field>

              <Field label={`${activeTabMeta.label} Hero Eyebrow / Badge`}>
                <input
                  value={activeTabHero.eyebrow || ''}
                  onChange={e => setTabHeroField(selectedHeroTab, 'eyebrow', e.target.value)}
                  placeholder={activeTabMeta.defaultEyebrow}
                  className={inputCls}
                />
              </Field>

              <Field label={`${activeTabMeta.label} Hero Subtitle`}>
                <textarea
                  rows={2}
                  value={activeTabHero.subtitle || ''}
                  onChange={e => setTabHeroField(selectedHeroTab, 'subtitle', e.target.value)}
                  placeholder={activeTabMeta.defaultSubtitle}
                  className={inputCls}
                />
              </Field>
            </div>
          </div>

          {/* Public Copy, Identity & Contacts */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-gray-200 dark:border-slate-700">
            <Field label="Public Hotel / Brand Name">
              <input
                value={pageDraft.customHotelName}
                onChange={setPageField('customHotelName')}
                placeholder={tenantInfo?.name || 'Hotel display name'}
                className={inputCls}
              />
            </Field>
            <Field label="Public Tagline">
              <input
                value={pageDraft.publicTagline}
                onChange={setPageField('publicTagline')}
                placeholder="Short welcoming subtitle shown on the home hero"
                className={inputCls}
              />
            </Field>
            <Field label="Booking Engine Headline">
              <input
                value={pageDraft.bookingHeroTitle}
                onChange={setPageField('bookingHeroTitle')}
                placeholder="Find your perfect stay"
                className={inputCls}
              />
            </Field>
            <Field label="Booking Engine Eyebrow">
              <input
                value={pageDraft.bookingHeaderSubtitle}
                onChange={setPageField('bookingHeaderSubtitle')}
                placeholder="Direct Reservations"
                className={inputCls}
              />
            </Field>
            <Field label="Booking Hero Description" className="md:col-span-2">
              <textarea
                rows={2}
                value={pageDraft.bookingHeroDescription}
                onChange={setPageField('bookingHeroDescription')}
                placeholder="Book directly with us for the best available rates, personalized service, and instant confirmation."
                className={inputCls}
              />
            </Field>
            <Field label="Public Phone">
              <input value={pageDraft.contactPhone} onChange={setPageField('contactPhone')} placeholder="+251 ..." className={inputCls} />
            </Field>
            <Field label="Public Email">
              <input type="email" value={pageDraft.contactEmail} onChange={setPageField('contactEmail')} placeholder="reservations@..." className={inputCls} />
            </Field>
            <Field label="Public Address" className="md:col-span-2">
              <input value={pageDraft.customHotelAddress} onChange={setPageField('customHotelAddress')} placeholder="Street, City, Country" className={inputCls} />
            </Field>
            <Field label="Booking Terms & Conditions" className="md:col-span-2">
              <textarea
                rows={3}
                value={pageDraft.bookingTerms}
                onChange={setPageField('bookingTerms')}
                placeholder="Terms and conditions shown to guests before confirming a booking"
                className={inputCls}
              />
            </Field>
          </div>

          {/* Subdomain Logo & Favicon */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-gray-200 dark:border-slate-700">
            <div className="space-y-2">
              <label className={labelCls}>Subdomain Logo</label>
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 rounded-xl border border-gray-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 flex items-center justify-center overflow-hidden shrink-0">
                  {pageDraft.hotelLogo ? (
                    <img src={pageDraft.hotelLogo} alt="Subdomain logo" className="w-full h-full object-contain p-1" />
                  ) : (
                    <Building2 size={24} className="text-slate-400" />
                  )}
                </div>
                <div className="flex-1 space-y-2 min-w-0">
                  <div className="flex items-center gap-2">
                    <label className="px-3 py-1.5 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 rounded-lg text-xs font-medium cursor-pointer hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors inline-flex items-center gap-1.5">
                      <Upload size={13} /> Upload Image
                      <input type="file" accept="image/*" className="hidden" onChange={handleImageUpload('hotelLogo')} />
                    </label>
                    {pageDraft.hotelLogo && (
                      <button
                        type="button"
                        onClick={() => setPageDraft(p => ({ ...p, hotelLogo: '' }))}
                        className="px-2.5 py-1.5 text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg transition-colors cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <input
                    type="url"
                    value={pageDraft.hotelLogo.startsWith('data:') ? '' : pageDraft.hotelLogo}
                    onChange={setPageField('hotelLogo')}
                    placeholder={pageDraft.hotelLogo.startsWith('data:') ? 'Uploaded image (paste URL to replace)' : 'https://... or upload an image'}
                    className={inputCls}
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <label className={labelCls}>Website Icon (Favicon)</label>
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 rounded-xl border border-gray-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 flex items-center justify-center overflow-hidden shrink-0">
                  {pageDraft.publicFavicon ? (
                    <img src={pageDraft.publicFavicon} alt="Website icon" className="w-full h-full object-contain p-1" />
                  ) : (
                    <Globe size={24} className="text-slate-400" />
                  )}
                </div>
                <div className="flex-1 space-y-2 min-w-0">
                  <div className="flex items-center gap-2">
                    <label className="px-3 py-1.5 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 rounded-lg text-xs font-medium cursor-pointer hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors inline-flex items-center gap-1.5">
                      <Upload size={13} /> Upload Icon
                      <input type="file" accept="image/*" className="hidden" onChange={handleImageUpload('publicFavicon')} />
                    </label>
                    {pageDraft.publicFavicon && (
                      <button
                        type="button"
                        onClick={() => setPageDraft(p => ({ ...p, publicFavicon: '' }))}
                        className="px-2.5 py-1.5 text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg transition-colors cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <input
                    type="url"
                    value={pageDraft.publicFavicon.startsWith('data:') ? '' : pageDraft.publicFavicon}
                    onChange={setPageField('publicFavicon')}
                    placeholder={pageDraft.publicFavicon.startsWith('data:') ? 'Uploaded icon (paste URL to replace)' : 'https://... or upload an icon (falls back to logo)'}
                    className={inputCls}
                  />
                </div>
              </div>
            </div>
          </div>
        </form>
      </SectionCard>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-gray-500"><Loader2 size={16} className="animate-spin" /> Loading properties…</div>
      ) : properties.length === 0 ? (
        <SectionCard pad="md">
          <div className="text-center text-gray-500 text-sm">No active properties. Add one under Tenant & Property first.</div>
        </SectionCard>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-6 items-start">
          <SectionCard title="Properties" subtitle={properties.length} icon={Building2} tone="accent" pad="sm">
            <div className="space-y-1">
              {properties.map(p => (
                <button key={p.id} onClick={() => setSelectedId(p.id)} className={`w-full flex items-center gap-3 px-3 py-3 rounded-xl text-left transition ${p.id === selectedId ? 'bg-[var(--color-accent-operations)]/10 text-[var(--color-accent-operations)]' : 'hover:bg-slate-50 dark:hover:bg-slate-700/50 text-gray-700 dark:text-gray-300'}`}>
                  <Building2 size={18} className="shrink-0" />
                  <span className="min-w-0">
                    <span className="block text-sm font-bold truncate">{p.property_name}</span>
                    <span className="block text-xs text-gray-400 capitalize">{p.property_type || 'hotel'}{p.metadata?.description ? '' : ' · no description'}</span>
                  </span>
                </button>
              ))}
            </div>
          </SectionCard>

          {draft && selected && (
            <div className="space-y-6">
              {/* Live preview card */}
              {withPreview && (
                <SectionCard title="Public Preview" subtitle="How this property appears to guests" icon={Globe} tone="info" pad="lg">
                  <div className="flex flex-col md:flex-row gap-6">
                    <div className="w-full md:w-64 shrink-0">
                      <div className="aspect-[4/3] rounded-xl bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        {selected.metadata?.imageUrl ? (
                          <img src={selected.metadata.imageUrl} alt="" className="w-full h-full object-cover" onError={e => { (e.currentTarget as HTMLImageElement).style.visibility = 'hidden'; }} />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-slate-300"><ImageIcon size={32} /></div>
                        )}
                      </div>
                    </div>
                    <div className="flex-1 space-y-3">
                      <div>
                        <h3 className="text-lg font-bold text-gray-900 dark:text-white">{selected.property_name}</h3>
                        {selected.star_rating && (
                          <div className="flex items-center gap-0.5 mt-1 text-amber-400">
                            {[...Array(selected.star_rating)].map((_, i) => <Star key={i} size={14} fill="currentColor" />)}
                          </div>
                        )}
                      </div>
                      {selected.metadata?.description && <p className="text-sm text-gray-600 dark:text-gray-400">{selected.metadata.description}</p>}
                      {(selected.address?.street || selected.address?.city || selected.address?.country) && (
                        <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
                          <MapPin size={14} />
                          <span>{[selected.address.street, selected.address.city, selected.address.country].filter(Boolean).join(', ')}</span>
                        </div>
                      )}
                      {selected.contact_phone && (
                        <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
                          <Phone size={14} />
                          <span>{selected.contact_phone}</span>
                        </div>
                      )}
                      {selected.contact_email && (
                        <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
                          <Mail size={14} />
                          <span>{selected.contact_email}</span>
                        </div>
                      )}
                      {amenitiesList.length > 0 && (
                        <div>
                          <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">Amenities</p>
                          <div className="flex flex-wrap gap-2">
                            {amenitiesList.slice(0, 6).map((a, i) => (
                              <Badge key={i} tone="neutral">{a}</Badge>
                            ))}
                            {amenitiesList.length > 6 && <Badge tone="neutral">+{amenitiesList.length - 6} more</Badge>}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </SectionCard>
              )}

              {/* Edit form */}
              <SectionCard title="Edit Profile" subtitle="Update public-facing information" icon={Save} tone="accent" pad="lg">
                <form onSubmit={save} className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-[220px_1fr] gap-6">
                    <div>
                      <Field label="Photo preview">
                        <div className="aspect-[4/3] rounded-xl bg-slate-100 dark:bg-slate-800 overflow-hidden flex items-center justify-center">
                          {draft.imageUrl && imageOk ? (
                            <img src={draft.imageUrl} alt="" className="w-full h-full object-cover" onError={e => { (e.currentTarget as HTMLImageElement).style.visibility = 'hidden'; }} />
                          ) : (
                            <ImageIcon size={32} className="text-slate-300" />
                          )}
                        </div>
                      </Field>
                    </div>
                    <div className="space-y-4">
                      <Field label="Photo URL">
                        <input value={draft.imageUrl} onChange={set('imageUrl')} placeholder="https://…/photo.jpg" className={inputCls} />
                        {!imageOk && <span className="text-xs text-rose-600 mt-1 block">Must start with http:// or https://</span>}
                      </Field>
                      <Field label="Description">
                        <textarea rows={4} value={draft.description} onChange={set('description')} placeholder="A short, welcoming description shown on the website" className={inputCls} />
                      </Field>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <Field label="Amenities (comma separated)">
                      <input value={draft.amenities} onChange={set('amenities')} placeholder="Free WiFi, Pool, Spa, Restaurant" className={inputCls} />
                    </Field>
                    <Field label="Facilities (comma separated)">
                      <input value={draft.facilities} onChange={set('facilities')} placeholder="Conference rooms, Parking, Airport shuttle" className={inputCls} />
                    </Field>
                    <Field label="Street">
                      <input value={draft.street} onChange={set('street')} className={inputCls} />
                    </Field>
                    <Field label="City">
                      <input value={draft.city} onChange={set('city')} className={inputCls} />
                    </Field>
                    <Field label="Country">
                      <input value={draft.country} onChange={set('country')} className={inputCls} />
                    </Field>
                    <Field label="Star rating (1–5)">
                      <input type="number" min={1} max={5} value={draft.star_rating} onChange={set('star_rating')} className={inputCls} />
                    </Field>
                    <Field label="Public phone">
                      <input value={draft.contact_phone} onChange={set('contact_phone')} className={inputCls} />
                    </Field>
                    <Field label="Public email">
                      <input type="email" value={draft.contact_email} onChange={set('contact_email')} className={inputCls} />
                    </Field>
                    <Field label="Website" className="md:col-span-2">
                      <input value={draft.website} onChange={set('website')} placeholder="https://" className={inputCls} />
                    </Field>
                  </div>

                  <div className="flex items-center justify-between gap-4 pt-4 border-t border-gray-200 dark:border-slate-700">
                    <div className="text-sm min-h-[1.25rem]" role="status">
                      {message?.type === 'ok' && <span className="inline-flex items-center gap-1.5 text-emerald-600"><CheckCircle2 size={16} />{message.text}</span>}
                      {message?.type === 'error' && <span className="inline-flex items-center gap-1.5 text-rose-600"><AlertTriangle size={16} />{message.text}</span>}
                    </div>
                    <button type="submit" disabled={!dirty || saving} className={button.primary}>
                      {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save changes
                    </button>
                  </div>
                </form>
              </SectionCard>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default PropertyPublicProfile;
