/**
 * Unified Guest Portal
 * Main component integrating all guest portal modules
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams, Navigate } from 'react-router-dom';
import { useSessionTimeout, type SessionLogoutReason } from '../../lib/sessionTimeout';
import { logout } from '../../lib/auth';
import {
  Home,
  User,
  Calendar,
  LogIn,
  Key,
  Bed,
  UtensilsCrossed,
  ChefHat,
  ConciergeBell,
  Car,
  Wrench,
  Sparkles,
  Building,
  Award,
  CreditCard,
  Receipt,
  MessageSquare,
  Bell,
  Star,
  HelpCircle,
  Settings,
  Menu,
  X,
  Lock,
  Loader2
} from 'lucide-react';

// Import all modules
import HomeDashboardModule from './modules/HomeDashboardModule';
import ProfilePreferencesModule from './modules/ProfilePreferencesModule';
import ReservationsModule from './modules/ReservationsModule';
import DigitalCheckinModule from './modules/DigitalCheckinModule';
import DigitalRoomKeyModule from './modules/DigitalRoomKeyModule';
import MyStayModule from './modules/MyStayModule';
import RoomServiceModule from './modules/RoomServiceModule';
import RestaurantReservationsModule from './modules/RestaurantReservationsModule';
import SpaWellnessModule from './modules/SpaWellnessModule';
import ConciergeServicesModule from './modules/ConciergeServicesModule';
import TransportationModule from './modules/TransportationModule';
import HousekeepingRequestsModule from './modules/HousekeepingRequestsModule';
import MaintenanceRequestsModule from './modules/MaintenanceRequestsModule';
import EventActivityBookingModule from './modules/EventActivityBookingModule';
import MeetingBanquetServicesModule from './modules/MeetingBanquetServicesModule';
import LoyaltyProgramModule from './modules/LoyaltyProgramModule';
import WalletPaymentsModule from './modules/WalletPaymentsModule';
import BillingFolioModule from './modules/BillingFolioModule';
import MessagingCenterModule from './modules/MessagingCenterModule';
import NotificationsModule from './modules/NotificationsModule';
import FeedbackReviewsModule from './modules/FeedbackReviewsModule';
import HelpCenterModule from './modules/HelpCenterModule';
import SettingsModule from './modules/SettingsModule';
import { usePublicSettings } from '../PublicPortal/shared';
import { portalModuleOn, guestModuleKey } from '../../config/portalModules';

interface GuestPortalProps {
  reservationId?: string;
  guestId?: string;
}

type ModuleType = 
  | 'dashboard'
  | 'profile'
  | 'reservations'
  | 'checkin'
  | 'digitalKey'
  | 'myStay'
  | 'roomService'
  | 'restaurant'
  | 'spa'
  | 'concierge'
  | 'transportation'
  | 'housekeeping'
  | 'maintenance'
  | 'events'
  | 'meetings'
  | 'loyalty'
  | 'wallet'
  | 'billing'
  | 'messaging'
  | 'notifications'
  | 'feedback'
  | 'help'
  | 'settings';

// URL-driven tabs: /guest/:tab — kebab-case slugs map to camelCase module ids,
// mirroring the /erp/:department/:tab scheme used by DepartmentRoute.
const MODULE_SLUGS: Record<ModuleType, string> = {
  dashboard: 'dashboard',
  profile: 'profile',
  reservations: 'reservations',
  checkin: 'checkin',
  digitalKey: 'digital-key',
  myStay: 'my-stay',
  roomService: 'room-service',
  restaurant: 'restaurant',
  spa: 'spa',
  concierge: 'concierge',
  transportation: 'transportation',
  housekeeping: 'housekeeping',
  maintenance: 'maintenance',
  events: 'events',
  meetings: 'meetings',
  loyalty: 'loyalty',
  wallet: 'wallet',
  billing: 'billing',
  messaging: 'messaging',
  notifications: 'notifications',
  feedback: 'feedback',
  help: 'help',
  settings: 'settings'
};

const SLUG_TO_MODULE: Record<string, ModuleType> = Object.fromEntries(
  Object.entries(MODULE_SLUGS).map(([mod, slug]) => [slug, mod as ModuleType])
);

// ── Response-safety helpers ──
const asObject = (v: any): Record<string, any> =>
  v && typeof v === 'object' && !Array.isArray(v) ? v : {};
const toText = (v: any): string => (v == null ? '' : typeof v === 'object' ? '' : String(v));

interface GuestIdentity {
  guestId: string;
  name: string;
  forcePasswordChange: boolean;
  sessionTimeoutMinutes?: number;
  portalAccess?: {
    enabled?: boolean;
    blockedReason?: string | null;
    permissions?: Record<string, boolean>;
  };
}

const MODULE_TO_GUEST_CAPABILITY: Partial<Record<ModuleType, string>> = {
  checkin: 'digitalCheckIn',
  digitalKey: 'digitalKey',
  roomService: 'roomService',
  restaurant: 'restaurantBooking',
  spa: 'spaBooking',
  concierge: 'conciergeRequests',
  housekeeping: 'conciergeRequests',
  maintenance: 'conciergeRequests',
  transportation: 'transportRequests',
  wallet: 'billingPayments',
  billing: 'billingPayments',
  messaging: 'messaging',
};

// Sign-in screen shown when the visitor has no guest session and no
// guestId+reservationId bearer link. Username = guest name as on the
// booking; first-login password = the guest's own id.
const GuestLoginScreen: React.FC<{
  onSuccess: (g: GuestIdentity) => void;
  hotelLogo?: string;
  hotelName?: string;
  sessionExpired?: boolean;
}> = ({ onSuccess, hotelLogo, hotelName, sessionExpired }) => {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !name.trim() || !password) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/guest-portal/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ name: name.trim(), password }),
      });
      const payload = asObject(await res.json().catch(() => ({})));
      if (!res.ok) throw new Error(toText(payload.error) || 'Sign in failed');
      onSuccess({
        guestId: toText(payload.guestId ?? payload.guest_id),
        name: toText(payload.name),
        forcePasswordChange: !!(payload.forcePasswordChange ?? payload.force_password_change),
        sessionTimeoutMinutes: typeof payload.sessionTimeoutMinutes === 'number' ? payload.sessionTimeoutMinutes : undefined,
        portalAccess: payload.portalAccess ? asObject(payload.portalAccess) : undefined,
      });
    } catch (err: any) {
      setError(err?.message || 'Sign in failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="guest-portal-shell min-h-[100dvh] bg-slate-100 dark:bg-slate-900 flex items-center justify-center p-4">
      <form onSubmit={submit} className="w-full max-w-sm bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-lg p-6 sm:p-8">
        <div className="flex items-center gap-3 mb-4">
          {hotelLogo ? (
            <img
              src={hotelLogo}
              alt={hotelName || 'Hotel'}
              className="w-12 h-12 rounded-xl object-contain bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-1 shrink-0"
            />
          ) : (
            <div className="w-12 h-12 rounded-xl bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center shrink-0">
              <Lock className="w-6 h-6 text-indigo-600 dark:text-indigo-400" />
            </div>
          )}
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-slate-900 dark:text-white truncate">Guest Portal</h1>
            {hotelName && (
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{hotelName}</p>
            )}
          </div>
        </div>
        <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">
          Sign in with your name as it appears on your booking.
        </p>
        {sessionExpired && !error && (
          <div className="mb-4 text-sm text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-2">
            Your session expired because the session time limit was reached. Please sign in again.
          </div>
        )}
        {error && (
          <div className="mb-4 text-sm text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg px-3 py-2">
            {error}
          </div>
        )}
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Full name</label>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="name"
          className="w-full mb-4 px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
          placeholder="e.g. John Smith"
          required
        />
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Password</label>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          className="w-full mb-6 px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
          required
        />
        <button
          type="submit"
          disabled={submitting || !name.trim() || !password}
          className="w-full py-2.5 rounded-lg bg-indigo-600 text-white font-medium hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
        >
          {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
          {submitting ? 'Signing in…' : 'Sign in'}
        </button>
        <p className="mt-4 text-xs text-slate-400 dark:text-slate-500 text-center">
          First time? Your password is your guest ID from the booking confirmation.
        </p>
      </form>
    </div>
  );
};

// Forced first-login password change — shown until the guest picks a real
// password (the server also blocks every non-/auth endpoint until then).
const GuestPasswordChangeScreen: React.FC<{ guestName?: string; onDone: () => void }> = ({ guestName, onDone }) => {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/guest-portal/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ newPassword }),
      });
      const payload = asObject(await res.json().catch(() => ({})));
      if (!res.ok) throw new Error(toText(payload.error) || 'Failed to change password');
      onDone();
    } catch (err: any) {
      setError(err?.message || 'Failed to change password');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="guest-portal-shell min-h-[100dvh] bg-slate-100 dark:bg-slate-900 flex items-center justify-center p-4">
      <form onSubmit={submit} className="w-full max-w-sm bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-lg p-6 sm:p-8">
        <div className="w-12 h-12 rounded-xl bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center mb-4">
          <Lock className="w-6 h-6 text-amber-600 dark:text-amber-400" />
        </div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white mb-1">Set your password</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">
          {guestName ? `Welcome, ${guestName}. ` : ''}For security, choose a new password to continue.
        </p>
        {error && (
          <div className="mb-4 text-sm text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg px-3 py-2">
            {error}
          </div>
        )}
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">New password</label>
        <input
          type="password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          autoComplete="new-password"
          className="w-full mb-4 px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
          required
        />
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Confirm password</label>
        <input
          type="password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          autoComplete="new-password"
          className="w-full mb-6 px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
          required
        />
        <button
          type="submit"
          disabled={submitting || !newPassword || !confirmPassword}
          className="w-full py-2.5 rounded-lg bg-indigo-600 text-white font-medium hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
        >
          {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
          {submitting ? 'Saving…' : 'Set password'}
        </button>
      </form>
    </div>
  );
};

const GuestPortal: React.FC<GuestPortalProps> = ({
  reservationId: reservationIdProp,
  guestId: guestIdProp
}) => {
  const { tab } = useParams<{ tab?: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const publicSettings = usePublicSettings();

  // Guest auth gate: 'checking' while the session is resolved, 'login' when
  // there is no session and no bearer link, 'changePassword' for the forced
  // first-login change, 'ready' to render the portal.
  const [authState, setAuthState] = useState<'checking' | 'login' | 'changePassword' | 'ready'>('checking');
  const [sessionGuest, setSessionGuest] = useState<GuestIdentity | null>(null);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState(false);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const timedOutGuestContextRef = useRef<{ guestId: string; reservationId?: string } | null>(null);

  const hasBearerContext = !!(guestIdProp || searchParams.get('guestId') || sessionStorage.getItem('guest_portal_guest_id'));

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/guest-portal/auth/session', { credentials: 'include' });
        if (res.ok) {
          const data = asObject(await res.json());
          if (cancelled) return;
          if (data.type === 'guest') {
            const guestId = toText(data.guestId ?? data.guest_id);
            const name = toText(data.name);
            const forcePasswordChange = !!(data.forcePasswordChange ?? data.force_password_change);
            setSessionGuest({
              guestId,
              name,
              forcePasswordChange,
              sessionTimeoutMinutes: typeof data.sessionTimeoutMinutes === 'number' ? data.sessionTimeoutMinutes : undefined,
              portalAccess: data.portalAccess ? asObject(data.portalAccess) : undefined,
            });
            if (guestId) sessionStorage.setItem('guest_portal_guest_id', guestId);
            setAuthState(forcePasswordChange ? 'changePassword' : 'ready');
            return;
          }
          // Staff session — portal access governed by the bearer context.
          setAuthState('ready');
          return;
        }
        if (!cancelled) setAuthState(hasBearerContext ? 'ready' : 'login');
      } catch {
        if (!cancelled) setAuthState(hasBearerContext ? 'ready' : 'login');
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleGuestSessionTimeout = useCallback(async (reason: SessionLogoutReason) => {
    const prevGuestId = sessionStorage.getItem('guest_portal_guest_id') || '';
    const prevResId = sessionStorage.getItem('guest_portal_reservation_id') || undefined;
    if (prevGuestId) {
      timedOutGuestContextRef.current = { guestId: prevGuestId, reservationId: prevResId };
    }
    if (reason !== 'cross_tab_logout') {
      await Promise.allSettled([
        fetch('/api/guest-portal/auth/logout', { method: 'POST', credentials: 'include', keepalive: true }),
        logout('timeout'),
      ]);
    }
    localStorage.removeItem('auth_token');
    sessionStorage.removeItem('guest_portal_guest_id');
    sessionStorage.removeItem('guest_portal_reservation_id');
    setSessionGuest(null);
    setSessionExpiredNotice(true);
    setAuthState('login');
  }, []);

  useSessionTimeout({
    enabled: Boolean(sessionGuest) && (authState === 'ready' || authState === 'changePassword'),
    timeoutMinutes: sessionGuest?.sessionTimeoutMinutes || 480,
    storageScope: 'guest',
    identityKey: sessionGuest?.guestId || null,
    onTimeout: handleGuestSessionTimeout,
  });

  // Resolve the guest context: props → ?guestId=&reservationId= deep link →
  // logged-in guest session → sessionStorage.
  const guestId = guestIdProp
    || searchParams.get('guestId')
    || sessionGuest?.guestId
    || sessionStorage.getItem('guest_portal_guest_id')
    || undefined;
  const reservationId = reservationIdProp
    || searchParams.get('reservationId')
    || sessionStorage.getItem('guest_portal_reservation_id')
    || undefined;

  useEffect(() => {
    if (guestId) sessionStorage.setItem('guest_portal_guest_id', guestId);
    if (reservationId) sessionStorage.setItem('guest_portal_reservation_id', reservationId);
  }, [guestId, reservationId]);

  useEffect(() => {
    if (authState !== 'ready' || !guestId) return;
    let cancelled = false;
    const qs = reservationId ? `?reservationId=${encodeURIComponent(reservationId)}` : '';
    const token = typeof window !== 'undefined' ? localStorage.getItem('auth_token') : null;
    fetch(`/api/guest-portal/notifications/${encodeURIComponent(guestId)}${qs}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      credentials: 'include',
    })
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (cancelled || !data) return;
        const rows = Array.isArray(data.notifications) ? data.notifications : [];
        const unread = rows.filter((n: any) => !(n.read ?? n.is_read ?? n.isRead ?? n.read_at)).length;
        setUnreadNotifications(unread);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [authState, guestId, reservationId, tab]);

  // Lock body scroll while the mobile drawer is open.
  useEffect(() => {
    document.body.style.overflow = mobileMenuOpen ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [mobileMenuOpen]);

  // Browser tab title follows the subdomain-resolved tenant, like the public site.
  const portalName = publicSettings.tenant?.name || publicSettings.customHotelName || 'Hotel';
  useEffect(() => {
    const module = tab ? SLUG_TO_MODULE[tab] : undefined;
    const label = !module || module === 'dashboard'
      ? portalName
      : `${tab!.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')} · ${portalName}`;
    document.title = label;
  }, [tab, portalName]);

  // Unknown tab slugs redirect to the default tab (mirrors DepartmentRoute).
  if (tab && !SLUG_TO_MODULE[tab]) {
    return <Navigate to={`/guest/${MODULE_SLUGS.dashboard}`} replace />;
  }
  const activeModule: ModuleType = (tab && SLUG_TO_MODULE[tab]) || 'dashboard';

  // Portal/module visibility — managed in Admin → Portal Management and
  // delivered through /api/public/settings (moduleToggles + guest_portal_enabled).
  const toggles = publicSettings.moduleToggles;
  const portalOn = publicSettings.guestPortalEnabled !== false &&
    portalModuleOn(toggles, 'guest') &&
    sessionGuest?.portalAccess?.enabled !== false;
  const moduleOn = (id: ModuleType) => {
    if (!portalModuleOn(toggles, guestModuleKey(id))) return false;
    const cap = MODULE_TO_GUEST_CAPABILITY[id];
    if (cap && sessionGuest?.portalAccess?.permissions?.[cap] === false) return false;
    return true;
  };
  const dashboardOn = moduleOn('dashboard');
  if (!portalOn || (!moduleOn(activeModule) && !dashboardOn)) {
    return <GuestPortalUnavailable />;
  }
  if (!moduleOn(activeModule)) {
    const qs = searchParams.toString();
    return <Navigate to={`/guest/${MODULE_SLUGS.dashboard}${qs ? `?${qs}` : ''}`} replace />;
  }

  // Accepts either a ModuleType id or a URL slug so module-internal callbacks
  // (e.g. HomeDashboardModule's onViewModule) keep working. The query string
  // is preserved so ?guestId=/&reservationId= deep links survive tab switches.
  const setActiveModule = (module: string) => {
    const resolved = (module in MODULE_SLUGS ? module : SLUG_TO_MODULE[module]) as ModuleType | undefined;
    navigate({
      pathname: `/guest/${resolved ? MODULE_SLUGS[resolved] : MODULE_SLUGS.dashboard}`,
      search: searchParams.toString() ? `?${searchParams.toString()}` : ''
    });
  };

  const navigationItems: Array<{ id: ModuleType; label: string; group: string; icon: React.ReactNode }> = [
    { id: 'dashboard' as ModuleType, label: 'Home', group: 'Stay & Room', icon: <Home size={20} /> },
    { id: 'myStay' as ModuleType, label: 'My Stay', group: 'Stay & Room', icon: <Bed size={20} /> },
    { id: 'reservations' as ModuleType, label: 'Reservations', group: 'Stay & Room', icon: <Calendar size={20} /> },
    { id: 'checkin' as ModuleType, label: 'Check-in', group: 'Stay & Room', icon: <LogIn size={20} /> },
    { id: 'digitalKey' as ModuleType, label: 'Digital Key', group: 'Stay & Room', icon: <Key size={20} /> },
    { id: 'roomService' as ModuleType, label: 'Room Service', group: 'Dining & Wellness', icon: <UtensilsCrossed size={20} /> },
    { id: 'restaurant' as ModuleType, label: 'Restaurant', group: 'Dining & Wellness', icon: <ChefHat size={20} /> },
    { id: 'spa' as ModuleType, label: 'Spa & Wellness', group: 'Dining & Wellness', icon: <Sparkles size={20} /> },
    { id: 'events' as ModuleType, label: 'Events', group: 'Dining & Wellness', icon: <Star size={20} /> },
    { id: 'concierge' as ModuleType, label: 'Concierge', group: 'Services & Requests', icon: <ConciergeBell size={20} /> },
    { id: 'transportation' as ModuleType, label: 'Transportation', group: 'Services & Requests', icon: <Car size={20} /> },
    { id: 'housekeeping' as ModuleType, label: 'Housekeeping', group: 'Services & Requests', icon: <Bed size={20} /> },
    { id: 'maintenance' as ModuleType, label: 'Maintenance', group: 'Services & Requests', icon: <Wrench size={20} /> },
    { id: 'meetings' as ModuleType, label: 'Meetings', group: 'Services & Requests', icon: <Building size={20} /> },
    { id: 'messaging' as ModuleType, label: 'Messages', group: 'Account & Support', icon: <MessageSquare size={20} /> },
    { id: 'notifications' as ModuleType, label: 'Notifications', group: 'Account & Support', icon: <Bell size={20} /> },
    { id: 'loyalty' as ModuleType, label: 'Loyalty', group: 'Account & Support', icon: <Award size={20} /> },
    { id: 'wallet' as ModuleType, label: 'Wallet', group: 'Account & Support', icon: <CreditCard size={20} /> },
    { id: 'billing' as ModuleType, label: 'Billing', group: 'Account & Support', icon: <Receipt size={20} /> },
    { id: 'profile' as ModuleType, label: 'Profile', group: 'Account & Support', icon: <User size={20} /> },
    { id: 'feedback' as ModuleType, label: 'Feedback', group: 'Account & Support', icon: <Star size={20} /> },
    { id: 'help' as ModuleType, label: 'Help', group: 'Account & Support', icon: <HelpCircle size={20} /> },
    { id: 'settings' as ModuleType, label: 'Settings', group: 'Account & Support', icon: <Settings size={20} /> }
  ].filter(item => moduleOn(item.id));

  const navGroups = ['Stay & Room', 'Dining & Wellness', 'Services & Requests', 'Account & Support']
    .map(group => ({ group, items: navigationItems.filter(i => i.group === group) }))
    .filter(g => g.items.length > 0);

  const activeNavItem = navigationItems.find((item) => item.id === activeModule);

  // Pinned tabs for the mobile bottom bar — the rest live behind "More".
  const bottomNavItems = [
    { id: 'dashboard' as ModuleType, label: 'Home', icon: <Home size={22} /> },
    { id: 'myStay' as ModuleType, label: 'My Stay', icon: <Bed size={22} /> },
    { id: 'roomService' as ModuleType, label: 'Dining', icon: <UtensilsCrossed size={22} /> },
    { id: 'messaging' as ModuleType, label: 'Messages', icon: <MessageSquare size={22} /> }
  ].filter(item => moduleOn(item.id));
  const isPinnedTab = bottomNavItems.some((item) => item.id === activeModule);

  const renderModule = () => {
    const commonProps = { reservationId, guestId };

    switch (activeModule) {
      case 'dashboard':
        return <HomeDashboardModule {...commonProps} onViewModule={setActiveModule} />;
      case 'profile':
        return <ProfilePreferencesModule {...commonProps} />;
      case 'reservations':
        return <ReservationsModule {...commonProps} />;
      case 'checkin':
        return <DigitalCheckinModule {...commonProps} />;
      case 'digitalKey':
        return <DigitalRoomKeyModule {...commonProps} />;
      case 'myStay':
        return <MyStayModule {...commonProps} />;
      case 'roomService':
        return <RoomServiceModule {...commonProps} />;
      case 'restaurant':
        return <RestaurantReservationsModule {...commonProps} />;
      case 'spa':
        return <SpaWellnessModule {...commonProps} />;
      case 'concierge':
        return <ConciergeServicesModule {...commonProps} />;
      case 'transportation':
        return <TransportationModule {...commonProps} />;
      case 'housekeeping':
        return <HousekeepingRequestsModule {...commonProps} />;
      case 'maintenance':
        return <MaintenanceRequestsModule {...commonProps} />;
      case 'events':
        return <EventActivityBookingModule {...commonProps} />;
      case 'meetings':
        return <MeetingBanquetServicesModule {...commonProps} />;
      case 'loyalty':
        return <LoyaltyProgramModule {...commonProps} />;
      case 'wallet':
        return <WalletPaymentsModule {...commonProps} />;
      case 'billing':
        return <BillingFolioModule {...commonProps} />;
      case 'messaging':
        return <MessagingCenterModule {...commonProps} />;
      case 'notifications':
        return <NotificationsModule {...commonProps} />;
      case 'feedback':
        return <FeedbackReviewsModule {...commonProps} />;
      case 'help':
        return <HelpCenterModule {...commonProps} />;
      case 'settings':
        return <SettingsModule {...commonProps} />;
      default:
        return <HomeDashboardModule {...commonProps} onViewModule={setActiveModule} />;
    }
  };

  if (authState === 'checking') {
    return (
      <div className="guest-portal-shell min-h-[100dvh] bg-slate-100 dark:bg-slate-900 flex flex-col items-center justify-center text-slate-500">
        <Loader2 className="w-8 h-8 animate-spin mb-3" />
        <p className="text-sm">Loading guest portal…</p>
      </div>
    );
  }

  if (authState === 'login') {
    return (
      <GuestLoginScreen
        hotelLogo={publicSettings.hotelLogo}
        hotelName={portalName}
        sessionExpired={sessionExpiredNotice}
        onSuccess={(g) => {
          setSessionExpiredNotice(false);
          setSessionGuest(g);
          sessionStorage.setItem('guest_portal_guest_id', g.guestId);
          if (timedOutGuestContextRef.current?.guestId === g.guestId && timedOutGuestContextRef.current.reservationId) {
            sessionStorage.setItem('guest_portal_reservation_id', timedOutGuestContextRef.current.reservationId);
          }
          timedOutGuestContextRef.current = null;
          setAuthState(g.forcePasswordChange ? 'changePassword' : 'ready');
        }}
      />
    );
  }

  if (authState === 'changePassword') {
    return (
      <GuestPasswordChangeScreen
        guestName={sessionGuest?.name}
        onDone={() => setAuthState('ready')}
      />
    );
  }

  return (
    <div className="guest-portal-shell min-h-[100dvh] overflow-x-hidden bg-slate-100 dark:bg-slate-900">
      {/* Mobile Header — sticky, shows the current section */}
      <header className="lg:hidden sticky top-0 z-40 bg-white/95 dark:bg-slate-800/95 backdrop-blur border-b border-slate-200 dark:border-slate-700 pt-[env(safe-area-inset-top)]">
        <div className="px-4 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              className="p-2.5 -ml-2 min-w-[44px] min-h-[44px] flex items-center justify-center shrink-0 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg active:scale-95 transition"
            >
              {mobileMenuOpen ? <X size={22} /> : <Menu size={22} />}
            </button>
            {publicSettings.hotelLogo && (
              <img
                src={publicSettings.hotelLogo}
                alt={portalName}
                className="w-8 h-8 rounded-lg object-contain bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-0.5 shrink-0"
              />
            )}
            <div className="min-w-0">
              <h1 className="text-sm font-bold text-slate-900 dark:text-white truncate">{activeNavItem?.label || 'Guest Portal'}</h1>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{portalName}</p>
            </div>
          </div>
          <button
            onClick={() => setActiveModule('notifications')}
            aria-label="Notifications"
            className={`relative p-2.5 min-w-[44px] min-h-[44px] flex items-center justify-center shrink-0 rounded-lg active:scale-95 transition ${
              activeModule === 'notifications'
                ? 'bg-indigo-100 dark:bg-indigo-900/20 text-indigo-600 dark:text-indigo-400'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            <Bell size={20} />
            {unreadNotifications > 0 && (
              <span className="absolute top-1.5 right-1.5 min-w-[16px] h-[16px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center leading-none">
                {unreadNotifications > 9 ? '9+' : unreadNotifications}
              </span>
            )}
          </button>
        </div>
      </header>

      <div className="flex">
        {/* Sidebar Navigation — drawer on mobile, sticky sidebar on desktop */}
        <aside className={`fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] lg:w-64 bg-white dark:bg-slate-800 border-r border-slate-200 dark:border-slate-700 transform transition-transform duration-300 ease-in-out lg:translate-x-0 lg:sticky lg:inset-auto lg:top-0 lg:h-screen flex flex-col ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}>
          <div className="p-4 sm:p-6 border-b border-slate-200 dark:border-slate-700 flex items-start justify-between gap-2 pt-[calc(1rem+env(safe-area-inset-top))] lg:pt-6">
            <div className="flex items-center gap-3 min-w-0">
              {publicSettings.hotelLogo && (
                <img
                  src={publicSettings.hotelLogo}
                  alt={portalName}
                  className="w-9 h-9 rounded-lg object-contain bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-0.5 shrink-0"
                />
              )}
              <div className="min-w-0">
                <h1 className="text-xl font-bold text-slate-900 dark:text-white">Guest Portal</h1>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5 truncate">{portalName}</p>
              </div>
            </div>
            <button
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close menu"
              className="lg:hidden p-2 -mr-2 -mt-1 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg"
            >
              <X size={22} />
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto p-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] lg:pb-4 space-y-5">
            {navGroups.map(({ group, items }) => (
              <div key={group}>
                <div className="px-4 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  {group}
                </div>
                <ul className="space-y-1">
                  {items.map((item) => (
                    <li key={item.id}>
                      <button
                        onClick={() => {
                          setActiveModule(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={`w-full flex items-center gap-3 px-4 py-2.5 min-h-[44px] rounded-lg text-sm font-medium transition active:scale-[0.98] ${
                          activeModule === item.id
                            ? 'bg-indigo-100 dark:bg-indigo-900/20 text-indigo-600 dark:text-indigo-400'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                        }`}
                      >
                        {item.icon}
                        {item.label}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </aside>

        {/* Mobile Menu Overlay */}
        {mobileMenuOpen && (
          <div
            className="fixed inset-0 bg-black/50 z-40 lg:hidden"
            onClick={() => setMobileMenuOpen(false)}
          />
        )}

        {/* Main Content Area — bottom padding clears the mobile tab bar */}
        <main className="flex-1 min-w-0 lg:ml-0 pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pb-0">
          <div className="min-h-[100dvh]">
            {renderModule()}
          </div>
        </main>
      </div>

      {/* Bottom tab bar — primary sections on phones, "More" opens the drawer */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-slate-800/95 backdrop-blur border-t border-slate-200 dark:border-slate-700 pb-[env(safe-area-inset-bottom)]">
        <div className="grid grid-cols-5">
          {bottomNavItems.map((item) => {
            const active = activeModule === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveModule(item.id)}
                className={`relative flex flex-col items-center justify-center gap-0.5 py-2 min-h-[54px] text-[10px] font-medium whitespace-nowrap transition active:scale-95 ${
                  active
                    ? 'text-indigo-600 dark:text-indigo-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {active && (
                  <span className="absolute top-0 w-8 h-0.5 rounded-full bg-indigo-600 dark:bg-indigo-400" />
                )}
                {item.icon}
                {item.label}
              </button>
            );
          })}
          <button
            onClick={() => setMobileMenuOpen(true)}
            className={`relative flex flex-col items-center justify-center gap-0.5 py-2 min-h-[54px] text-[10px] font-medium whitespace-nowrap transition active:scale-95 ${
              mobileMenuOpen || !isPinnedTab
                ? 'text-indigo-600 dark:text-indigo-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {(mobileMenuOpen || !isPinnedTab) && (
              <span className="absolute top-0 w-8 h-0.5 rounded-full bg-indigo-600 dark:bg-indigo-400" />
            )}
            <Menu size={22} />
            More
          </button>
        </div>
      </nav>
    </div>
  );
};

const GuestPortalUnavailable: React.FC = () => (
  <div className="guest-portal-shell min-h-[100dvh] bg-slate-100 dark:bg-slate-900 flex items-center justify-center p-6">
    <div className="text-center max-w-md">
      <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Guest Portal</h1>
      <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
        The guest portal is currently unavailable. Please contact the front desk for assistance.
      </p>
    </div>
  </div>
);

export default GuestPortal;
