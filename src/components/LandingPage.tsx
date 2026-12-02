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
  BedDouble,
  Receipt,
  Smartphone,
  ChefHat,
  Clock,
  Zap,
  ChevronRight,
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

type PreviewTabId = 'front-office' | 'fb-kds' | 'finance' | 'guest-portal';

const PREVIEW_TABS: { id: PreviewTabId; label: string; icon: LucideIcon }[] = [
  { id: 'front-office', label: 'Front Office', icon: BedDouble },
  { id: 'fb-kds', label: 'F&B & KDS', icon: ChefHat },
  { id: 'finance', label: 'Finance & VAT', icon: Receipt },
  { id: 'guest-portal', label: 'Guest Portal', icon: Smartphone },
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
  const [activePreview, setActivePreview] = useState<PreviewTabId>('front-office');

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

  const formatMonthlyBase = (plan: LandingPricingPlan) => {
    const base = currency === 'ETB' ? plan.monthlyEtb : plan.monthlyUsd;
    return currency === 'ETB'
      ? `${base.toLocaleString()} ETB`
      : `$${base.toLocaleString()}`;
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

  const selectedPlanObj = config.plans.find((p) => p.id === selectedPlan);

  return (
    <div className="min-h-screen bg-[#070B14] text-slate-100 font-sans selection:bg-amber-400 selection:text-slate-950 antialiased">
      {/* Top Navbar */}
      <header className="sticky top-0 z-50 bg-[#070B14]/80 backdrop-blur-xl border-b border-white/[0.07]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <a href="#" className="flex items-center gap-3 group">
            {brandLogo ? (
              <img
                src={brandLogo}
                alt={brandName}
                className="w-9 h-9 rounded-xl object-contain bg-slate-900 border border-white/10 p-1 group-hover:border-amber-400/50 transition"
              />
            ) : (
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-300 via-amber-400 to-amber-600 flex items-center justify-center text-slate-950 font-serif font-extrabold text-lg shadow-lg shadow-amber-500/20">
                {brandName.charAt(0).toUpperCase()}
              </div>
            )}
            <div>
              <span className="font-serif font-bold text-base tracking-tight text-white block leading-none">
                {brandName} <span className="text-amber-400">ERP</span>
              </span>
              <span className="text-[10px] font-mono uppercase tracking-[0.18em] text-slate-400">
                {config.brandTagline}
              </span>
            </div>
          </a>

          <nav className="hidden md:flex items-center gap-8 text-sm font-medium text-slate-300">
            <a href="#preview" className="hover:text-white transition">Platform</a>
            <a href="#modules" className="hover:text-white transition">Modules</a>
            <a href="#pricing" className="hover:text-white transition">Pricing</a>
            {config.subscribeEnabled && (
              <a href="#subscribe" className="hover:text-white transition">Subscribe</a>
            )}
            <a href="#contact" className="hover:text-white transition">Contact</a>
          </nav>

          <div className="flex items-center gap-2.5">
            <Link
              to="/login?demo=1"
              className="hidden sm:inline-flex px-3.5 py-2 text-xs sm:text-sm font-semibold text-amber-300 hover:text-amber-200 bg-amber-400/[0.06] hover:bg-amber-400/15 border border-amber-400/30 hover:border-amber-300/60 rounded-xl transition items-center gap-1.5"
            >
              <Sparkles size={14} /> Try Demo
            </Link>
            <a
              href={config.subscribeEnabled ? '#subscribe' : '#contact'}
              className="px-4 py-2 text-xs sm:text-sm font-bold bg-gradient-to-r from-amber-400 to-amber-300 hover:from-amber-300 hover:to-amber-200 text-slate-950 rounded-xl transition shadow-lg shadow-amber-500/20"
            >
              {config.headerCtaLabel}
            </a>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="md:hidden p-2 rounded-xl bg-white/[0.04] border border-white/10 text-slate-300 hover:text-white cursor-pointer"
            >
              {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>

        {/* Mobile Nav Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-white/[0.07] bg-[#0B1120] px-4 py-4 space-y-2">
            {[
              { href: '#preview', label: 'Platform Preview' },
              { href: '#modules', label: 'Modules' },
              { href: '#pricing', label: 'Pricing' },
              ...(config.subscribeEnabled ? [{ href: '#subscribe', label: 'Subscribe' }] : []),
              { href: '#contact', label: 'Contact' },
            ].map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className="block px-3 py-2.5 rounded-xl text-sm font-medium text-slate-300 hover:text-white hover:bg-white/[0.05] transition"
              >
                {item.label}
              </a>
            ))}
            <Link
              to="/login?demo=1"
              onClick={() => setMobileMenuOpen(false)}
              className="flex items-center justify-center gap-2 w-full px-4 py-2.5 rounded-xl text-sm font-semibold text-amber-300 bg-amber-400/10 border border-amber-400/30"
            >
              <Sparkles size={15} /> Launch Interactive Demo
            </Link>
          </div>
        )}
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden pt-14 pb-20 sm:pt-22 sm:pb-28 border-b border-white/[0.06]">
        {/* Ambient background glow + subtle grid */}
        <div
          className="absolute inset-0 pointer-events-none opacity-[0.18]"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.06) 1px, transparent 1px)',
            backgroundSize: '48px 48px',
            maskImage: 'radial-gradient(ellipse at top, black 35%, transparent 75%)',
            WebkitMaskImage: 'radial-gradient(ellipse at top, black 35%, transparent 75%)',
          }}
        />
        <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-[780px] h-[420px] bg-amber-500/15 blur-[130px] rounded-full pointer-events-none" />
        <div className="absolute top-32 right-10 w-[320px] h-[320px] bg-indigo-500/10 blur-[120px] rounded-full pointer-events-none" />

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-amber-400/10 border border-amber-400/25 text-amber-300 text-xs font-semibold mb-7 shadow-sm">
            <Sparkles size={13} className="text-amber-400" />
            <span>{config.heroBadge}</span>
          </div>

          <h1 className="text-4xl sm:text-6xl lg:text-[4rem] font-serif font-bold tracking-tight text-white max-w-4xl mx-auto leading-[1.08]">
            {config.heroTitle}
          </h1>

          <p className="mt-6 text-base sm:text-lg text-slate-300/90 max-w-2xl mx-auto leading-relaxed">
            {config.heroSubtitle}
          </p>

          <div className="mt-9 flex flex-wrap items-center justify-center gap-3.5">
            <a
              href={config.subscribeEnabled ? '#subscribe' : '#contact'}
              className="px-6 py-3.5 bg-gradient-to-r from-amber-400 to-amber-300 hover:from-amber-300 hover:to-amber-200 text-slate-950 font-bold text-sm rounded-xl transition flex items-center gap-2 shadow-xl shadow-amber-500/20"
            >
              {config.heroPrimaryCta} <ArrowRight size={16} />
            </a>
            <Link
              to="/login?demo=1"
              className="px-6 py-3.5 bg-white/[0.06] hover:bg-white/[0.11] text-amber-300 border border-amber-400/35 font-semibold text-sm rounded-xl transition flex items-center gap-2 backdrop-blur-sm"
            >
              <Sparkles size={16} /> Try Live Demo
            </Link>
            <a
              href="#pricing"
              className="px-6 py-3.5 bg-transparent hover:bg-white/[0.05] text-slate-200 border border-white/15 font-semibold text-sm rounded-xl transition"
            >
              {config.heroSecondaryCta}
            </a>
          </div>

          {/* Hero Stats */}
          {config.heroStats.length > 0 && (
            <div className="mt-14 grid grid-cols-2 sm:grid-cols-4 gap-3.5 max-w-4xl mx-auto text-left">
              {config.heroStats.map((stat, idx) => (
                <div
                  key={`${stat.label}-${idx}`}
                  className="p-4 rounded-2xl bg-white/[0.03] border border-white/[0.08] backdrop-blur-sm hover:border-amber-400/30 transition"
                >
                  <div className="text-[11px] text-slate-400 uppercase tracking-wider font-mono">{stat.label}</div>
                  <div className="mt-1 text-sm sm:text-base font-bold text-white">{stat.value}</div>
                </div>
              ))}
            </div>
          )}

          {/* Interactive Workspace Preview */}
          <div id="preview" className="mt-16 max-w-5xl mx-auto text-left">
            <div className="rounded-3xl border border-white/10 bg-[#0D1322]/90 shadow-2xl shadow-black/60 overflow-hidden backdrop-blur-xl">
              {/* Browser Chrome */}
              <div className="px-4 py-3 border-b border-white/[0.08] bg-white/[0.02] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500/70" />
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-400/70" />
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400/70" />
                  <div className="ml-3 px-3 py-1 rounded-lg bg-black/40 border border-white/[0.07] text-[11px] font-mono text-slate-400 flex items-center gap-1.5">
                    <Lock size={10} className="text-emerald-400" />
                    <span>https://yourhotel.seledabet.com</span>
                  </div>
                </div>

                {/* Preview Switcher Tabs */}
                <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-black/40 border border-white/[0.06]">
                  {PREVIEW_TABS.map((tab) => {
                    const TabIcon = tab.icon;
                    const isActive = activePreview === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActivePreview(tab.id)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                          isActive
                            ? 'bg-amber-400 text-slate-950 shadow-sm'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        <TabIcon size={13} />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Preview Body */}
              <div className="p-5 sm:p-7">
                {activePreview === 'front-office' && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    <div className="lg:col-span-8 space-y-4">
                      <div className="grid grid-cols-3 gap-3">
                        <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.07]">
                          <div className="text-[11px] text-slate-400">Occupancy Today</div>
                          <div className="mt-1 text-xl font-bold text-white">86.4%</div>
                          <div className="text-[11px] text-emerald-400 mt-0.5">+6.2% vs last week</div>
                        </div>
                        <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.07]">
                          <div className="text-[11px] text-slate-400">Arrivals / Departures</div>
                          <div className="mt-1 text-xl font-bold text-white">18 / 12</div>
                          <div className="text-[11px] text-amber-300 mt-0.5">4 VIP check-ins</div>
                        </div>
                        <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.07]">
                          <div className="text-[11px] text-slate-400">ADR (Today)</div>
                          <div className="mt-1 text-xl font-bold text-white">8,450 ETB</div>
                          <div className="text-[11px] text-slate-400 mt-0.5">RevPAR 7,300 ETB</div>
                        </div>
                      </div>

                      <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/[0.07]">
                        <div className="flex items-center justify-between mb-3">
                          <span className="text-xs font-semibold text-white">Live Room Rack — Wing A</span>
                          <span className="text-[11px] font-mono text-slate-400">Auto-synced with Housekeeping</span>
                        </div>
                        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                          {[
                            { num: '101', status: 'Occupied', cls: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300' },
                            { num: '102', status: 'Clean', cls: 'bg-sky-500/15 border-sky-500/30 text-sky-300' },
                            { num: '103', status: 'Inspect', cls: 'bg-amber-400/15 border-amber-400/30 text-amber-300' },
                            { num: '104', status: 'Occupied', cls: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300' },
                            { num: '105', status: 'VIP Due', cls: 'bg-purple-500/15 border-purple-500/30 text-purple-300' },
                            { num: '106', status: 'Clean', cls: 'bg-sky-500/15 border-sky-500/30 text-sky-300' },
                          ].map((room) => (
                            <div key={room.num} className={`p-2.5 rounded-xl border text-center ${room.cls}`}>
                              <div className="text-xs font-bold font-mono">{room.num}</div>
                              <div className="text-[10px] opacity-90 mt-0.5">{room.status}</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="lg:col-span-4 p-4 rounded-2xl bg-white/[0.03] border border-white/[0.07] flex flex-col justify-between">
                      <div>
                        <div className="text-xs font-semibold text-white mb-3">Folio & Night Audit Ready</div>
                        <div className="space-y-2.5 text-xs">
                          <div className="flex justify-between text-slate-300">
                            <span>Room 101 · Deluxe King</span>
                            <span className="font-mono text-white">24,000 ETB</span>
                          </div>
                          <div className="flex justify-between text-slate-300">
                            <span>F&B Room Charge #408</span>
                            <span className="font-mono text-white">2,850 ETB</span>
                          </div>
                          <div className="flex justify-between text-slate-300">
                            <span>ERCA VAT (15%)</span>
                            <span className="font-mono text-amber-300">4,027.50 ETB</span>
                          </div>
                        </div>
                      </div>
                      <div className="mt-4 pt-3 border-t border-white/[0.07] flex items-center justify-between">
                        <span className="text-[11px] text-emerald-400 flex items-center gap-1">
                          <CheckCircle2 size={12} /> Telebirr / Chapa Settled
                        </span>
                        <Link to="/login?demo=1" className="text-[11px] font-semibold text-amber-300 hover:text-amber-200 flex items-center gap-0.5">
                          Open Demo <ChevronRight size={12} />
                        </Link>
                      </div>
                    </div>
                  </div>
                )}

                {activePreview === 'fb-kds' && (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {[
                      { table: 'Table 04 · Terrace', time: '4m ago', items: ['2× Tibs Special', '1× Tej Carafe', '1× Shiro Claypot'], status: 'Preparing', badge: 'bg-amber-400/15 text-amber-300 border-amber-400/30' },
                      { table: 'Room 204 · Room Service', time: '2m ago', items: ['1× Club Sandwich', '2× Macchiato', '1× Fresh Mango Juice'], status: 'Fired to KDS', badge: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
                      { table: 'Table 11 · Lounge', time: 'Ready', items: ['3× Grilled Nile Perch', '2× Injera Platter'], status: 'Ready to Serve', badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
                    ].map((ticket) => (
                      <div key={ticket.table} className="p-4 rounded-2xl bg-white/[0.03] border border-white/[0.08] space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-white">{ticket.table}</span>
                          <span className="text-[11px] font-mono text-slate-400 flex items-center gap-1">
                            <Clock size={11} /> {ticket.time}
                          </span>
                        </div>
                        <ul className="space-y-1.5 text-xs text-slate-300">
                          {ticket.items.map((item) => (
                            <li key={item} className="flex items-center gap-2">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-400/70" />
                              {item}
                            </li>
                          ))}
                        </ul>
                        <div className="pt-2 border-t border-white/[0.07] flex items-center justify-between">
                          <span className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold ${ticket.badge}`}>
                            {ticket.status}
                          </span>
                          <span className="text-[11px] text-slate-400">Auto-deducts stock</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {activePreview === 'finance' && (
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
                    <div className="md:col-span-7 p-4 rounded-2xl bg-white/[0.03] border border-white/[0.07] space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-white">Double-Entry General Ledger & ERCA VAT</span>
                        <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 text-[10px] font-mono">Balanced</span>
                      </div>
                      <div className="space-y-2 text-xs">
                        {[
                          { acct: '1010 · Cash & Bank (Chapa / Telebirr)', dr: '148,500 ETB', cr: '—' },
                          { acct: '4000 · Rooms & F&B Revenue', dr: '—', cr: '129,130 ETB' },
                          { acct: '2150 · Output VAT Payable (15% ERCA)', dr: '—', cr: '19,370 ETB' },
                        ].map((row) => (
                          <div key={row.acct} className="grid grid-cols-12 py-2 px-3 rounded-xl bg-black/30 border border-white/[0.05]">
                            <span className="col-span-6 text-slate-300 truncate">{row.acct}</span>
                            <span className="col-span-3 text-right font-mono text-emerald-300">{row.dr}</span>
                            <span className="col-span-3 text-right font-mono text-amber-300">{row.cr}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="md:col-span-5 p-4 rounded-2xl bg-white/[0.03] border border-white/[0.07] flex flex-col justify-between">
                      <div>
                        <div className="text-xs font-semibold text-white">Payment Gateway Settlement</div>
                        <p className="text-[11px] text-slate-400 mt-1">Real-time webhook reconciliation into guest folios.</p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          {['Chapa', 'ArifPay', 'Telebirr', 'Bank Transfer'].map((gw) => (
                            <span key={gw} className="px-2.5 py-1 rounded-lg bg-white/[0.05] border border-white/10 text-[11px] font-medium text-slate-200">
                              {gw}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div className="mt-4 text-[11px] text-slate-400 flex items-center gap-1.5">
                        <ShieldCheck size={14} className="text-emerald-400" />
                        Immutable audit trail on every journal & void
                      </div>
                    </div>
                  </div>
                )}

                {activePreview === 'guest-portal' && (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/[0.08] space-y-2">
                      <div className="text-xs font-bold text-amber-300 font-mono">01 · DIRECT BOOKING</div>
                      <div className="text-sm font-bold text-white">Commission-Free Engine</div>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        Guests book directly on <span className="text-slate-200 font-mono">yourhotel.seledabet.com</span> with instant Chapa, ArifPay, or Telebirr checkout.
                      </p>
                    </div>
                    <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/[0.08] space-y-2">
                      <div className="text-xs font-bold text-amber-300 font-mono">02 · DIGITAL CHECK-IN</div>
                      <div className="text-sm font-bold text-white">Mobile Key & Requests</div>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        Pre-arrival check-in, digital room key, housekeeping & maintenance requests, and live folio viewing.
                      </p>
                    </div>
                    <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/[0.08] space-y-2">
                      <div className="text-xs font-bold text-amber-300 font-mono">03 · IN-STAY DINING & SPA</div>
                      <div className="text-sm font-bold text-white">One-Tap Room Charge</div>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        Room service ordering, table reservations, and spa bookings sync straight to F&B KDS and guest folios.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Ecosystem & Compliance Strip */}
      <section className="py-7 border-b border-white/[0.06] bg-white/[0.015]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-wrap items-center justify-center sm:justify-between gap-4 text-xs text-slate-400">
          <span className="font-mono uppercase tracking-widest text-slate-500">Ready Out of the Box</span>
          <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-6">
            {['Chapa Checkout', 'ArifPay', 'Telebirr', 'ERCA VAT Compliant', 'Isolated Subdomains', '99.9% Uptime SLA'].map((item) => (
              <span key={item} className="inline-flex items-center gap-1.5 text-slate-300 font-medium">
                <CheckCircle2 size={13} className="text-amber-400 shrink-0" />
                {item}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* Modules */}
      <section id="modules" className="py-20 sm:py-24 border-b border-white/[0.06]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12">
            <div className="max-w-2xl">
              <span className="text-xs font-mono uppercase tracking-[0.2em] text-amber-400 font-semibold">
                {config.modulesEyebrow}
              </span>
              <h2 className="mt-2.5 text-3xl sm:text-4xl font-serif font-bold text-white">
                {config.modulesTitle}
              </h2>
              <p className="mt-3 text-slate-400 text-sm sm:text-base leading-relaxed">
                {config.modulesSubtitle}
              </p>
            </div>
            <Link
              to="/login?demo=1"
              className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-amber-300 hover:text-amber-200 shrink-0"
            >
              Explore all 18+ portals in Demo <ArrowRight size={15} />
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {config.modules.map((mod, idx) => {
              const Icon = MODULE_ICON_MAP[mod.icon] || Hotel;
              return (
                <div
                  key={mod.id}
                  className="group relative p-6 rounded-2xl bg-gradient-to-b from-white/[0.04] to-white/[0.015] border border-white/[0.08] hover:border-amber-400/40 transition-all duration-300 hover:-translate-y-0.5"
                >
                  <div className="flex items-center justify-between mb-5">
                    <div className="w-11 h-11 rounded-xl bg-amber-400/10 border border-amber-400/20 flex items-center justify-center text-amber-400 group-hover:bg-amber-400/15 group-hover:scale-105 transition">
                      <Icon size={20} />
                    </div>
                    <span className="text-[11px] font-mono text-slate-600 group-hover:text-amber-400/70 transition">
                      0{idx + 1}
                    </span>
                  </div>
                  <h3 className="text-lg font-bold text-white group-hover:text-amber-200 transition">{mod.title}</h3>
                  <p className="mt-2 text-sm text-slate-400 leading-relaxed">{mod.desc}</p>
                </div>
              );
            })}
          </div>

          {/* 3-Step Onboarding Strip */}
          <div className="mt-14 p-6 sm:p-8 rounded-3xl bg-white/[0.025] border border-white/[0.08] grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              { step: 'Step 01', title: 'Claim Your Subdomain', desc: 'Pick yourhotel.seledabet.com and select the plan that fits your room count.' },
              { step: 'Step 02', title: 'Guided Provisioning', desc: 'We configure your properties, room types, ERCA VAT rules, and Chapa/Telebirr keys.' },
              { step: 'Step 03', title: 'Train & Go Live in 24h', desc: 'Your Front Office, F&B, Housekeeping, and Finance teams launch on one unified cloud.' },
            ].map((item) => (
              <div key={item.step} className="flex items-start gap-3.5">
                <div className="px-2.5 py-1 rounded-lg bg-amber-400/10 border border-amber-400/25 text-amber-300 text-[11px] font-mono font-bold shrink-0">
                  {item.step}
                </div>
                <div>
                  <div className="text-sm font-bold text-white">{item.title}</div>
                  <p className="mt-1 text-xs text-slate-400 leading-relaxed">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="py-20 sm:py-24 border-b border-white/[0.06] bg-white/[0.015]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12">
            <div>
              <span className="text-xs font-mono uppercase tracking-[0.2em] text-amber-400 font-semibold">
                {config.pricingEyebrow}
              </span>
              <h2 className="mt-2.5 text-3xl sm:text-4xl font-serif font-bold text-white">
                {config.pricingTitle}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {/* Billing toggle */}
              <div className="inline-flex p-1 rounded-xl bg-[#0D1322] border border-white/10 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => { setBillingCycle('monthly'); setUserChangedToggles(true); }}
                  className={`px-3.5 py-2 rounded-lg transition cursor-pointer ${
                    billingCycle === 'monthly' ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-white'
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
                  Annual
                  {config.annualDiscountPercent > 0 && (
                    <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                      billingCycle === 'annual' ? 'bg-slate-950/20 text-slate-950' : 'bg-emerald-500/15 text-emerald-300'
                    }`}>
                      Save {config.annualDiscountPercent}%
                    </span>
                  )}
                </button>
              </div>

              {/* Currency toggle */}
              <div className="inline-flex p-1 rounded-xl bg-[#0D1322] border border-white/10 text-xs font-mono font-bold">
                {(['ETB', 'USD'] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => { setCurrency(c); setUserChangedToggles(true); }}
                    className={`px-3 py-2 rounded-lg transition cursor-pointer ${
                      currency === c ? 'bg-indigo-500 text-white shadow-sm' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div
            className={`grid grid-cols-1 ${
              config.plans.length === 2
                ? 'lg:grid-cols-2'
                : config.plans.length === 1
                ? 'lg:grid-cols-1 max-w-xl mx-auto'
                : 'lg:grid-cols-3'
            } gap-6 items-stretch`}
          >
            {config.plans.map((plan) => {
              const isSelected = selectedPlan === plan.id;
              const isFeatured = Boolean(plan.badge);
              return (
                <div
                  key={plan.id}
                  className={`relative rounded-3xl p-7 border flex flex-col justify-between transition-all duration-300 ${
                    isFeatured
                      ? 'bg-gradient-to-b from-amber-400/[0.08] via-[#0D1322] to-[#0D1322] border-amber-400/60 shadow-2xl shadow-amber-500/10'
                      : isSelected
                      ? 'bg-[#0D1322] border-amber-400/40'
                      : 'bg-[#0D1322]/70 border-white/[0.08] hover:border-white/20'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xl font-bold text-white">{plan.name}</h3>
                      {plan.badge ? (
                        <span className="px-2.5 py-1 rounded-full bg-amber-400 text-slate-950 text-[10px] font-extrabold uppercase tracking-wider">
                          {plan.badge}
                        </span>
                      ) : isSelected ? (
                        <span className="px-2.5 py-1 rounded-full bg-white/10 text-amber-300 text-[10px] font-bold uppercase tracking-wider">
                          Selected
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1.5 text-xs text-slate-400">{plan.tagline}</p>

                    <div className="mt-6 flex items-baseline gap-2 flex-wrap">
                      <span className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
                        {formatPrice(plan)}
                      </span>
                      <span className="text-xs text-slate-400">/ month</span>
                      {billingCycle === 'annual' && config.annualDiscountPercent > 0 && (
                        <span className="text-xs text-slate-500 line-through font-mono">
                          {formatMonthlyBase(plan)}
                        </span>
                      )}
                    </div>
                    <p className="mt-2 text-xs font-mono text-amber-300">{plan.limits}</p>

                    <ul className="mt-6 space-y-3 border-t border-white/[0.08] pt-6">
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
                    className={`mt-8 w-full py-3 rounded-xl text-sm font-bold transition cursor-pointer flex items-center justify-center gap-2 ${
                      isFeatured || isSelected
                        ? 'bg-gradient-to-r from-amber-400 to-amber-300 hover:from-amber-300 hover:to-amber-200 text-slate-950 shadow-lg shadow-amber-500/15'
                        : 'bg-white/[0.07] hover:bg-white/[0.12] text-white border border-white/10'
                    }`}
                  >
                    <span>{plan.ctaLabel || `Subscribe to ${plan.name}`}</span>
                    <ArrowRight size={15} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Subscribe & Contact */}
      <section id="subscribe" className="py-20 sm:py-24">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          {/* Contact Info */}
          <div id="contact" className={`${config.subscribeEnabled ? 'lg:col-span-5' : 'lg:col-span-12 max-w-2xl mx-auto'} space-y-6`}>
            <div>
              <span className="text-xs font-mono uppercase tracking-[0.2em] text-amber-400 font-semibold">
                {config.contactEyebrow}
              </span>
              <h2 className="mt-2.5 text-3xl font-serif font-bold text-white">
                {config.contactTitle}
              </h2>
              <p className="mt-3 text-sm text-slate-400 leading-relaxed">
                {config.contactDescription}
              </p>
            </div>

            <div className="space-y-4 bg-[#0D1322] border border-white/[0.08] rounded-2xl p-6">
              <div className="flex items-start gap-3.5">
                <div className="w-9 h-9 rounded-xl bg-amber-400/10 border border-amber-400/20 flex items-center justify-center text-amber-400 shrink-0">
                  <Mail size={16} />
                </div>
                <div>
                  <div className="text-[11px] text-slate-400 uppercase tracking-wider font-mono">Email</div>
                  <a href={`mailto:${config.contactEmail}`} className="text-sm font-semibold text-white hover:text-amber-300 transition">
                    {config.contactEmail}
                  </a>
                </div>
              </div>
              <div className="flex items-start gap-3.5">
                <div className="w-9 h-9 rounded-xl bg-amber-400/10 border border-amber-400/20 flex items-center justify-center text-amber-400 shrink-0">
                  <Phone size={16} />
                </div>
                <div>
                  <div className="text-[11px] text-slate-400 uppercase tracking-wider font-mono">Phone / Sales</div>
                  <a href={`tel:${config.contactPhone}`} className="text-sm font-semibold text-white hover:text-amber-300 transition">
                    {config.contactPhone}
                  </a>
                </div>
              </div>
              <div className="flex items-start gap-3.5">
                <div className="w-9 h-9 rounded-xl bg-amber-400/10 border border-amber-400/20 flex items-center justify-center text-amber-400 shrink-0">
                  <MapPin size={16} />
                </div>
                <div>
                  <div className="text-[11px] text-slate-400 uppercase tracking-wider font-mono">Office</div>
                  <div className="text-sm font-semibold text-white">
                    {config.contactAddress}
                  </div>
                </div>
              </div>
              {config.slaNote && (
                <div className="flex items-start gap-3 pt-4 border-t border-white/[0.08]">
                  <ShieldCheck size={18} className="text-emerald-400 shrink-0 mt-0.5" />
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {config.slaNote}
                  </p>
                </div>
              )}
            </div>

            <div className="p-5 rounded-2xl bg-gradient-to-r from-amber-400/10 to-transparent border border-amber-400/20 flex items-center justify-between gap-4">
              <div>
                <div className="text-xs font-bold text-white flex items-center gap-1.5">
                  <Zap size={14} className="text-amber-400" /> Want to test before subscribing?
                </div>
                <p className="text-xs text-slate-400 mt-0.5">Explore all modules with sample hotel data.</p>
              </div>
              <Link
                to="/login?demo=1"
                className="px-3.5 py-2 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/35 text-xs font-bold text-amber-300 shrink-0 transition"
              >
                Try Demo
              </Link>
            </div>
          </div>

          {/* Subscription Form */}
          {config.subscribeEnabled && (
            <div className="lg:col-span-7 bg-[#0D1322] border border-white/[0.09] rounded-3xl p-6 sm:p-8 shadow-2xl shadow-black/40">
              {referenceId ? (
                <div className="py-10 text-center space-y-4">
                  <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 mx-auto">
                    <CheckCircle2 size={28} />
                  </div>
                  <h3 className="text-2xl font-serif font-bold text-white">Subscription Request Received</h3>
                  <p className="text-sm text-slate-300 max-w-md mx-auto">
                    Thank you, <strong>{contactName}</strong>. Our onboarding team will contact <strong>{email}</strong> shortly to provision your{' '}
                    <strong>{selectedPlanObj?.name || selectedPlan}</strong> workspace.
                  </p>
                  <div className="inline-block px-4 py-2 rounded-xl bg-black/40 border border-white/10 text-xs font-mono text-amber-300">
                    Reference: {referenceId}
                  </div>
                  <div>
                    <button
                      type="button"
                      onClick={() => { setReferenceId(null); setNotes(''); }}
                      className="mt-2 px-5 py-2.5 text-xs font-semibold text-slate-300 hover:text-white border border-white/15 rounded-xl cursor-pointer transition"
                    >
                      Submit another inquiry
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
                    <div>
                      <h3 className="text-lg font-bold text-white">{config.formTitle}</h3>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Selected:{' '}
                        <strong className="text-amber-300">{selectedPlanObj?.name || selectedPlan}</strong>{' '}
                        ({billingCycle === 'annual' ? 'Annual' : 'Monthly'}
                        {selectedPlanObj ? ` · ${formatPrice(selectedPlanObj)}/mo` : ''})
                      </p>
                    </div>
                    <div className="w-10 h-10 rounded-xl bg-amber-400/10 border border-amber-400/20 flex items-center justify-center text-amber-400">
                      <Building2 size={18} />
                    </div>
                  </div>

                  {submitError && (
                    <div className="p-3.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-200 text-xs flex items-center gap-2">
                      <AlertCircle size={16} className="shrink-0 text-rose-400" />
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
                        className="w-full px-3.5 py-2.5 bg-[#070B14] border border-white/10 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-400/15 transition"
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
                        className="w-full px-3.5 py-2.5 bg-[#070B14] border border-white/10 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-400/15 transition"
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
                        className="w-full px-3.5 py-2.5 bg-[#070B14] border border-white/10 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-400/15 transition"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-300">Phone Number</label>
                      <input
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+251 911 000 000"
                        className="w-full px-3.5 py-2.5 bg-[#070B14] border border-white/10 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-400/15 transition"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-300">Preferred Subdomain</label>
                      <div className="flex items-center bg-[#070B14] border border-white/10 rounded-xl overflow-hidden focus-within:border-amber-400 focus-within:ring-2 focus-within:ring-amber-400/15 transition">
                        <input
                          type="text"
                          value={subdomain}
                          onChange={(e) => setSubdomain(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                          placeholder="yourhotel"
                          className="flex-1 min-w-0 px-3.5 py-2.5 bg-transparent text-sm text-white placeholder-slate-500 focus:outline-none"
                        />
                        <span className="px-3 text-xs font-mono text-amber-300/90 bg-white/[0.04] py-2.5 border-l border-white/10">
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
                          className="px-3 py-2.5 bg-[#070B14] border border-white/10 rounded-xl text-sm text-white focus:outline-none focus:border-amber-400"
                        >
                          {config.plans.map((p) => (
                            <option key={p.id} value={p.id}>{p.name}</option>
                          ))}
                        </select>
                        <select
                          value={propertyCount}
                          onChange={(e) => setPropertyCount(e.target.value)}
                          className="px-3 py-2.5 bg-[#070B14] border border-white/10 rounded-xl text-sm text-white focus:outline-none focus:border-amber-400"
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
                      className="w-full px-3.5 py-2.5 bg-[#070B14] border border-white/10 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-400/15 transition"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-3.5 bg-gradient-to-r from-amber-400 to-amber-300 hover:from-amber-300 hover:to-amber-200 disabled:opacity-60 text-slate-950 font-bold text-sm rounded-xl transition flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-amber-500/20"
                  >
                    {submitting ? (
                      <>
                        <Loader2 size={16} className="animate-spin" /> Submitting...
                      </>
                    ) : (
                      <>
                        {config.submitButtonLabel} <ArrowRight size={16} />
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
      <footer className="border-t border-white/[0.07] bg-[#050810] py-10 text-xs text-slate-500">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <span className="font-serif font-bold text-sm text-white">
              {brandName} <span className="text-amber-400">ERP</span>
            </span>
            <span className="text-slate-600">·</span>
            <span>© {new Date().getFullYear()} {config.footerText}</span>
          </div>
          <div className="flex items-center gap-6">
            <a href="#preview" className="hover:text-slate-300 transition">Platform</a>
            <a href="#modules" className="hover:text-slate-300 transition">Modules</a>
            <a href="#pricing" className="hover:text-slate-300 transition">Pricing</a>
            <a href="#contact" className="hover:text-slate-300 transition">Contact</a>
            <Link to="/login?demo=1" className="text-amber-400 hover:text-amber-300 transition font-semibold">
              Live Demo
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
