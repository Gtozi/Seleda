/**
 * Front Office Packages & Add-ons Module
 * Experience packages, upsells, and guest service add-ons
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '../../../lib/supabase';
import {
  Package,
  Plus,
  Search,
  Filter,
  RefreshCw,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Edit,
  Save,
  X,
  ChevronDown,
  Star,
  DollarSign,
  Calendar,
  Users,
  TrendingUp,
  Heart,
  Coffee,
  Car,
  Plane,
  Utensils,
  Sparkles
} from 'lucide-react';
import StatCard from '../StatCard';

type PackageStatus = 'active' | 'inactive' | 'seasonal' | 'limited';
type PackageCategory = 'dining' | 'wellness' | 'excursion' | 'romance' | 'family' | 'business' | 'transport' | 'other';
type AddonType = 'per_person' | 'per_room' | 'per_night' | 'flat_rate';

const asArray = (v: any): any[] => {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') {
    for (const k of ['data', 'items', 'records', 'rows', 'results', 'packages', 'addons', 'bookings']) {
      if (Array.isArray(v[k])) return v[k];
    }
  }
  return [];
};

const asObject = (v: any): Record<string, any> =>
  v && typeof v === 'object' && !Array.isArray(v) ? v : {};

const toText = (v: any): string => (v == null ? '' : typeof v === 'object' ? '' : String(v));

const num = (v: any, fallback = 0): number => {
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) ? n : fallback;
};

const PACKAGE_CATEGORIES: readonly string[] = ['dining', 'wellness', 'excursion', 'romance', 'family', 'business', 'transport', 'other'];
const normalizeCategory = (v: any, fallback: PackageCategory = 'other'): PackageCategory => {
  const t = toText(v).toLowerCase();
  return (PACKAGE_CATEGORIES as readonly string[]).includes(t) ? (t as PackageCategory) : fallback;
};

interface Package {
  id: string;
  name: string;
  description: string;
  category: PackageCategory;
  status: PackageStatus;
  price: number;
  priceType: 'flat' | 'per_night' | 'per_person';
  duration?: string;
  inclusions: string[];
  restrictions: string[];
  availability: {
    startDate: string;
    endDate?: string;
    minStay?: number;
    maxGuests?: number;
  };
  imageUrl?: string;
  featured: boolean;
  bookingCount: number;
  averageRating: number;
}

interface Addon {
  id: string;
  name: string;
  description: string;
  category: PackageCategory;
  price: number;
  priceType: AddonType;
  available: boolean;
  bookingCount: number;
}

const PackagesAddons = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = (searchParams.get('view') as 'packages' | 'addons' | 'bookings' | 'analytics') || 'packages';
  const setActiveTab = (tab: 'packages' | 'addons' | 'bookings' | 'analytics') => {
    const next = new URLSearchParams(searchParams);
    next.set('view', tab);
    setSearchParams(next);
  };
  const [searchQuery, setSearchQuery] = useState('');
  const [showPackageModal, setShowPackageModal] = useState(false);
  const [showAddonModal, setShowAddonModal] = useState(false);
  const [selectedPackage, setSelectedPackage] = useState<Package | null>(null);

  const [packageForm, setPackageForm] = useState({
    name: '',
    description: '',
    category: 'dining' as PackageCategory,
    price: '',
    priceType: 'flat' as 'flat' | 'per_night' | 'per_person',
    duration: '',
    inclusions: '',
    restrictions: '',
    featured: false
  });

  const [addonForm, setAddonForm] = useState({
    name: '',
    description: '',
    category: 'other' as PackageCategory,
    price: '',
    priceType: 'flat_rate' as AddonType,
  });

  const [packages, setPackages] = useState<Package[]>([]);
  const [addons, setAddons] = useState<Addon[]>([]);
  const [packageBookings, setPackageBookings] = useState<{ id: string; packageName: string; guestName: string; roomNumber: string; date: string; amount: number; status: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const fetchPackagesData = useCallback(async () => {
    if (!supabase) { setLoading(false); return; }
    setLoading(true);
    try {
      const [pkgRes, resRes] = await Promise.all([
        (supabase as any).from('packages').select('*').order('created_at', { ascending: false }),
        (supabase as any).from('reservations').select('id, guest_name, room_number, check_in_date, total_amount, status, package_id').not('package_id', 'is', null).order('created_at', { ascending: false }).limit(50),
      ]);

      const rows: any[] = asArray(pkgRes?.data ?? pkgRes);
      const bookingRows: any[] = asArray(resRes?.data ?? resRes);
      const bookingCounts = new Map<string, number>();
      bookingRows.forEach((r: any) => {
        if (r.package_id != null) { const pid = toText(r.package_id); bookingCounts.set(pid, (bookingCounts.get(pid) || 0) + 1); }
      });

      const pkgById = new Map<string, any>();
      rows.forEach((p: any) => { const po = asObject(p); pkgById.set(toText(po.id), po); });

      const mappedPackages: Package[] = [];
      const mappedAddons: Addon[] = [];

      for (const row of rows) {
        const ro = asObject(row);
        const rowId = toText(ro.id) || `pkg-row-${rows.indexOf(row)}`;
        const isAddon = toText(ro.type).toLowerCase() === 'addon' || rowId.startsWith('add_');
        const roomTypes = Array.isArray(ro.applicable_room_types) ? ro.applicable_room_types : [];
        if (isAddon) {
          mappedAddons.push({
            id: rowId,
            name: toText(ro.name),
            description: toText(ro.description),
            category: normalizeCategory(roomTypes[0], 'other'),
            price: num(ro.price, 0),
            priceType: ro.charge_frequency === 'daily' ? 'per_night' : 'flat_rate',
            available: true,
            bookingCount: bookingCounts.get(rowId) || 0,
          });
        } else {
          mappedPackages.push({
            id: rowId,
            name: toText(ro.name),
            description: toText(ro.description),
            category: normalizeCategory(ro.type, 'other'),
            status: 'active',
            price: num(ro.price, 0),
            priceType: ro.charge_frequency === 'daily' ? 'per_night' : 'flat',
            duration: ro.charge_frequency === 'daily' ? 'Per night' : 'Per stay',
            inclusions: Array.isArray(ro.amenities) ? ro.amenities.map(toText).filter(Boolean) : [],
            restrictions: roomTypes.map(toText).filter(Boolean),
            availability: { startDate: toText(ro.created_at).slice(0, 10) || new Date().toISOString().slice(0, 10) },
            featured: false,
            bookingCount: bookingCounts.get(rowId) || 0,
            averageRating: num(ro.average_rating ?? ro.rating, 0),
          });
        }
      }

      setPackages(mappedPackages);
      setAddons(mappedAddons);
      setPackageBookings(bookingRows.map((r: any, idx: number) => {
        const ro = asObject(r);
        const pkg = pkgById.get(toText(ro.package_id));
        const pkgObj = asObject(pkg);
        return {
          id: toText(ro.id) || `pkg-booking-${idx}`,
          packageName: toText(pkgObj.name) || toText(ro.package_id) || 'Package',
          guestName: toText(ro.guest_name) || 'Guest',
          roomNumber: toText(ro.room_number) || 'TBA',
          date: toText(ro.check_in_date).slice(0, 10),
          amount: num(pkgObj.price ?? ro.total_amount ?? 0, 0),
          status: toText(ro.status) || 'Confirmed',
        };
      }));
    } catch (err) {
      console.error('Failed to load packages & add-ons:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchPackagesData();
  }, [fetchPackagesData]);

  const stats = useMemo(() => {
    const totalBookings = packageBookings.length;
    const totalRevenue = packageBookings.reduce((s, b) => s + b.amount, 0);
    const topPkg = [...packages].sort((a, b) => b.bookingCount - a.bookingCount)[0] || null;
    const topAddon = [...addons].sort((a, b) => b.bookingCount - a.bookingCount)[0] || null;
    return { totalBookings, totalRevenue, topPkg, topAddon };
  }, [packages, addons, packageBookings]);

  const filteredPackages = packages.filter(pkg => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      String(pkg?.name || '').toLowerCase().includes(q) ||
      String(pkg?.description || '').toLowerCase().includes(q) ||
      String(pkg?.category || '').toLowerCase().includes(q)
    );
  });

  const filteredAddons = addons.filter(addon => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      String(addon?.name || '').toLowerCase().includes(q) ||
      String(addon?.description || '').toLowerCase().includes(q) ||
      String(addon?.category || '').toLowerCase().includes(q)
    );
  });

  const getStatusBadge = (status: PackageStatus) => {
    const config: Record<PackageStatus, { bg: string; text: string; label: string }> = {
      active: { bg: 'bg-emerald-100', text: 'text-emerald-700', label: 'Active' },
      inactive: { bg: 'bg-slate-100', text: 'text-slate-700', label: 'Inactive' },
      seasonal: { bg: 'bg-amber-100', text: 'text-amber-700', label: 'Seasonal' },
      limited: { bg: 'bg-rose-100', text: 'text-rose-700', label: 'Limited' },
    };
    const c = config[status] || { bg: 'bg-slate-100', text: 'text-slate-700', label: String(status || 'Unknown') };
    return <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${c.bg} ${c.text}`}>{c.label}</span>;
  };

  const getCategoryIcon = (category: PackageCategory) => {
    switch (category) {
      case 'dining': return <Utensils size={16} />;
      case 'wellness': return <Sparkles size={16} />;
      case 'excursion': return <Plane size={16} />;
      case 'romance': return <Heart size={16} />;
      case 'family': return <Users size={16} />;
      case 'business': return <TrendingUp size={16} />;
      case 'transport': return <Car size={16} />;
      default: return <Package size={16} />;
    }
  };

  const handlePackageSubmit = async () => {
    if (!supabase || !packageForm.name.trim()) return;
    setSaving(true);
    try {
      const id = `pkg_${Date.now()}`;
      const { error } = await (supabase as any).from('packages').insert({
        id,
        name: packageForm.name.trim(),
        description: packageForm.description.trim() || null,
        price: Number(packageForm.price) || 0,
        type: packageForm.category,
        charge_frequency: packageForm.priceType === 'per_night' ? 'daily' : 'once',
        amenities: packageForm.inclusions.split(',').map((s) => s.trim()).filter(Boolean),
        applicable_room_types: packageForm.restrictions.split(',').map((s) => s.trim()).filter(Boolean),
      });
      if (error) throw error;
      setShowPackageModal(false);
      setPackageForm({
        name: '',
        description: '',
        category: 'dining',
        price: '',
        priceType: 'flat',
        duration: '',
        inclusions: '',
        restrictions: '',
        featured: false
      });
      await fetchPackagesData();
    } catch (err) {
      console.error('Failed to create package:', err);
      alert('Failed to create package. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddonSubmit = async () => {
    if (!supabase || !addonForm.name.trim()) return;
    setSaving(true);
    try {
      const id = `add_${Date.now()}`;
      const { error } = await (supabase as any).from('packages').insert({
        id,
        name: addonForm.name.trim(),
        description: addonForm.description.trim() || null,
        price: Number(addonForm.price) || 0,
        type: 'addon',
        charge_frequency: addonForm.priceType === 'per_night' ? 'daily' : 'once',
        applicable_room_types: [addonForm.category],
        amenities: [],
      });
      if (error) throw error;
      setShowAddonModal(false);
      setAddonForm({ name: '', description: '', category: 'other', price: '', priceType: 'flat_rate' });
      await fetchPackagesData();
    } catch (err) {
      console.error('Failed to create add-on:', err);
      alert('Failed to create add-on. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const TabButton = ({ id, label, icon: Icon }: { id: typeof activeTab; label: string; icon: any }) => (
    <button
      onClick={() => setActiveTab(id)}
      className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all cursor-pointer ${
        activeTab === id
          ? 'bg-indigo-600 text-white shadow-md'
          : 'bg-white text-slate-600 hover:bg-slate-50 border border-slate-200'
      }`}
    >
      <Icon size={16} />
      {label}
    </button>
  );

  return (
    <div className="space-y-6 animate-fade-in" id="packages-addons">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Packages & Add-ons</h2>
          <p className="text-sm text-slate-500 mt-1">Experience packages, upsells, and guest service add-ons</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowPackageModal(true)}
            className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-indigo-700 transition-colors cursor-pointer"
          >
            <Plus size={16} />
            New Package
          </button>
          <button
            onClick={fetchPackagesData}
            disabled={loading}
            className="p-2 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer"
            title="Refresh"
          >
            <RefreshCw size={18} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Active Packages" value={String(packages.length)} icon={Package} variant="primary" />
        <StatCard label="Available Add-ons" value={String(addons.length)} icon={Sparkles} variant="rooms" />
        <StatCard label="Package Bookings" value={String(stats.totalBookings)} icon={Calendar} variant="revenue" />
        <StatCard label="Revenue" value={`$${stats.totalRevenue.toLocaleString()}`} icon={DollarSign} variant="revenue" />
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        <TabButton id="packages" label="Packages" icon={Package} />
        <TabButton id="addons" label="Add-ons" icon={Sparkles} />
        <TabButton id="bookings" label="Bookings" icon={Calendar} />
        <TabButton id="analytics" label="Analytics" icon={TrendingUp} />
      </div>

      {/* Search & Filter */}
      {(activeTab === 'packages' || activeTab === 'addons') && (
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
            <input
              type="text"
              placeholder="Search packages or add-ons..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
            />
          </div>
          <button className="flex items-center gap-2 px-4 py-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-slate-600 rounded-lg text-sm hover:bg-slate-50 cursor-pointer">
            <Filter size={16} />
            Filter
            <ChevronDown size={14} />
          </button>
        </div>
      )}

      {/* Packages Tab */}
      {activeTab === 'packages' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <h3 className="font-semibold text-slate-900">Experience Packages</h3>
            <span className="text-xs text-slate-500">{filteredPackages.length} packages</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">Package</th>
                  <th className="px-4 py-3 text-left font-semibold">Category</th>
                  <th className="px-4 py-3 text-left font-semibold">Price</th>
                  <th className="px-4 py-3 text-left font-semibold">Status</th>
                  <th className="px-4 py-3 text-left font-semibold">Bookings</th>
                  <th className="px-4 py-3 text-left font-semibold">Rating</th>
                  <th className="px-4 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPackages.map((pkg) => (
                  <tr key={pkg.id} className="hover:bg-slate-50 transition-colors">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        {pkg.featured && <Star size={14} className="text-amber-500 fill-amber-500" />}
                        <div>
                          <div className="font-medium text-slate-900">{pkg.name}</div>
                          <div className="text-xs text-slate-500 max-w-xs truncate">{pkg.description}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2 text-slate-600">
                        {getCategoryIcon(pkg.category)}
                        <span className="capitalize">{pkg.category}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-900 font-medium">
                      ${pkg.price}
                      <span className="text-xs text-slate-500">/{String(pkg?.priceType || '').replace(/_/g, ' ')}</span>
                    </td>
                    <td className="px-4 py-3">{getStatusBadge(pkg.status)}</td>
                    <td className="px-4 py-3 text-slate-600">{pkg.bookingCount}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1">
                        <Star size={14} className="text-amber-500 fill-amber-500" />
                        <span className="text-slate-900">{pkg.averageRating}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => setSelectedPackage(pkg)}
                          className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                          title="View details"
                        >
                          <Edit size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add-ons Tab */}
      {activeTab === 'addons' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <h3 className="font-semibold text-slate-900">Service Add-ons</h3>
            <button
              onClick={() => setShowAddonModal(true)}
              className="text-sm text-indigo-600 hover:text-indigo-700 font-medium cursor-pointer"
            >
              + Add New
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">Add-on</th>
                  <th className="px-4 py-3 text-left font-semibold">Category</th>
                  <th className="px-4 py-3 text-left font-semibold">Price</th>
                  <th className="px-4 py-3 text-left font-semibold">Price Type</th>
                  <th className="px-4 py-3 text-left font-semibold">Status</th>
                  <th className="px-4 py-3 text-left font-semibold">Bookings</th>
                  <th className="px-4 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAddons.map((addon) => (
                  <tr key={addon.id} className="hover:bg-slate-50 transition-colors">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{addon.name}</div>
                      <div className="text-xs text-slate-500 max-w-xs truncate">{addon.description}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-600 capitalize">{addon.category}</td>
                    <td className="px-4 py-3 text-slate-900 font-medium">${addon.price}</td>
                    <td className="px-4 py-3 text-slate-600 capitalize">{String(addon?.priceType || '').replace(/_/g, ' ')}</td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${addon.available ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                        {addon.available ? 'Available' : 'Unavailable'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{addon.bookingCount}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <button className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer" title="Edit">
                          <Edit size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Bookings Tab */}
      {activeTab === 'bookings' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <h3 className="font-semibold text-slate-900 mb-6">Package & Add-on Bookings</h3>
          {packageBookings.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-8">No reservations with attached packages found.</p>
          ) : (
            <div className="space-y-3">
              {packageBookings.map((b) => (
                <div key={b.id} className="p-4 border border-slate-200 rounded-lg">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="font-medium text-slate-900">{b.packageName}</div>
                      <div className="text-sm text-slate-500">{b.guestName} · Room {b.roomNumber} · {b.date}</div>
                    </div>
                    <div className="text-right">
                      <div className="font-medium text-slate-900">${(num(b?.amount, 0)).toFixed(2)}</div>
                      <span className="px-2 py-0.5 bg-emerald-100 text-emerald-700 text-xs font-semibold rounded">{b.status}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Analytics Tab */}
      {activeTab === 'analytics' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <h3 className="font-semibold text-slate-900 mb-6">Package & Add-on Analytics</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            <div className="p-4 bg-slate-50 rounded-lg">
              <p className="text-xs text-slate-500 uppercase tracking-wider">Top Package</p>
              <p className="text-lg font-bold text-slate-900 mt-1">{stats.topPkg ? stats.topPkg.name : '—'}</p>
              <p className="text-sm text-slate-500">
                {stats.topPkg ? `${stats.topPkg.bookingCount} bookings · $${(stats.topPkg.bookingCount * stats.topPkg.price).toLocaleString()}` : 'No package bookings yet'}
              </p>
            </div>
            <div className="p-4 bg-slate-50 rounded-lg">
              <p className="text-xs text-slate-500 uppercase tracking-wider">Top Add-on</p>
              <p className="text-lg font-bold text-slate-900 mt-1">{stats.topAddon ? stats.topAddon.name : '—'}</p>
              <p className="text-sm text-slate-500">
                {stats.topAddon ? `${stats.topAddon.bookingCount} bookings · $${(stats.topAddon.bookingCount * stats.topAddon.price).toLocaleString()}` : 'No add-on bookings yet'}
              </p>
            </div>
            <div className="p-4 bg-slate-50 rounded-lg">
              <p className="text-xs text-slate-500 uppercase tracking-wider">Total Revenue</p>
              <p className="text-2xl font-bold text-slate-900 mt-1">${stats.totalRevenue.toLocaleString()}</p>
              <p className="text-sm text-slate-500">{stats.totalBookings} total package reservations</p>
            </div>
          </div>
        </div>
      )}

      {/* Package Modal */}
      {showPackageModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl">
            <div className="flex items-center justify-between p-6 border-b border-slate-200">
              <h3 className="text-lg font-semibold text-slate-900">Create New Package</h3>
              <button onClick={() => setShowPackageModal(false)} className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer">
                <X size={18} />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-2">Package Name</label>
                  <input
                    type="text"
                    value={packageForm.name}
                    onChange={(e) => setPackageForm({ ...packageForm, name: e.target.value })}
                    placeholder="Enter package name"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-2">Category</label>
                  <select
                    value={packageForm.category}
                    onChange={(e) => setPackageForm({ ...packageForm, category: e.target.value as PackageCategory })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  >
                    <option value="dining">Dining</option>
                    <option value="wellness">Wellness</option>
                    <option value="excursion">Excursion</option>
                    <option value="romance">Romance</option>
                    <option value="family">Family</option>
                    <option value="business">Business</option>
                    <option value="transport">Transport</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-2">Price</label>
                  <div className="relative">
                    <DollarSign className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                    <input
                      type="number"
                      value={packageForm.price}
                      onChange={(e) => setPackageForm({ ...packageForm, price: e.target.value })}
                      placeholder="0.00"
                      className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-2">Price Type</label>
                  <select
                    value={packageForm.priceType}
                    onChange={(e) => setPackageForm({ ...packageForm, priceType: e.target.value as 'flat' | 'per_night' | 'per_person' })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  >
                    <option value="flat">Flat Rate</option>
                    <option value="per_night">Per Night</option>
                    <option value="per_person">Per Person</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-2">Duration</label>
                  <input
                    type="text"
                    value={packageForm.duration}
                    onChange={(e) => setPackageForm({ ...packageForm, duration: e.target.value })}
                    placeholder="e.g., Per stay, Per day"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="featured"
                    checked={packageForm.featured}
                    onChange={(e) => setPackageForm({ ...packageForm, featured: e.target.checked })}
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <label htmlFor="featured" className="text-sm text-slate-700">Featured Package</label>
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">Description</label>
                <textarea
                  value={packageForm.description}
                  onChange={(e) => setPackageForm({ ...packageForm, description: e.target.value })}
                  rows={3}
                  placeholder="Describe the package..."
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">Inclusions (one per line)</label>
                <textarea
                  value={packageForm.inclusions}
                  onChange={(e) => setPackageForm({ ...packageForm, inclusions: e.target.value })}
                  rows={3}
                  placeholder="List what's included..."
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">Restrictions (one per line)</label>
                <textarea
                  value={packageForm.restrictions}
                  onChange={(e) => setPackageForm({ ...packageForm, restrictions: e.target.value })}
                  rows={2}
                  placeholder="List any restrictions..."
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-3 p-6 border-t border-slate-200">
              <button onClick={() => setShowPackageModal(false)} className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg text-sm font-medium cursor-pointer">Cancel</button>
              <button onClick={handlePackageSubmit} className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-indigo-700 transition-colors cursor-pointer">
                <Save size={16} />
                Create Package
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Addon Modal */}
      {showAddonModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md">
            <div className="flex items-center justify-between p-6 border-b border-slate-200">
              <h3 className="text-lg font-semibold text-slate-900">Add New Add-on</h3>
              <button onClick={() => setShowAddonModal(false)} className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer">
                <X size={18} />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Add-on Name *</label>
                <input
                  type="text"
                  value={addonForm.name}
                  onChange={(e) => setAddonForm({ ...addonForm, name: e.target.value })}
                  placeholder="e.g., Airport Transfer"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Category</label>
                  <select
                    value={addonForm.category}
                    onChange={(e) => setAddonForm({ ...addonForm, category: e.target.value as PackageCategory })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  >
                    <option value="other">Other</option>
                    <option value="dining">Dining</option>
                    <option value="transport">Transport</option>
                    <option value="wellness">Wellness</option>
                    <option value="excursion">Excursion</option>
                    <option value="business">Business</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Price ($) *</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={addonForm.price}
                    onChange={(e) => setAddonForm({ ...addonForm, price: e.target.value })}
                    placeholder="45.00"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Pricing Type</label>
                <select
                  value={addonForm.priceType}
                  onChange={(e) => setAddonForm({ ...addonForm, priceType: e.target.value as AddonType })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                >
                  <option value="flat_rate">Flat Rate (Once)</option>
                  <option value="per_night">Per Night (Daily)</option>
                  <option value="per_person">Per Person</option>
                  <option value="per_room">Per Room</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={addonForm.description}
                  onChange={(e) => setAddonForm({ ...addonForm, description: e.target.value })}
                  placeholder="Describe what is included..."
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-3 p-6 border-t border-slate-200">
              <button onClick={() => setShowAddonModal(false)} className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg text-sm font-medium cursor-pointer">Cancel</button>
              <button onClick={handleAddonSubmit} disabled={saving || !addonForm.name.trim()} className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-indigo-700 transition-colors cursor-pointer disabled:opacity-50">
                {saving ? 'Creating...' : 'Create Add-on'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PackagesAddons;
