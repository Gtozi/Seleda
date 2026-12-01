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

  useEffect(() => {
    if (!userChangedToggles) {
      setBillingCycle(config.defaultBillingCycle);
      setCurrency(config.defaultCurrency);
    }
    if (config.plans.length > 0 && !config.plans.some((p) => p.id === selectedPlan)) {
      setSelectedPlan(config.plans[0].id);
    }
  }, [config.defaultBillingCycle, config.defaultCurrency, config.plans, selectedPlan, userChangedToggles]);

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

  const formatPrice = (plan: LandingPricingPlan) => {
    const base = currency === 'ETB' ? plan.monthlyEtb : plan.monthlyUsd;
    const effective = billingCycle === 'annual' ? Math.round(base * discountFactor) : base;
    return currency === 'ETB'
      ? `${effective.toLocaleString()} ETB`
      : `$${effective.toLocaleString()}`;
  };

  const handleSelectPlan = (planId: string) => {
    setSelectedPlan(planId);
    document.getElementById('subscribe')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 font-sans selection:bg-amber-400 selection:text-slate-950">
      {/* Top Navbar */}
      <header className="sticky top-0 z-50 bg-slate-950/85 backdrop-blur-xl border-b border-slate-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {brandLogo ? (
              <img src={brandLogo} alt={brandName} className="w-9 h-9 rounded-xl object-contain bg-slate-900 border border-slate-800 p-1" />
            ) : (
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 flex items-center justify-center text-slate-950 font-serif font-extrabold text-lg shadow-lg shadow-amber-500/20">
                {brandName.charAt(0).toUpperCase()}
              </div>
            )}
            <div>
              <span className="font-serif font-bold text-base tracking-tight text-white block leading-none">
                {brandName} ERP
              </span>
              <span className="text-[10px] font-mono uppercase tracking-widest text-amber-400">
                {config.brandTagline}
              </span>
            </div>
          </div>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-300">
            <a href="#modules" className="hover:text-white transition">Modules</a>
            <a href="#pricing" className="hover:text-white transition">Pricing</a>
            {config.subscribeEnabled && (
              <a href="#subscribe" className="hover:text-white transition">Subscribe</a>
            )}
            <a href="#contact" className="hover:text-white transition">Contact</a>
          </nav>

          <div className="flex items-center gap-3">
            {config.showSignIn && (
              <Link
                to="/login"
                className="px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-200 hover:text-white border border-slate-700 hover:border-slate-500 rounded-xl transition"
              >
                {config.signInLabel}
              </Link>
            )}
            <Link
              to="/login?demo=1"
              className="px-3.5 py-2 text-xs sm:text-sm font-semibold text-amber-300 hover:text-amber-200 border border-amber-400/40 hover:border-amber-300/70 rounded-xl transition flex items-center gap-1.5"
            >
              <Sparkles size={14} /> Try Demo
            </Link>
            <a
              href={config.subscribeEnabled ? '#subscribe' : '#contact'}
              className="px-4 py-2 text-xs sm:text-sm font-bold bg-amber-400 hover:bg-amber-300 text-slate-950 rounded-xl transition shadow-lg shadow-amber-500/20"
            >
              {config.headerCtaLabel}
            </a>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden pt-16 pb-20 sm:pt-24 sm:pb-28 border-b border-slate-800/70">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-amber-500/15 via-slate-950 to-slate-950 pointer-events-none" />
        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-amber-400/10 border border-amber-400/30 text-amber-300 text-xs font-semibold mb-6">
            <Sparkles size={14} /> {config.heroBadge}
          </div>
          <h1 className="text-4xl sm:text-6xl font-serif font-bold tracking-tight text-white max-w-4xl mx-auto leading-[1.1]">
            {config.heroTitle}
          </h1>
          <p className="mt-6 text-base sm:text-lg text-slate-300 max-w-2xl mx-auto leading-relaxed">
            {config.heroSubtitle}
          </p>

          <div className="mt-9 flex flex-wrap items-center justify-center gap-4">
            <a
              href={config.subscribeEnabled ? '#subscribe' : '#contact'}
              className="px-6 py-3.5 bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-sm rounded-xl transition flex items-center gap-2 shadow-xl shadow-amber-500/20"
            >
              {config.heroPrimaryCta} <ArrowRight size={16} />
            </a>
            <a
              href="#pricing"
              className="px-6 py-3.5 bg-slate-900 hover:bg-slate-800 text-white border border-slate-700 font-semibold text-sm rounded-xl transition"
            >
              {config.heroSecondaryCta}
            </a>
            <Link
              to="/login?demo=1"
              className="px-6 py-3.5 bg-transparent hover:bg-amber-400/10 text-amber-300 border border-amber-400/40 font-semibold text-sm rounded-xl transition flex items-center gap-2"
            >
              <Sparkles size={16} /> Try Live Demo
            </Link>
          </div>

          {config.heroStats.length > 0 && (
            <div className="mt-14 grid grid-cols-2 sm:grid-cols-4 gap-4 max-w-4xl mx-auto text-left">
              {config.heroStats.map((stat, idx) => (
                <div key={`${stat.label}-${idx}`} className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800">
                  <div className="text-xs text-slate-400 uppercase tracking-wider font-mono">{stat.label}</div>
                  <div className="mt-1 text-sm sm:text-base font-bold text-white">{stat.value}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Modules */}
      <section id="modules" className="py-20 border-b border-slate-800/70">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-12">
            <span className="text-xs font-mono uppercase tracking-widest text-amber-400 font-semibold">{config.modulesEyebrow}</span>
            <h2 className="mt-2 text-3xl sm:text-4xl font-serif font-bold text-white">
              {config.modulesTitle}
            </h2>
            <p className="mt-3 text-slate-400 text-sm sm:text-base">
              {config.modulesSubtitle}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {config.modules.map((mod) => {
              const Icon = MODULE_ICON_MAP[mod.icon] || Hotel;
              return (
                <div
                  key={mod.id}
                  className="p-6 rounded-2xl bg-slate-900/60 border border-slate-800 hover:border-amber-400/40 transition"
                >
                  <div className="w-11 h-11 rounded-xl bg-amber-400/10 border border-amber-400/20 flex items-center justify-center text-amber-400 mb-4">
                    <Icon size={20} />
                  </div>
                  <h3 className="text-lg font-bold text-white">{mod.title}</h3>
                  <p className="mt-2 text-sm text-slate-400 leading-relaxed">{mod.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="py-20 border-b border-slate-800/70 bg-slate-900/30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12">
            <div>
              <span className="text-xs font-mono uppercase tracking-widest text-amber-400 font-semibold">{config.pricingEyebrow}</span>
              <h2 className="mt-2 text-3xl sm:text-4xl font-serif font-bold text-white">
                {config.pricingTitle}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {/* Billing toggle */}
              <div className="inline-flex p-1 rounded-xl bg-slate-900 border border-slate-800 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => { setBillingCycle('monthly'); setUserChangedToggles(true); }}
                  className={`px-3.5 py-2 rounded-lg transition cursor-pointer ${
                    billingCycle === 'monthly' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Monthly
                </button>
                <button
                  type="button"
                  onClick={() => { setBillingCycle('annual'); setUserChangedToggles(true); }}
                  className={`px-3.5 py-2 rounded-lg transition cursor-pointer flex items-center gap-1.5 ${
                    billingCycle === 'annual' ? 'bg-amber-400 text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Annual {config.annualDiscountPercent > 0 && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-950/20">-{config.annualDiscountPercent}%</span>
                  )}
                </button>
              </div>

              {/* Currency toggle */}
              <div className="inline-flex p-1 rounded-xl bg-slate-900 border border-slate-800 text-xs font-mono font-bold">
                {(['ETB', 'USD'] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => { setCurrency(c); setUserChangedToggles(true); }}
                    className={`px-3 py-2 rounded-lg transition cursor-pointer ${
                      currency === c ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className={`grid grid-cols-1 ${config.plans.length === 2 ? 'lg:grid-cols-2' : config.plans.length === 1 ? 'lg:grid-cols-1 max-w-xl mx-auto' : 'lg:grid-cols-3'} gap-6`}>
            {config.plans.map((plan) => {
              const isSelected = selectedPlan === plan.id;
              return (
                <div
                  key={plan.id}
                  className={`relative rounded-3xl p-7 border flex flex-col justify-between transition ${
                    plan.badge
                      ? 'bg-slate-900 border-amber-400/60 shadow-2xl shadow-amber-500/10'
                      : 'bg-slate-900/60 border-slate-800'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xl font-bold text-white">{plan.name}</h3>
                      {plan.badge && (
                        <span className="px-2.5 py-1 rounded-full bg-amber-400 text-slate-950 text-[10px] font-extrabold uppercase tracking-wider">
                          {plan.badge}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-400">{plan.tagline}</p>

                    <div className="mt-6 flex items-baseline gap-1.5">
                      <span className="text-3xl sm:text-4xl font-extrabold text-white">{formatPrice(plan)}</span>
                      <span className="text-xs text-slate-400">/ month</span>
                    </div>
                    <p className="mt-1 text-xs font-mono text-amber-300">{plan.limits}</p>

                    <ul className="mt-6 space-y-3 border-t border-slate-800 pt-6">
                      {plan.features.map((feat, fIdx) => (
                        <li key={`${plan.id}-f-${fIdx}`} className="flex items-start gap-2.5 text-sm text-slate-300">
                          <Check size={16} className="text-emerald-400 shrink-0 mt-0.5" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleSelectPlan(plan.id)}
                    className={`mt-8 w-full py-3 rounded-xl text-sm font-bold transition cursor-pointer ${
                      isSelected || plan.badge
                        ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                        : 'bg-slate-800 hover:bg-slate-700 text-white'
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
      <section id="subscribe" className="py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          {/* Contact Info */}
          <div id="contact" className={`${config.subscribeEnabled ? 'lg:col-span-5' : 'lg:col-span-12 max-w-2xl mx-auto'} space-y-6`}>
            <div>
              <span className="text-xs font-mono uppercase tracking-widest text-amber-400 font-semibold">{config.contactEyebrow}</span>
              <h2 className="mt-2 text-3xl font-serif font-bold text-white">
                {config.contactTitle}
              </h2>
              <p className="mt-3 text-sm text-slate-400 leading-relaxed">
                {config.contactDescription}
              </p>
            </div>

            <div className="space-y-4 bg-slate-900/60 border border-slate-800 rounded-2xl p-6">
              <div className="flex items-start gap-3">
                <Mail size={18} className="text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs text-slate-400 uppercase tracking-wider">Email</div>
                  <a href={`mailto:${config.contactEmail}`} className="text-sm font-semibold text-white hover:text-amber-300">
                    {config.contactEmail}
                  </a>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Phone size={18} className="text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs text-slate-400 uppercase tracking-wider">Phone / Sales</div>
                  <a href={`tel:${config.contactPhone}`} className="text-sm font-semibold text-white hover:text-amber-300">
                    {config.contactPhone}
                  </a>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <MapPin size={18} className="text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs text-slate-400 uppercase tracking-wider">Office</div>
                  <div className="text-sm font-semibold text-white">
                    {config.contactAddress}
                  </div>
                </div>
              </div>
              {config.slaNote && (
                <div className="flex items-start gap-3 pt-2 border-t border-slate-800">
                  <ShieldCheck size={18} className="text-emerald-400 shrink-0 mt-0.5" />
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {config.slaNote}
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Subscription Form */}
          {config.subscribeEnabled && (
            <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-2xl">
              {referenceId ? (
                <div className="py-10 text-center space-y-4">
                  <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 mx-auto">
                    <CheckCircle2 size={28} />
                  </div>
                  <h3 className="text-2xl font-serif font-bold text-white">Subscription Request Received</h3>
                  <p className="text-sm text-slate-300 max-w-md mx-auto">
                    Thank you, <strong>{contactName}</strong>. Our onboarding team will contact <strong>{email}</strong> shortly to provision your <strong>{config.plans.find(p => p.id === selectedPlan)?.name || selectedPlan}</strong> workspace.
                  </p>
                  <div className="inline-block px-4 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-amber-300">
                    Reference: {referenceId}
                  </div>
                  <div>
                    <button
                      type="button"
                      onClick={() => { setReferenceId(null); setNotes(''); }}
                      className="mt-2 px-5 py-2.5 text-xs font-semibold text-slate-300 hover:text-white border border-slate-700 rounded-xl cursor-pointer"
                    >
                      Submit another inquiry
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-5">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-4">
                    <div>
                      <h3 className="text-lg font-bold text-white">{config.formTitle}</h3>
                      <p className="text-xs text-slate-400">Selected plan: <strong className="text-amber-400">{config.plans.find(p => p.id === selectedPlan)?.name || selectedPlan}</strong> ({billingCycle})</p>
                    </div>
                    <Building2 size={20} className="text-amber-400" />
                  </div>

                  {submitError && (
                    <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-800 text-rose-300 text-xs flex items-center gap-2">
                      <AlertCircle size={16} className="shrink-0" />
                      <span>{submitError}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-300">Hotel / Company Name *</label>
                      <input
                        type="text"
                        required
                        value={companyName}
                        onChange={(e) => setCompanyName(e.target.value)}
                        placeholder="e.g. Gheralta Lodge"
                        className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-300">Your Full Name *</label>
                      <input
                        type="text"
                        required
                        value={contactName}
                        onChange={(e) => setContactName(e.target.value)}
                        placeholder="Full name"
                        className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-300">Work Email *</label>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@hotel.com"
                        className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-300">Phone Number</label>
                      <input
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+251 911 000 000"
                        className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-300">Preferred Subdomain</label>
                      <div className="flex items-center bg-slate-950 border border-slate-800 rounded-xl overflow-hidden focus-within:border-amber-400">
                        <input
                          type="text"
                          value={subdomain}
                          onChange={(e) => setSubdomain(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                          placeholder="yourhotel"
                          className="flex-1 min-w-0 px-3.5 py-2.5 bg-transparent text-sm text-white placeholder-slate-500 focus:outline-none"
                        />
                        <span className="px-3 text-xs font-mono text-slate-400 bg-slate-900 py-2.5 border-l border-slate-800">
                          .seledabet.com
                        </span>
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-300">Plan &amp; Properties</label>
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={selectedPlan}
                          onChange={(e) => setSelectedPlan(e.target.value)}
                          className="px-3 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white focus:outline-none focus:border-amber-400"
                        >
                          {config.plans.map((p) => (
                            <option key={p.id} value={p.id}>{p.name}</option>
                          ))}
                        </select>
                        <select
                          value={propertyCount}
                          onChange={(e) => setPropertyCount(e.target.value)}
                          className="px-3 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white focus:outline-none focus:border-amber-400"
                        >
                          <option value="1">1 Property</option>
                          <option value="2-3">2–3 Properties</option>
                          <option value="4+">4+ Properties</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-300">Notes or Questions</label>
                    <textarea
                      rows={3}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Tell us about your room count, F&B outlets, or migration needs..."
                      className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-3.5 bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-slate-950 font-bold text-sm rounded-xl transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {submitting ? <><Loader2 size={16} className="animate-spin" /> Submitting...</> : <>{config.submitButtonLabel} <ArrowRight size={16} /></>}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-800/80 py-8 text-xs text-slate-500">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <span>© {new Date().getFullYear()} {brandName} ERP · {config.footerText}</span>
          <div className="flex items-center gap-6">
            <a href="#modules" className="hover:text-slate-300 transition">Modules</a>
            <a href="#pricing" className="hover:text-slate-300 transition">Pricing</a>
            <a href="#contact" className="hover:text-slate-300 transition">Contact</a>
            {config.showSignIn && (
              <Link to="/login" className="text-amber-400 hover:text-amber-300 transition font-semibold">Tenant Sign In</Link>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
