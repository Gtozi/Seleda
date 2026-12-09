/**
 * Shared registry of subdomain PublicPortal tab heroes.
 * Used by PublicPortal (rendering), PropertyPublicProfile (Sales editor),
 * and backend public/sales routes (validation & normalization).
 */

export interface TabHeroConfig {
  imageUrl?: string;
  title?: string;
  subtitle?: string;
  eyebrow?: string;
}

export type PublicTabHeroKey =
  | 'home'
  | 'booking'
  | 'gallery'
  | 'properties'
  | 'reviews'
  | 'dining'
  | 'spa'
  | 'experiences'
  | 'transport'
  | 'meetings'
  | 'weddings'
  | 'offers'
  | 'packages'
  | 'contact'
  | 'support';

export type TabHeroesMap = Partial<Record<PublicTabHeroKey, TabHeroConfig>>;

export interface PublicTabHeroMeta {
  key: PublicTabHeroKey;
  label: string;
  group: string;
  sectionParam?: string;
  defaultImage: string;
  defaultTitle: string;
  defaultSubtitle: string;
  defaultEyebrow: string;
  gradient: string;
}

const unsplash = (id: string) => `https://images.unsplash.com/${id}?auto=format&fit=crop&q=80&w=1920`;

export const HERO = {
  booking: unsplash('photo-1631049307264-da0ec9d70304'),
  properties: unsplash('photo-1542314831-068cd1dbfeeb'),
  gallery: unsplash('photo-1582719508461-905c673771fd'),
  reviews: unsplash('photo-1571896349842-33c89424de2d'),
  dining: unsplash('photo-1517248135467-4c7edcad34c4'),
  spa: unsplash('photo-1544161515-4ab6ce6db874'),
  experiences: unsplash('photo-1520250497591-112f2f40a3f4'),
  transport: unsplash('photo-1449965408869-eaa3f722e40d'),
  weddings: unsplash('photo-1519741497674-611481863552'),
  meetings: unsplash('photo-1431540015161-0bf868a2d407'),
  offers: unsplash('photo-1414235077428-338989a2e8c0'),
  packages: unsplash('photo-1540555700478-4be289fbecef'),
  contact: unsplash('photo-1423666639041-f56000c27a9a'),
  support: unsplash('photo-1551882547-ff40c63fe5fa'),
} as const;

export const HOME_FALLBACK_HERO = unsplash('photo-1566073771259-6a8506099945');

export const PUBLIC_TAB_HERO_DEFAULTS: PublicTabHeroMeta[] = [
  {
    key: 'home',
    label: 'Home',
    group: 'Home',
    defaultImage: HOME_FALLBACK_HERO,
    defaultTitle: 'Welcome to Our Hotel',
    defaultSubtitle: 'Book direct for the best available rates and personalised service.',
    defaultEyebrow: 'Direct reservations',
    gradient: 'from-stone-900 to-stone-950',
  },
  {
    key: 'booking',
    label: 'Book Rooms',
    group: 'Book Rooms',
    sectionParam: 'booking',
    defaultImage: HERO.booking,
    defaultTitle: 'Find your perfect stay',
    defaultSubtitle: 'Book directly with us for the best available rates and instant confirmation.',
    defaultEyebrow: 'Direct reservations',
    gradient: 'from-amber-700 to-stone-900',
  },
  {
    key: 'gallery',
    label: 'Gallery',
    group: 'Gallery',
    sectionParam: 'gallery',
    defaultImage: HERO.gallery,
    defaultTitle: 'Photo Gallery',
    defaultSubtitle: 'A look at our rooms and properties',
    defaultEyebrow: 'Our spaces',
    gradient: 'from-violet-700 to-purple-900',
  },
  {
    key: 'properties',
    label: 'Properties',
    group: 'Gallery',
    sectionParam: 'properties',
    defaultImage: HERO.properties,
    defaultTitle: 'Our Properties',
    defaultSubtitle: 'Discover our hotels and where to find us',
    defaultEyebrow: 'Where to stay',
    gradient: 'from-indigo-700 to-purple-900',
  },
  {
    key: 'reviews',
    label: 'Reviews',
    group: 'Gallery',
    sectionParam: 'reviews',
    defaultImage: HERO.reviews,
    defaultTitle: 'Guest Reviews',
    defaultSubtitle: 'See what our guests have to say about their stay',
    defaultEyebrow: 'Guest stories',
    gradient: 'from-amber-600 to-orange-800',
  },
  {
    key: 'dining',
    label: 'Dining',
    group: 'Dine & Relax',
    sectionParam: 'restaurant',
    defaultImage: HERO.dining,
    defaultTitle: 'Dining',
    defaultSubtitle: 'Reserve your table at our restaurants and lounges',
    defaultEyebrow: 'Taste the place',
    gradient: 'from-rose-700 to-orange-900',
  },
  {
    key: 'spa',
    label: 'Spa & Wellness',
    group: 'Dine & Relax',
    sectionParam: 'spa',
    defaultImage: HERO.spa,
    defaultTitle: 'Spa & Wellness',
    defaultSubtitle: 'Relax and rejuvenate with our premium spa treatments',
    defaultEyebrow: 'Wellness',
    gradient: 'from-purple-700 to-indigo-900',
  },
  {
    key: 'experiences',
    label: 'Experiences',
    group: 'Dine & Relax',
    sectionParam: 'experiences',
    defaultImage: HERO.experiences,
    defaultTitle: 'Experiences & Activities',
    defaultSubtitle: 'Discover local experiences and adventures — add them when you book your stay',
    defaultEyebrow: 'Beyond the stay',
    gradient: 'from-emerald-700 to-teal-900',
  },
  {
    key: 'transport',
    label: 'Transport',
    group: 'Dine & Relax',
    sectionParam: 'transportation',
    defaultImage: HERO.transport,
    defaultTitle: 'Transportation Services',
    defaultSubtitle: 'Book reliable transportation for your travel needs',
    defaultEyebrow: 'Transfers',
    gradient: 'from-amber-700 to-orange-900',
  },
  {
    key: 'meetings',
    label: 'Meetings',
    group: 'Events',
    sectionParam: 'meetings',
    defaultImage: HERO.meetings,
    defaultTitle: 'Meetings & Events',
    defaultSubtitle: 'Plan your event with our versatile venues and professional team',
    defaultEyebrow: 'Events',
    gradient: 'from-blue-700 to-indigo-900',
  },
  {
    key: 'weddings',
    label: 'Weddings',
    group: 'Events',
    sectionParam: 'weddings',
    defaultImage: HERO.weddings,
    defaultTitle: 'Wedding Planning',
    defaultSubtitle: 'Tell us about your day — our events team will prepare a personalised proposal',
    defaultEyebrow: 'Celebrations',
    gradient: 'from-pink-700 to-rose-900',
  },
  {
    key: 'offers',
    label: 'Offers',
    group: 'Offers',
    sectionParam: 'offers',
    defaultImage: HERO.offers,
    defaultTitle: 'Special Offers',
    defaultSubtitle: 'Exclusive deals for guests who book direct',
    defaultEyebrow: 'Book direct & save',
    gradient: 'from-red-700 to-rose-900',
  },
  {
    key: 'packages',
    label: 'Packages',
    group: 'Offers',
    sectionParam: 'packages',
    defaultImage: HERO.packages,
    defaultTitle: 'Stay Packages',
    defaultSubtitle: 'Enhance your stay — add a package when you book',
    defaultEyebrow: 'Add-ons',
    gradient: 'from-purple-700 to-indigo-900',
  },
  {
    key: 'contact',
    label: 'Contact us',
    group: 'Contact',
    sectionParam: 'contact',
    defaultImage: HERO.contact,
    defaultTitle: 'Contact Us',
    defaultSubtitle: "We're here to help with your stay, events and special requests",
    defaultEyebrow: 'Get in touch',
    gradient: 'from-teal-700 to-cyan-900',
  },
  {
    key: 'support',
    label: 'Help & FAQs',
    group: 'Contact',
    sectionParam: 'support',
    defaultImage: HERO.support,
    defaultTitle: 'Help & Support',
    defaultSubtitle: 'Answers to common questions and our booking policies',
    defaultEyebrow: 'Support',
    gradient: 'from-stone-700 to-stone-950',
  },
];

export const PUBLIC_TAB_HERO_KEYS = new Set<string>(PUBLIC_TAB_HERO_DEFAULTS.map(t => t.key));

/** Normalize and strip empty/unknown entries from a raw tabHeroes object. */
export function sanitizeTabHeroes(raw: unknown): TabHeroesMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: TabHeroesMap = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!PUBLIC_TAB_HERO_KEYS.has(key) || !val || typeof val !== 'object' || Array.isArray(val)) continue;
    const obj = val as Record<string, unknown>;
    const entry: TabHeroConfig = {};
    for (const field of ['imageUrl', 'title', 'subtitle', 'eyebrow'] as const) {
      const v = typeof obj[field] === 'string' ? obj[field].trim() : '';
      if (v) entry[field] = v;
    }
    if (Object.keys(entry).length > 0) {
      out[key as PublicTabHeroKey] = entry;
    }
  }
  return out;
}
