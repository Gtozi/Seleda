import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  Check,
  CheckCircle2,
  CreditCard,
  Globe,
  Hotel,
  Layers,
  Lock,
  Mail,
  MapPin,
  Phone,
  Shield,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
  UtensilsCrossed,
  Wrench,
  ArrowRight,
  AlertCircle,
  Loader2,
  Menu,
  X,
  ChevronDown,
  Copy,
  Minus,
  Plus,
  type LucideIcon,
} from 'lucide-react';
import { usePublicSettings } from './PublicPortal/shared';
import {
  mergeLandingConfig,
  type LandingBillingCycle,
  type LandingCurrency,
  type LandingModuleIcon,
  type LandingPricingPlan,
} from '../config/landingConfig';

const MODULE_ICON_MAP: Record<LandingModuleIcon, LucideIcon> = {
  hotel: Hotel,
  globe: Globe,
  utensils: UtensilsCrossed,
  'credit-card': CreditCard,
  wrench: Wrench,
  users: Users,
  shield: Shield,
  'trending-up': TrendingUp,
  sparkles: Sparkles,
  building: Building2,
  layers: Layers,
  lock: Lock,
};

const MODULE_HIGHLIGHTS: Record<string, string[]> = {
  'front-office': ['Auto room assignment', 'Split & group folios', 'One-click night audit'],
  'direct-booking': ['0% commission bookings', 'Chapa, ArifPay & Telebirr', 'Guest self check-in'],
  'fb-pos-kds': ['Table & bar POS', 'Live Kitchen Display', 'Instant room-charge post'],
  'finance-vat': ['Double-entry GL', 'ERCA 15% VAT reports', 'Bank reconciliation'],
  'hk-engineering': ['Room inspection queue', 'Preventive work orders', 'Unified spare-parts stock'],
  'hr-bi': ['Automated payroll', 'Shift & attendance', 'Live executive KPIs'],
};

const QUICK_FAQS = [
  {
    q: 'How fast can our hotel go live?',
    a: 'Dedicated workspaces are provisioned within 24 hours, including your custom subdomain, room types, and tax configuration.',
  },
  {
    q: 'Are Chapa, ArifPay, and Telebirr built in?',
    a: 'Yes. All three payment gateways connect directly to your direct booking engine, guest portal, and front-desk folios.',
  },
  {
    q: 'Does it support ERCA VAT and Ethiopian payroll?',
    a: 'Yes. Finance includes automated 15% ERCA VAT reporting, and HR handles Ethiopian income tax, pension, and shift payroll.',
  },
  {
    q: 'Can we test everything before subscribing?',
    a: 'Yes. Click Try Demo anywhere on this page to explore all 18+ departments with realistic sample hotel data—no account needed.',
  },
];

export default function LandingPage() {
  const publicSettings = usePublicSettings();
  const brandName = publicSettings.erpName || 'SELEDA';
  const brandLogo = publicSettings.erpLogo || '';

  const config = useMemo(() => {
    const merged = mergeLandingConfig(publicSettings.landingConfig);
    return {
      ...merged,
      contactEmail: publicSettings.landingConfig?.contactEmail || publicSettings.contactEmail || merged.contactEmail,
      contactPhone: publicSettings.landingConfig?.contactPhone || publicSettings.contactPhone || merged.contactPhone,
      contactAddress: publicSettings.landingConfig?.contactAddress || publicSettings.customHotelAddress || merged.contactAddress,
    };
  }, [publicSettings]);

  const [billingCycle, setBillingCycle] = useState<LandingBillingCycle>(config.defaultBillingCycle);
  const [currency, setCurrency] = useState<LandingCurrency>(config.defaultCurrency);
  const [selectedPlan, setSelectedPlan] = useState<string>(config.plans[1]?.id || config.plans[0]?.id || 'growth');
  const [userChangedToggles, setUserChangedToggles] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Interactive states
  const [activeModuleId, setActiveModuleId] = useState<string>(config.modules[0]?.id || 'front-office');
  const [roomEstimate, setRoomEstimate] = useState<number>(45);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [activeSection, setActiveSection] = useState<string>('');

  useEffect(() => {
    if (!userChangedToggles) {
      setBillingCycle(config.defaultBillingCycle);
      setCurrency(config.defaultCurrency);
    }
    if (config.plans.length > 0 && !config.plans.some((p) => p.id === selectedPlan)) {
      setSelectedPlan(config.plans[0].id);
    }
    if (config.modules.length > 0 && !config.modules.some((m) => m.id === activeModuleId)) {
      setActiveModuleId(config.modules[0].id);
    }
  }, [config.defaultBillingCycle, config.defaultCurrency, config.plans, config.modules, selectedPlan, activeModuleId, userChangedToggles]);

  useEffect(() => {
    const ids = ['modules', 'pricing', 'subscribe', 'contact'];
    const onScroll = () => {
      const y = window.scrollY + 140;
      let current = '';
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.offsetTop <= y) current = id;
      }
      setActiveSection(current);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [subdomain, setSubdomain] = useState('');
  const [propertyCount, setPropertyCount] = useState('1');
  const [notes, setNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [referenceId, setReferenceId] = useState<string | null>(null);

  const discountFactor = 1 - (Math.min(90, Math.max(0, config.annualDiscountPercent)) / 100);

  const getEffectivePrice = (plan: LandingPricingPlan) => {
    const base = currency === 'ETB' ? plan.monthlyEtb : plan.monthlyUsd;
    return billingCycle === 'annual' ? Math.round(base * discountFactor) : base;
  };

  const formatMoney = (amount: number) =>
    currency === 'ETB' ? `${amount.toLocaleString()} ETB` : `$${amount.toLocaleString()}`;

  const recommendedPlanId = useMemo(() => {
    if (config.plans.length === 0) return selectedPlan;
    if (roomEstimate <= 25 && config.plans[0]) return config.plans[0].id;
    if (roomEstimate <= 120 && config.plans[1]) return config.plans[1].id;
    return config.plans[config.plans.length - 1].id;
  }, [roomEstimate, config.plans, selectedPlan]);

  const handleSelectPlan = (planId: string) => {
    setSelectedPlan(planId);
    document.getElementById('subscribe')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleRoomChange = (nextRooms: number) => {
    const clamped = Math.max(5, Math.min(300, nextRooms));
    setRoomEstimate(clamped);
    if (clamped <= 25 && config.plans[0]) setSelectedPlan(config.plans[0].id);
    else if (clamped <= 120 && config.plans[1]) setSelectedPlan(config.plans[1].id);
    else if (config.plans.length > 0) setSelectedPlan(config.plans[config.plans.length - 1].id);
  };

  const handleCopySubdomain = () => {
    const slug = subdomain.trim() || 'yourhotel';
    navigator.clipboard?.writeText(`https://${slug}.seledabet.com`).catch(() => {});
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 1800);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/public/erp-subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyName: companyName.trim(),
          contactName: contactName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          subdomain: subdomain.trim(),
          plan: config.plans.find((p) => p.id === selectedPlan)?.name || selectedPlan,
          billingCycle,
          propertyCount,
          notes: notes.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not submit your request. Please try again.');
      }
      setReferenceId(data.referenceId || 'SUBMITTED');
    } catch (err: any) {
      setSubmitError(err.message || 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedPlanObj = config.plans.find((p) => p.id === selectedPlan);
  const activeModule = config.modules.find((m) => m.id === activeModuleId) || config.modules[0];
  const activeHighlights = activeModule ? (MODULE_HIGHLIGHTS[activeModule.id] || []) : [];

  return (
    <div className="min-h-screen bg-[#090D16] text-slate-100 font-sans selection:bg-amber-400 selection:text-slate-950 antialiased">
      {/* Header */}
      <header className="sticky top-0 z-50 bg-[#090D16]/85 backdrop-blur-md border-b border-white/[0.07]">
        <div className="max-w-full w-full px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <a href="#" className="flex items-center gap-2.5">
            {brandLogo ? (
              <img
                src={brandLogo}
                alt={brandName}
                className="w-8 h-8 rounded-lg object-contain bg-white/[0.04] border border-white/10 p-1"
              />
            ) : (
              <div className="w-8 h-8 rounded-lg bg-amber-400 flex items-center justify-center text-slate-950 font-serif font-bold text-base">
                {brandName.charAt(0).toUpperCase()}
              </div>
            )}
            <span className="font-serif font-semibold text-base tracking-tight text-white">
              {brandName} <span className="text-amber-400 font-normal">ERP</span>
            </span>
          </a>

          <nav className="hidden md:flex items-center gap-8 text-sm">
            {[
              { id: 'modules', label: 'Modules' },
              { id: 'pricing', label: 'Pricing' },
              ...(config.subscribeEnabled ? [{ id: 'subscribe', label: 'Subscribe' }] : []),
              { id: 'contact', label: 'Contact' },
            ].map((nav) => (
              <a
                key={nav.id}
                href={`#${nav.id}`}
                className={`transition ${
                  activeSection === nav.id ? 'text-white font-medium' : 'text-slate-400 hover:text-white'
                }`}
              >
                {nav.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-3">
            <Link
              to="/login?demo=1"
              className="hidden sm:inline-flex text-sm font-medium text-slate-300 hover:text-amber-300 transition"
            >
              Try Demo
            </Link>
            <a
              href={config.subscribeEnabled ? '#subscribe' : '#contact'}
              className="px-4 py-2 text-xs sm:text-sm font-semibold bg-amber-400 hover:bg-amber-300 text-slate-950 rounded-lg transition"
            >
              {config.headerCtaLabel}
            </a>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="md:hidden p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/[0.05] cursor-pointer"
            >
              {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-white/[0.07] bg-[#090D16] px-5 py-4 space-y-2">
            {[
              { href: '#modules', label: 'Modules' },
              { href: '#pricing', label: 'Pricing' },
              ...(config.subscribeEnabled ? [{ href: '#subscribe', label: 'Subscribe' }] : []),
              { href: '#contact', label: 'Contact' },
            ].map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className="block py-2 text-sm text-slate-300 hover:text-white"
              >
                {item.label}
              </a>
            ))}
            <Link
              to="/login?demo=1"
              onClick={() => setMobileMenuOpen(false)}
              className="block py-2 text-sm font-medium text-amber-300"
            >
              Try Live Demo →
            </Link>
          </div>
        )}
      </header>

      {/* Hero */}
      <section className="min-h-[calc(100vh-4rem)] flex flex-col justify-center py-16 sm:py-20 border-b border-white/[0.06]">
        <div className="w-full px-4 sm:px-6 text-center">
          <p className="text-xs font-mono uppercase tracking-[0.2em] text-amber-400 mb-5">
            {config.heroBadge}
          </p>
          <h1 className="text-4xl sm:text-6xl font-serif font-semibold tracking-tight text-white leading-[1.1] max-w-5xl mx-auto">
            {config.heroTitle}
          </h1>
          <p className="mt-6 text-base sm:text-lg text-slate-400 max-w-3xl mx-auto leading-relaxed">
            {config.heroSubtitle}
          </p>

          <div className="mt-10 flex flex-wrap items-center justify-center gap-3.5">
            <a
              href={config.subscribeEnabled ? '#subscribe' : '#contact'}
              className="px-6 py-3 bg-amber-400 hover:bg-amber-300 text-slate-950 font-semibold text-sm rounded-lg transition inline-flex items-center gap-2"
            >
              {config.heroPrimaryCta} <ArrowRight size={15} />
            </a>
            <Link
              to="/login?demo=1"
              className="px-6 py-3 bg-white/[0.05] hover:bg-white/[0.09] text-white border border-white/10 font-medium text-sm rounded-lg transition"
            >
              Try Live Demo
            </Link>
            <a
              href="#pricing"
              className="px-5 py-3 text-slate-300 hover:text-white font-medium text-sm transition"
            >
              {config.heroSecondaryCta}
            </a>
          </div>

          {config.heroStats.length > 0 && (
            <div className="mt-16 pt-10 border-t border-white/[0.07] grid grid-cols-2 sm:grid-cols-4 gap-6 text-left">
              {config.heroStats.map((stat, idx) => (
                <div key={`${stat.label}-${idx}`}>
                  <div className="text-[11px] text-slate-500 uppercase tracking-wider font-mono">
                    {stat.label}
                  </div>
                  <div className="mt-1 text-sm sm:text-base font-semibold text-white">
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Modules — Interactive Explorer */}
      <section id="modules" className="py-20 sm:py-28 border-b border-white/[0.06]">
        <div className="max-w-full w-full px-4 sm:px-6">
          <div className="max-w-xl mb-12">
            <span className="text-xs font-mono uppercase tracking-[0.2em] text-amber-400">
              {config.modulesEyebrow}
            </span>
            <h2 className="mt-2.5 text-3xl sm:text-4xl font-serif font-semibold text-white">
              {config.modulesTitle}
            </h2>
            <p className="mt-3 text-slate-400 text-sm sm:text-base leading-relaxed">
              {config.modulesSubtitle}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {config.modules.map((mod) => {
              const Icon = MODULE_ICON_MAP[mod.icon] || Hotel;
              const isSelected = activeModule?.id === mod.id;
              return (
                <button
                  key={mod.id}
                  type="button"
                  onClick={() => setActiveModuleId(mod.id)}
                  className={`text-left p-6 rounded-2xl border transition cursor-pointer ${
                    isSelected
                      ? 'bg-white/[0.05] border-amber-400/50'
                      : 'bg-white/[0.02] border-white/[0.07] hover:border-white/20'
                  }`}
                >
                  <div className="flex items-center justify-between mb-4">
                    <Icon size={20} className={isSelected ? 'text-amber-300' : 'text-amber-400/80'} />
                    {isSelected && (
                      <span className="text-[10px] font-mono uppercase tracking-wider text-amber-300">
                        Active
                      </span>
                    )}
                  </div>
                  <h3 className="text-base font-semibold text-white">{mod.title}</h3>
                  <p className="mt-2 text-sm text-slate-400 leading-relaxed">{mod.desc}</p>
                </button>
              );
            })}
          </div>

          {/* Interactive Module Detail Bar */}
          {activeModule && (
            <div className="mt-6 p-5 sm:p-6 rounded-2xl bg-white/[0.03] border border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="text-xs font-mono uppercase tracking-wider text-amber-400">
                  {activeModule.title}
                </div>
                {activeHighlights.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1.5">
                    {activeHighlights.map((item) => (
                      <span key={item} className="inline-flex items-center gap-1.5 text-xs text-slate-300">
                        <Check size={13} className="text-amber-400 shrink-0" />
                        {item}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <Link
                to="/login?demo=1"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300 hover:text-amber-200 shrink-0 transition"
              >
                Try in Live Demo <ArrowRight size={14} />
              </Link>
            </div>
          )}
        </div>
      </section>

      {/* Pricing + Interactive Room Estimator */}
      <section id="pricing" className="py-20 sm:py-28 border-b border-white/[0.06]">
        <div className="max-w-full w-full px-4 sm:px-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
            <div>
              <span className="text-xs font-mono uppercase tracking-[0.2em] text-amber-400">
                {config.pricingEyebrow}
              </span>
              <h2 className="mt-2.5 text-3xl sm:text-4xl font-serif font-semibold text-white">
                {config.pricingTitle}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex p-1 rounded-lg bg-white/[0.04] border border-white/[0.08] text-xs font-medium">
                <button
                  type="button"
                  onClick={() => { setBillingCycle('monthly'); setUserChangedToggles(true); }}
                  className={`px-3 py-1.5 rounded-md transition cursor-pointer ${
                    billingCycle === 'monthly' ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Monthly
                </button>
                <button
                  type="button"
                  onClick={() => { setBillingCycle('annual'); setUserChangedToggles(true); }}
                  className={`px-3 py-1.5 rounded-md transition cursor-pointer flex items-center gap-1.5 ${
                    billingCycle === 'annual' ? 'bg-amber-400 text-slate-950 font-semibold' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Annual
                  {config.annualDiscountPercent > 0 && (
                    <span className="text-[10px] opacity-80">-{config.annualDiscountPercent}%</span>
                  )}
                </button>
              </div>

              <div className="inline-flex p-1 rounded-lg bg-white/[0.04] border border-white/[0.08] text-xs font-mono">
                {(['ETB', 'USD'] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => { setCurrency(c); setUserChangedToggles(true); }}
                    className={`px-2.5 py-1.5 rounded-md transition cursor-pointer ${
                      currency === c ? 'bg-white/15 text-white font-semibold' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Interactive Room-Count Estimator */}
          <div className="mb-10 p-5 rounded-2xl bg-white/[0.02] border border-white/[0.07] flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="flex items-center gap-4">
              <span className="text-xs font-medium text-slate-300 whitespace-nowrap">Your Room Count</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleRoomChange(roomEstimate - 5)}
                  aria-label="Decrease rooms"
                  className="w-7 h-7 rounded-md bg-white/[0.05] hover:bg-white/10 border border-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
                >
                  <Minus size={13} />
                </button>
                <span className="w-16 text-center text-sm font-mono font-semibold text-white">
                  {roomEstimate} rooms
                </span>
                <button
                  type="button"
                  onClick={() => handleRoomChange(roomEstimate + 5)}
                  aria-label="Increase rooms"
                  className="w-7 h-7 rounded-md bg-white/[0.05] hover:bg-white/10 border border-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
                >
                  <Plus size={13} />
                </button>
              </div>
            </div>

            <input
              type="range"
              min={5}
              max={200}
              step={5}
              value={roomEstimate}
              onChange={(e) => handleRoomChange(Number(e.target.value))}
              aria-label="Room count slider"
              className="flex-1 max-w-md accent-amber-400 cursor-pointer"
            />

            <div className="text-xs text-slate-400">
              Recommended:{' '}
              <span className="font-semibold text-amber-300">
                {config.plans.find((p) => p.id === recommendedPlanId)?.name || 'Growth'}
              </span>
            </div>
          </div>

          <div
            className={`grid grid-cols-1 ${
              config.plans.length === 2
                ? 'lg:grid-cols-2'
                : config.plans.length === 1
                ? 'lg:grid-cols-1 max-w-md mx-auto'
                : 'lg:grid-cols-3'
            } gap-6`}
          >
            {config.plans.map((plan) => {
              const isSelected = selectedPlan === plan.id;
              const isRecommended = recommendedPlanId === plan.id;
              const effectivePrice = getEffectivePrice(plan);
              const annualSavings =
                billingCycle === 'annual' && config.annualDiscountPercent > 0
                  ? ((currency === 'ETB' ? plan.monthlyEtb : plan.monthlyUsd) - effectivePrice) * 12
                  : 0;

              return (
                <div
                  key={plan.id}
                  onClick={() => setSelectedPlan(plan.id)}
                  className={`rounded-2xl p-7 border flex flex-col justify-between transition cursor-pointer ${
                    isSelected
                      ? 'bg-white/[0.045] border-amber-400/60'
                      : isRecommended
                      ? 'bg-white/[0.03] border-white/25'
                      : 'bg-white/[0.015] border-white/[0.07] hover:border-white/15'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-lg font-semibold text-white">{plan.name}</h3>
                      {isSelected ? (
                        <span className="px-2 py-0.5 rounded bg-amber-400/15 text-amber-300 text-[10px] font-semibold uppercase tracking-wider">
                          Selected
                        </span>
                      ) : plan.badge ? (
                        <span className="px-2 py-0.5 rounded bg-white/10 text-slate-300 text-[10px] font-semibold uppercase tracking-wider">
                          {plan.badge}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-xs text-slate-400">{plan.tagline}</p>

                    <div className="mt-6 flex items-baseline gap-1.5">
                      <span className="text-3xl font-bold text-white tracking-tight">
                        {formatMoney(effectivePrice)}
                      </span>
                      <span className="text-xs text-slate-500">/ month</span>
                    </div>
                    {annualSavings > 0 ? (
                      <p className="mt-1 text-[11px] text-emerald-400 font-mono">
                        Saves {formatMoney(annualSavings)} / year
                      </p>
                    ) : (
                      <p className="mt-1 text-[11px] text-slate-500 font-mono">Billed monthly</p>
                    )}
                    <p className="mt-2 text-xs font-mono text-slate-400">{plan.limits}</p>

                    <ul className="mt-6 space-y-2.5 border-t border-white/[0.07] pt-6">
                      {plan.features.map((feat, fIdx) => (
                        <li key={`${plan.id}-f-${fIdx}`} className="flex items-start gap-2.5 text-sm text-slate-300">
                          <Check size={15} className="text-amber-400 shrink-0 mt-0.5" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSelectPlan(plan.id);
                    }}
                    className={`mt-8 w-full py-2.5 rounded-lg text-sm font-semibold transition cursor-pointer ${
                      isSelected
                        ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                        : 'bg-white/[0.06] hover:bg-white/[0.11] text-white'
                    }`}
                  >
                    {plan.ctaLabel || `Subscribe to ${plan.name}`}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Subscribe & Contact */}
      <section id="subscribe" className="py-20 sm:py-28">
        <div className="max-w-full w-full px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
          {/* Contact Info + Minimal FAQ Accordion */}
          <div id="contact" className={`${config.subscribeEnabled ? 'lg:col-span-5' : 'lg:col-span-12 max-w-xl mx-auto'} space-y-8`}>
            <div>
              <span className="text-xs font-mono uppercase tracking-[0.2em] text-amber-400">
                {config.contactEyebrow}
              </span>
              <h2 className="mt-2.5 text-3xl font-serif font-semibold text-white">
                {config.contactTitle}
              </h2>
              <p className="mt-3 text-sm text-slate-400 leading-relaxed">
                {config.contactDescription}
              </p>
            </div>

            <div className="space-y-3.5 text-sm">
              <div className="flex items-center gap-3 text-slate-300">
                <Mail size={16} className="text-amber-400 shrink-0" />
                <a href={`mailto:${config.contactEmail}`} className="hover:text-white transition">
                  {config.contactEmail}
                </a>
              </div>
              <div className="flex items-center gap-3 text-slate-300">
                <Phone size={16} className="text-amber-400 shrink-0" />
                <a href={`tel:${config.contactPhone}`} className="hover:text-white transition">
                  {config.contactPhone}
                </a>
              </div>
              <div className="flex items-center gap-3 text-slate-300">
                <MapPin size={16} className="text-amber-400 shrink-0" />
                <span>{config.contactAddress}</span>
              </div>
              {config.slaNote && (
                <div className="flex items-start gap-3 pt-4 border-t border-white/[0.07] text-xs text-slate-400 leading-relaxed">
                  <ShieldCheck size={16} className="text-emerald-400 shrink-0 mt-0.5" />
                  <span>{config.slaNote}</span>
                </div>
              )}
            </div>

            {/* Interactive FAQ Accordion */}
            <div className="border-t border-white/[0.07] pt-6 space-y-2">
              <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500 mb-3">
                Common Questions
              </div>
              {QUICK_FAQS.map((item, idx) => {
                const isOpen = openFaqIdx === idx;
                return (
                  <div key={item.q} className="rounded-xl border border-white/[0.07] bg-white/[0.015] overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                      className="w-full px-4 py-3 text-left flex items-center justify-between gap-3 text-xs font-medium text-slate-200 hover:text-white cursor-pointer"
                    >
                      <span>{item.q}</span>
                      <ChevronDown
                        size={14}
                        className={`text-slate-400 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                      />
                    </button>
                    {isOpen && (
                      <div className="px-4 pb-3 text-xs text-slate-400 leading-relaxed border-t border-white/[0.05] pt-2.5">
                        {item.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Subscription Form */}
          {config.subscribeEnabled && (
            <div className="lg:col-span-7 bg-white/[0.02] border border-white/[0.08] rounded-2xl p-6 sm:p-8">
              {referenceId ? (
                <div className="py-10 text-center space-y-4">
                  <CheckCircle2 size={32} className="text-emerald-400 mx-auto" />
                  <h3 className="text-2xl font-serif font-semibold text-white">Request Received</h3>
                  <p className="text-sm text-slate-400 max-w-md mx-auto">
                    Thank you, <strong className="text-white">{contactName}</strong>. We will contact{' '}
                    <strong className="text-white">{email}</strong> shortly to provision your{' '}
                    <strong className="text-white">{selectedPlanObj?.name || selectedPlan}</strong> workspace.
                  </p>
                  <div className="inline-block px-3.5 py-1.5 rounded-lg bg-white/[0.04] border border-white/10 text-xs font-mono text-amber-300">
                    Reference: {referenceId}
                  </div>
                  <div>
                    <button
                      type="button"
                      onClick={() => { setReferenceId(null); setNotes(''); }}
                      className="mt-2 px-4 py-2 text-xs font-medium text-slate-300 hover:text-white border border-white/10 rounded-lg cursor-pointer transition"
                    >
                      Submit another inquiry
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-4">
                    <div>
                      <h3 className="text-base font-semibold text-white">{config.formTitle}</h3>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {selectedPlanObj?.name || selectedPlan} · {billingCycle}
                        {selectedPlanObj ? ` · ${formatMoney(getEffectivePrice(selectedPlanObj))}/mo` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {config.plans.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setSelectedPlan(p.id)}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition cursor-pointer ${
                            selectedPlan === p.id
                              ? 'bg-amber-400 text-slate-950 font-semibold'
                              : 'bg-white/[0.04] text-slate-400 hover:text-white'
                          }`}
                        >
                          {p.name}
                        </button>
                      ))}
                    </div>
                  </div>

                  {submitError && (
                    <div className="p-3 rounded-lg bg-rose-950/50 border border-rose-500/30 text-rose-200 text-xs flex items-center gap-2">
                      <AlertCircle size={15} className="shrink-0 text-rose-400" />
                      <span>{submitError}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-slate-300">Hotel / Company Name *</label>
                      <input
                        type="text"
                        required
                        value={companyName}
                        onChange={(e) => setCompanyName(e.target.value)}
                        placeholder="e.g. Gheralta Lodge"
                        className="w-full px-3.5 py-2.5 bg-[#090D16] border border-white/10 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-400 transition"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-slate-300">Your Full Name *</label>
                      <input
                        type="text"
                        required
                        value={contactName}
                        onChange={(e) => setContactName(e.target.value)}
                        placeholder="Full name"
                        className="w-full px-3.5 py-2.5 bg-[#090D16] border border-white/10 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-400 transition"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-slate-300">Work Email *</label>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@hotel.com"
                        className="w-full px-3.5 py-2.5 bg-[#090D16] border border-white/10 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-400 transition"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-slate-300">Phone Number</label>
                      <input
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+251 911 000 000"
                        className="w-full px-3.5 py-2.5 bg-[#090D16] border border-white/10 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-400 transition"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-medium text-slate-300">Preferred Subdomain</label>
                        <button
                          type="button"
                          onClick={handleCopySubdomain}
                          className="text-[11px] font-mono text-slate-400 hover:text-amber-300 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Copy size={11} /> {copiedUrl ? 'Copied' : 'Copy URL'}
                        </button>
                      </div>
                      <div className="flex items-center bg-[#090D16] border border-white/10 rounded-lg overflow-hidden focus-within:border-amber-400 transition">
                        <input
                          type="text"
                          value={subdomain}
                          onChange={(e) => setSubdomain(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                          placeholder="yourhotel"
                          className="flex-1 min-w-0 px-3.5 py-2.5 bg-transparent text-sm text-white placeholder-slate-500 focus:outline-none"
                        />
                        <span className="px-3 text-xs font-mono text-slate-400 bg-white/[0.03] py-2.5 border-l border-white/10">
                          .seledabet.com
                        </span>
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-slate-300">Properties</label>
                      <div className="grid grid-cols-3 gap-2">
                        {[
                          { val: '1', label: '1' },
                          { val: '2-3', label: '2–3' },
                          { val: '4+', label: '4+' },
                        ].map((opt) => (
                          <button
                            key={opt.val}
                            type="button"
                            onClick={() => setPropertyCount(opt.val)}
                            className={`py-2.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
                              propertyCount === opt.val
                                ? 'bg-white/10 border-amber-400/50 text-white'
                                : 'bg-[#090D16] border-white/10 text-slate-400 hover:text-white'
                            }`}
                          >
                            {opt.label} {opt.val === '1' ? 'Prop' : 'Props'}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-300">Notes or Questions</label>
                    <textarea
                      rows={3}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Tell us about your room count, F&B outlets, or migration needs..."
                      className="w-full px-3.5 py-2.5 bg-[#090D16] border border-white/10 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-400 transition"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-3 bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-slate-950 font-semibold text-sm rounded-lg transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {submitting ? (
                      <>
                        <Loader2 size={15} className="animate-spin" /> Submitting...
                      </>
                    ) : (
                      <>
                        {config.submitButtonLabel} <ArrowRight size={15} />
                      </>
                    )}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-white/[0.06] py-8 text-xs text-slate-500">
        <div className="max-w-full w-full px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <span>© {new Date().getFullYear()} {brandName} ERP · {config.footerText}</span>
          <div className="flex items-center gap-6">
            <a href="#modules" className="hover:text-slate-300 transition">Modules</a>
            <a href="#pricing" className="hover:text-slate-300 transition">Pricing</a>
            <a href="#contact" className="hover:text-slate-300 transition">Contact</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
