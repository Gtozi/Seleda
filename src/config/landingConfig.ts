/**
 * Shared configuration types and defaults for the public landing page (www.seledabet.com).
 * Managed from admin.seledabet.com (SuperAdminPortal → Website) and served via /api/public/settings.
 */

export type LandingModuleIcon =
  | 'hotel'
  | 'globe'
  | 'utensils'
  | 'credit-card'
  | 'wrench'
  | 'users'
  | 'shield'
  | 'trending-up'
  | 'sparkles'
  | 'building'
  | 'layers'
  | 'lock';

export type LandingBillingCycle = 'monthly' | 'annual';
export type LandingCurrency = 'ETB' | 'USD';

export interface LandingStat {
  label: string;
  value: string;
}

export interface LandingModule {
  id: string;
  icon: LandingModuleIcon;
  title: string;
  desc: string;
}

export interface LandingPricingPlan {
  id: string;
  name: string;
  tagline: string;
  badge?: string;
  monthlyEtb: number;
  monthlyUsd: number;
  limits: string;
  features: string[];
  ctaLabel?: string;
}

export interface LandingConfig {
  // Header & Brand
  brandTagline: string;
  showSignIn: boolean;
  signInLabel: string;
  headerCtaLabel: string;

  // Hero
  heroBadge: string;
  heroTitle: string;
  heroSubtitle: string;
  heroPrimaryCta: string;
  heroSecondaryCta: string;
  heroStats: LandingStat[];

  // Modules Section
  modulesEyebrow: string;
  modulesTitle: string;
  modulesSubtitle: string;
  modules: LandingModule[];

  // Pricing Section
  pricingEyebrow: string;
  pricingTitle: string;
  annualDiscountPercent: number;
  defaultCurrency: LandingCurrency;
  defaultBillingCycle: LandingBillingCycle;
  plans: LandingPricingPlan[];

  // Contact & Onboarding Section
  contactEyebrow: string;
  contactTitle: string;
  contactDescription: string;
  contactEmail: string;
  contactPhone: string;
  contactAddress: string;
  slaNote: string;
  subscribeEnabled: boolean;
  formTitle: string;
  submitButtonLabel: string;

  // Footer
  footerText: string;
}

export const DEFAULT_LANDING_CONFIG: LandingConfig = {
  brandTagline: 'Hospitality Cloud',
  showSignIn: true,
  signInLabel: 'Sign In',
  headerCtaLabel: 'Get Started',

  heroBadge: 'Built for Hotels, Resorts & Hospitality Groups',
  heroTitle: 'One Unified Cloud ERP for Every Department in Your Hotel',
  heroSubtitle:
    'Run Front Office, Direct Online Booking, Guest Portal, F&B POS & Kitchen Display, Housekeeping, Engineering, Finance with ERCA VAT, HR & Payroll, and Executive BI — all on your own yourhotel.seledabet.com workspace.',
  heroPrimaryCta: 'Start Your Subscription',
  heroSecondaryCta: 'Compare Plans',
  heroStats: [
    { label: 'Integrated Portals', value: '18+ Departments' },
    { label: 'Payment Gateways', value: 'Chapa, ArifPay, Telebirr' },
    { label: 'Multi-Property', value: 'Isolated Subdomains' },
    { label: 'Compliance', value: 'ERCA VAT & Audit Logs' },
  ],

  modulesEyebrow: 'Platform Architecture',
  modulesTitle: 'Everything connected in real time',
  modulesSubtitle:
    'Eliminate disconnected spreadsheets and separate POS/PMS vendors. Every room charge, stock movement, and payment flows automatically into finance and executive dashboards.',
  modules: [
    {
      id: 'front-office',
      icon: 'hotel',
      title: 'Front Office & PMS',
      desc: 'Reservations, group blocks, auto room assignment, folios, split billing, night audit, and digital check-in.',
    },
    {
      id: 'direct-booking',
      icon: 'globe',
      title: 'Direct Booking & Guest Portal',
      desc: 'Your own <hotel>.seledabet.com website with commission-free room booking, Chapa/ArifPay/Telebirr, and guest self-service.',
    },
    {
      id: 'fb-pos-kds',
      icon: 'utensils',
      title: 'F&B, POS & KDS',
      desc: 'Restaurant & bar POS, table management, live Kitchen Display System, recipe costing, and room-charge posting.',
    },
    {
      id: 'finance-vat',
      icon: 'credit-card',
      title: 'Finance & ERCA VAT',
      desc: 'Double-entry GL, AP/AR, treasury, bank reconciliation, multi-property financial statements, and ERCA VAT compliance.',
    },
    {
      id: 'hk-engineering',
      icon: 'wrench',
      title: 'Housekeeping & Engineering',
      desc: 'Real-time room inspection queues, deep-cleaning schedules, maintenance work orders, and spare-parts tracking.',
    },
    {
      id: 'hr-bi',
      icon: 'users',
      title: 'HR, Payroll & Executive BI',
      desc: 'Employee lifecycle, shift scheduling, automated payroll, procurement workflows, and real-time executive KPIs.',
    },
  ],

  pricingEyebrow: 'Subscription Pricing',
  pricingTitle: 'Transparent plans that scale with your properties',
  annualDiscountPercent: 20,
  defaultCurrency: 'ETB',
  defaultBillingCycle: 'annual',
  plans: [
    {
      id: 'starter',
      name: 'Starter',
      tagline: 'For boutique lodges & guesthouses',
      monthlyEtb: 14900,
      monthlyUsd: 119,
      limits: '1 Property · Up to 25 Rooms',
      features: [
        'Front Office, Reservations & Night Audit',
        'Branded Direct Booking Engine & Guest Portal',
        'Housekeeping Task & Room Status Board',
        'Chapa, ArifPay & Telebirr Checkout Ready',
        'Standard Daily & Occupancy Reports',
      ],
      ctaLabel: 'Subscribe to Starter',
    },
    {
      id: 'growth',
      name: 'Growth',
      tagline: 'For full-service hotels & resorts',
      badge: 'Most Popular',
      monthlyEtb: 34900,
      monthlyUsd: 279,
      limits: 'Up to 3 Properties · Up to 120 Rooms',
      features: [
        'Everything in Starter',
        'F&B POS, Kitchen Display (KDS) & Room Service',
        'Finance, General Ledger & ERCA VAT Reporting',
        'Unified Inventory, Dynamic Par & Procurement',
        'Engineering Work Orders & Preventive Maintenance',
        'Multi-Property Switcher & Role-Based Access',
      ],
      ctaLabel: 'Subscribe to Growth',
    },
    {
      id: 'enterprise',
      name: 'Enterprise',
      tagline: 'For hospitality groups & chains',
      monthlyEtb: 69900,
      monthlyUsd: 549,
      limits: 'Unlimited Properties & Rooms',
      features: [
        'Everything in Growth',
        'HR, Ethiopian Payroll, Shifts & Attendance',
        'Revenue Management (RMS) & Dynamic Pricing',
        'Executive BI Command Center & Forecasting',
        'Sales, CRM, Banquets & Group Allotments',
        'Dedicated Onboarding, SLA & Custom Domain',
      ],
      ctaLabel: 'Subscribe to Enterprise',
    },
  ],

  contactEyebrow: 'Contact & Onboarding',
  contactTitle: 'Launch your hotel workspace in 24 hours',
  contactDescription:
    'Submit your subscription request and our onboarding team will provision your dedicated subdomain, configure your properties and tax rules, and activate Chapa / ArifPay / Telebirr.',
  contactEmail: 'info@seledabet.com',
  contactPhone: '',
  contactAddress: 'Addis Ababa, Ethiopia',
  slaNote: 'Includes free data migration assistance, staff training, and 99.9% uptime SLA.',
  subscribeEnabled: true,
  formTitle: 'Request Subscription & Provisioning',
  submitButtonLabel: 'Submit Subscription Request',

  footerText: 'Hospitality Cloud Platform',
};

const str = (v: unknown, fallback: string): string =>
  typeof v === 'string' && v.trim().length > 0 ? v : fallback;

export function mergeLandingConfig(raw: unknown): LandingConfig {
  if (!raw || typeof raw !== 'object') return DEFAULT_LANDING_CONFIG;
  const r = raw as Record<string, any>;

  const heroStats: LandingStat[] = Array.isArray(r.heroStats) && r.heroStats.length > 0
    ? r.heroStats
        .filter((s: any) => s && typeof s === 'object')
        .map((s: any) => ({
          label: String(s.label ?? ''),
          value: String(s.value ?? ''),
        }))
    : DEFAULT_LANDING_CONFIG.heroStats;

  const modules: LandingModule[] = Array.isArray(r.modules) && r.modules.length > 0
    ? r.modules
        .filter((m: any) => m && typeof m === 'object')
        .map((m: any, idx: number) => ({
          id: String(m.id || `mod-${idx}`),
          icon: (m.icon || 'hotel') as LandingModuleIcon,
          title: String(m.title ?? ''),
          desc: String(m.desc ?? ''),
        }))
    : DEFAULT_LANDING_CONFIG.modules;

  const plans: LandingPricingPlan[] = Array.isArray(r.plans) && r.plans.length > 0
    ? r.plans
        .filter((p: any) => p && typeof p === 'object')
        .map((p: any, idx: number) => ({
          id: String(p.id || `plan-${idx}`),
          name: String(p.name ?? 'Plan'),
          tagline: String(p.tagline ?? ''),
          badge: typeof p.badge === 'string' && p.badge.trim() ? p.badge.trim() : undefined,
          monthlyEtb: Number.isFinite(Number(p.monthlyEtb)) ? Number(p.monthlyEtb) : 0,
          monthlyUsd: Number.isFinite(Number(p.monthlyUsd)) ? Number(p.monthlyUsd) : 0,
          limits: String(p.limits ?? ''),
          features: Array.isArray(p.features) ? p.features.map((f: any) => String(f)) : [],
          ctaLabel: typeof p.ctaLabel === 'string' && p.ctaLabel.trim() ? p.ctaLabel.trim() : undefined,
        }))
    : DEFAULT_LANDING_CONFIG.plans;

  const discount = Number(r.annualDiscountPercent);

  return {
    brandTagline: str(r.brandTagline, DEFAULT_LANDING_CONFIG.brandTagline),
    showSignIn: typeof r.showSignIn === 'boolean' ? r.showSignIn : DEFAULT_LANDING_CONFIG.showSignIn,
    signInLabel: str(r.signInLabel, DEFAULT_LANDING_CONFIG.signInLabel),
    headerCtaLabel: str(r.headerCtaLabel, DEFAULT_LANDING_CONFIG.headerCtaLabel),

    heroBadge: str(r.heroBadge, DEFAULT_LANDING_CONFIG.heroBadge),
    heroTitle: str(r.heroTitle, DEFAULT_LANDING_CONFIG.heroTitle),
    heroSubtitle: str(r.heroSubtitle, DEFAULT_LANDING_CONFIG.heroSubtitle),
    heroPrimaryCta: str(r.heroPrimaryCta, DEFAULT_LANDING_CONFIG.heroPrimaryCta),
    heroSecondaryCta: str(r.heroSecondaryCta, DEFAULT_LANDING_CONFIG.heroSecondaryCta),
    heroStats,

    modulesEyebrow: str(r.modulesEyebrow, DEFAULT_LANDING_CONFIG.modulesEyebrow),
    modulesTitle: str(r.modulesTitle, DEFAULT_LANDING_CONFIG.modulesTitle),
    modulesSubtitle: str(r.modulesSubtitle, DEFAULT_LANDING_CONFIG.modulesSubtitle),
    modules,

    pricingEyebrow: str(r.pricingEyebrow, DEFAULT_LANDING_CONFIG.pricingEyebrow),
    pricingTitle: str(r.pricingTitle, DEFAULT_LANDING_CONFIG.pricingTitle),
    annualDiscountPercent: Number.isFinite(discount) && discount >= 0 && discount <= 90
      ? discount
      : DEFAULT_LANDING_CONFIG.annualDiscountPercent,
    defaultCurrency: r.defaultCurrency === 'USD' ? 'USD' : 'ETB',
    defaultBillingCycle: r.defaultBillingCycle === 'monthly' ? 'monthly' : 'annual',
    plans,

    contactEyebrow: str(r.contactEyebrow, DEFAULT_LANDING_CONFIG.contactEyebrow),
    contactTitle: str(r.contactTitle, DEFAULT_LANDING_CONFIG.contactTitle),
    contactDescription: str(r.contactDescription, DEFAULT_LANDING_CONFIG.contactDescription),
    contactEmail: str(r.contactEmail, DEFAULT_LANDING_CONFIG.contactEmail),
    contactPhone: typeof r.contactPhone === 'string' ? r.contactPhone.trim() : DEFAULT_LANDING_CONFIG.contactPhone,
    contactAddress: str(r.contactAddress, DEFAULT_LANDING_CONFIG.contactAddress),
    slaNote: str(r.slaNote, DEFAULT_LANDING_CONFIG.slaNote),
    subscribeEnabled: typeof r.subscribeEnabled === 'boolean' ? r.subscribeEnabled : DEFAULT_LANDING_CONFIG.subscribeEnabled,
    formTitle: str(r.formTitle, DEFAULT_LANDING_CONFIG.formTitle),
    submitButtonLabel: str(r.submitButtonLabel, DEFAULT_LANDING_CONFIG.submitButtonLabel),

    footerText: str(r.footerText, DEFAULT_LANDING_CONFIG.footerText),
  };
}
