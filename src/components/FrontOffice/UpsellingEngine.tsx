/**
 * Upselling Engine
 * Personalized upselling offers based on guest segments and behavior
 */

import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import {
  TrendingUp,
  DollarSign,
  Users,
  Calendar,
  Target,
  Sparkles,
  Plus,
  Edit,
  Trash2,
  Play,
  Pause,
  Percent,
  Clock,
  CheckCircle2,
  XCircle,
  Filter,
  BarChart3,
  Settings,
  Copy
} from 'lucide-react';

interface UpsellingOffer {
  offerId: string;
  name: string;
  description: string;
  guestSegment: 'all' | 'first_time' | 'returning' | 'vip' | 'corporate';
  offerType: 'room_upgrade' | 'late_checkout' | 'spa_package' | 'dining' | 'airport_transfer' | 'experience';
  originalPrice: number;
  discountedPrice: number;
  discountPercentage: number;
  validityPeriod: {
    daysBeforeArrival: number;
    daysAfterArrival: number;
  };
  conditions: string[];
  conversionRate: number;
  active: boolean;
  imageUrl?: string;
}

interface UpsellingCampaign {
  id: string;
  name: string;
  description: string;
  offers: UpsellingOffer[];
  startDate: string;
  endDate: string;
  active: boolean;
  stats: {
    impressions: number;
    clicks: number;
    conversions: number;
    revenue: number;
  };
}

const asArray = (v: any): any[] => {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') {
    for (const k of ['data', 'items', 'records', 'rows', 'results', 'packages', 'promotions', 'campaigns', 'offers']) {
      if (Array.isArray(v[k])) return v[k];
    }
  }
  return [];
};

const asObject = (v: any): Record<string, any> =>
  v && typeof v === 'object' && !Array.isArray(v) ? v : {};

const toText = (v: any): string => (v == null ? '' : typeof v === 'object' ? '' : String(v));

const num = (v: any): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const formatDateSafe = (v: any): string => {
  const d = new Date(v);
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString();
};

const OFFER_SEGMENTS = ['all', 'first_time', 'returning', 'vip', 'corporate'] as const;
const OFFER_TYPES = ['room_upgrade', 'late_checkout', 'spa_package', 'dining', 'airport_transfer', 'experience'] as const;

const mapPkgType = (t: any): UpsellingOffer['offerType'] => {
  const v = toText(t).toLowerCase();
  if (v === 'wellness') return 'spa_package';
  if (v === 'dining') return 'dining';
  if (v === 'transport') return 'airport_transfer';
  if ((OFFER_TYPES as readonly string[]).includes(v)) return v as UpsellingOffer['offerType'];
  return 'room_upgrade';
};

const normalizeOffer = (o: any, i: number): UpsellingOffer => {
  const obj = asObject(o);
  const seg = toText(obj.guestSegment ?? obj.guest_segment).toLowerCase();
  const type = toText(obj.offerType ?? obj.offer_type ?? obj.type).toLowerCase();
  const vp = asObject(obj.validityPeriod ?? obj.validity_period);
  return {
    ...obj,
    offerId: toText(obj.offerId ?? obj.offer_id ?? obj.id) || `offer-${i}`,
    name: toText(obj.name ?? obj.title),
    description: toText(obj.description),
    guestSegment: (OFFER_SEGMENTS as readonly string[]).includes(seg) ? seg as UpsellingOffer['guestSegment'] : 'all',
    offerType: (OFFER_TYPES as readonly string[]).includes(type) ? type as UpsellingOffer['offerType'] : mapPkgType(type),
    originalPrice: num(obj.originalPrice ?? obj.original_price ?? obj.price),
    discountedPrice: num(obj.discountedPrice ?? obj.discounted_price ?? obj.price),
    discountPercentage: num(obj.discountPercentage ?? obj.discount_percentage),
    validityPeriod: {
      daysBeforeArrival: num(vp.daysBeforeArrival ?? vp.days_before_arrival) || 7,
      daysAfterArrival: num(vp.daysAfterArrival ?? vp.days_after_arrival) || 1,
    },
    conditions: asArray(obj.conditions).map(toText).filter(Boolean),
    conversionRate: num(obj.conversionRate ?? obj.conversion_rate),
    active: obj.active !== false,
    imageUrl: toText(obj.imageUrl ?? obj.image_url) || undefined,
  } as UpsellingOffer;
};

const normalizeCampaign = (c: any, i: number): UpsellingCampaign => {
  const o = asObject(c);
  const st = asObject(o.stats);
  return {
    ...o,
    id: toText(o.id) || `camp-${i}`,
    name: toText(o.name ?? o.campaign_name ?? o.title),
    description: toText(o.description),
    offers: asArray(o.offers).map(normalizeOffer),
    startDate: toText(o.startDate ?? o.start_date),
    endDate: toText(o.endDate ?? o.end_date),
    active: o.active !== false,
    stats: {
      impressions: num(st.impressions),
      clicks: num(st.clicks),
      conversions: num(st.conversions),
      revenue: num(st.revenue),
    },
  } as UpsellingCampaign;
};

const UpsellingEngine = () => {
  const [campaigns, setCampaigns] = useState<UpsellingCampaign[]>([]);
  const [selectedCampaign, setSelectedCampaign] = useState<UpsellingCampaign | null>(null);
  const [showBuilder, setShowBuilder] = useState(false);
  const [viewMode, setViewMode] = useState<'campaigns' | 'offers'>('campaigns');

  const [offers, setOffers] = useState<UpsellingOffer[]>([]);
  const [campaignTemplates, setCampaignTemplates] = useState<UpsellingCampaign[]>([]);

  const fetchUpsellingData = useCallback(async () => {
    if (!supabase) return;
    try {
      const [pkgRes, promoRes, resRes] = await Promise.all([
        supabase.from('packages').select('*').order('created_at', { ascending: false }),
        supabase.from('rms_promotions').select('*').order('created_at', { ascending: false }),
        supabase.from('reservations').select('id, package_id, total_amount').not('package_id', 'is', null),
      ]);

      const reservations = asArray(resRes.data);
      const totalRes = reservations.length;
      const countByPkg = new Map<string, number>();
      reservations.forEach((r: any) => {
        const pkgId = toText(asObject(r).package_id ?? asObject(r).packageId);
        if (pkgId) countByPkg.set(pkgId, (countByPkg.get(pkgId) || 0) + 1);
      });

      const mappedOffers: UpsellingOffer[] = asArray(pkgRes.data).map((pRaw: any, idx: number) => {
        const p = asObject(pRaw);
        const price = num(p.price);
        const pid = toText(p.id) || `pkg-${idx}`;
        const cnt = countByPkg.get(pid) || 0;
        const roomTypes = asArray(p.applicable_room_types).map(toText).filter(Boolean);
        return normalizeOffer({
          offerId: pid,
          name: toText(p.name),
          description: toText(p.description),
          guestSegment: 'all',
          offerType: mapPkgType(p.type),
          originalPrice: price,
          discountedPrice: price,
          discountPercentage: 0,
          validityPeriod: { daysBeforeArrival: 7, daysAfterArrival: 1 },
          conditions: roomTypes.length > 0 ? roomTypes : ['Subject to availability'],
          conversionRate: totalRes > 0 ? +((cnt / totalRes) * 100).toFixed(1) : 0,
          active: true,
        }, idx);
      });
      setOffers(mappedOffers);

      setCampaignTemplates(asArray(promoRes.data).map((prRaw: any, idx: number) => {
        const pr = asObject(prRaw);
        const pid = toText(pr.id) || `promo-${idx}`;
        return normalizeCampaign({
          id: pid,
          name: toText(pr.name),
          description: `Code: ${toText(pr.code) || 'PROMO'} · ${num(pr.discount)}% off`,
          offers: mappedOffers.slice(0, 3),
          startDate: toText(pr.start_date),
          endDate: toText(pr.end_date),
          active: toText(pr.status).toLowerCase() === 'active',
          stats: {
            impressions: num(pr.bookings),
            clicks: num(pr.bookings),
            conversions: num(pr.bookings),
            revenue: num(pr.revenue),
          },
        }, idx);
      }));
    } catch (err) {
      console.error('Failed to load upselling data:', err);
    }
  }, []);

  useEffect(() => {
    fetchUpsellingData();
  }, [fetchUpsellingData]);

  const getOfferTypeIcon = (type: string) => {
    switch (type) {
      case 'room_upgrade': return <Users className="w-4 h-4" />;
      case 'late_checkout': return <Clock className="w-4 h-4" />;
      case 'spa_package': return <Sparkles className="w-4 h-4" />;
      case 'dining': return <Target className="w-4 h-4" />;
      case 'airport_transfer': return <Calendar className="w-4 h-4" />;
      default: return <DollarSign className="w-4 h-4" />;
    }
  };

  const getSegmentColor = (segment: string) => {
    switch (segment) {
      case 'vip': return 'bg-purple-100 text-purple-700 dark:bg-purple-900/20 dark:text-purple-400';
      case 'corporate': return 'bg-blue-100 text-blue-700 dark:bg-blue-900/20 dark:text-blue-400';
      case 'returning': return 'bg-green-100 text-green-700 dark:bg-green-900/20 dark:text-green-400';
      case 'first_time': return 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/20 dark:text-yellow-400';
      default: return 'bg-slate-100 text-slate-700 dark:bg-slate-900/20 dark:text-slate-400';
    }
  };

  const calculateCTR = (stats: { impressions: number; clicks: number }) => {
    return stats.impressions > 0 ? ((stats.clicks / stats.impressions) * 100).toFixed(1) : '0.0';
  };

  const calculateConversionRate = (stats: { impressions: number; conversions: number }) => {
    return stats.impressions > 0 ? ((stats.conversions / stats.impressions) * 100).toFixed(1) : '0.0';
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Upselling Engine</h2>
          <p className="text-slate-600 dark:text-slate-400">Personalized offers to increase revenue</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex bg-slate-100 dark:bg-slate-700 rounded-lg p-1">
            <button
              onClick={() => setViewMode('campaigns')}
              className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${
                viewMode === 'campaigns'
                  ? 'bg-white dark:bg-slate-600 text-slate-900 dark:text-white shadow'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Campaigns
            </button>
            <button
              onClick={() => setViewMode('offers')}
              className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${
                viewMode === 'offers'
                  ? 'bg-white dark:bg-slate-600 text-slate-900 dark:text-white shadow'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Offers
            </button>
          </div>
          <button className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium transition-colors">
            <Plus className="w-4 h-4" />
            {viewMode === 'campaigns' ? 'Create Campaign' : 'Create Offer'}
          </button>
        </div>
      </div>

      {/* Stats Overview */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 p-6">
          <div className="flex items-center justify-between mb-2">
            <BarChart3 className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <span className="text-sm text-slate-600 dark:text-slate-400">Total Revenue</span>
          </div>
          <p className="text-2xl font-bold text-slate-900 dark:text-white">$16,350</p>
          <p className="text-xs text-green-600 dark:text-green-400 mt-1">+12.5% from last month</p>
        </div>
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 p-6">
          <div className="flex items-center justify-between mb-2">
            <Users className="w-5 h-5 text-green-600 dark:text-green-400" />
            <span className="text-sm text-slate-600 dark:text-slate-400">Conversions</span>
          </div>
          <p className="text-2xl font-bold text-slate-900 dark:text-white">97</p>
          <p className="text-xs text-green-600 dark:text-green-400 mt-1">+8.3% from last month</p>
        </div>
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 p-6">
          <div className="flex items-center justify-between mb-2">
            <Percent className="w-5 h-5 text-purple-600 dark:text-purple-400" />
            <span className="text-sm text-slate-600 dark:text-slate-400">Avg Conversion Rate</span>
          </div>
          <p className="text-2xl font-bold text-slate-900 dark:text-white">19.4%</p>
          <p className="text-xs text-green-600 dark:text-green-400 mt-1">+2.1% from last month</p>
        </div>
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 p-6">
          <div className="flex items-center justify-between mb-2">
            <TrendingUp className="w-5 h-5 text-orange-600 dark:text-orange-400" />
            <span className="text-sm text-slate-600 dark:text-slate-400">Avg Order Value</span>
          </div>
          <p className="text-2xl font-bold text-slate-900 dark:text-white">$168</p>
          <p className="text-xs text-green-600 dark:text-green-400 mt-1">+5.2% from last month</p>
        </div>
      </div>

      {viewMode === 'campaigns' ? (
        /* Campaigns View */
        <div className="space-y-4">
          {campaignTemplates.map((campaign) => (
            <div key={campaign.id} className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 p-6">
              <div className="flex items-start justify-between mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-blue-100 dark:bg-blue-900/20 rounded-lg flex items-center justify-center">
                    <Target className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-slate-900 dark:text-white">{campaign.name}</h3>
                    <p className="text-sm text-slate-600 dark:text-slate-400">{campaign.description}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <div className={`w-2 h-2 rounded-full ${campaign.active ? 'bg-green-500' : 'bg-slate-300'}`} />
                  <button className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                    <Settings className="w-4 h-4 text-slate-600 dark:text-slate-400" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
                <div className="text-center p-3 bg-slate-50 dark:bg-slate-700/50 rounded-lg">
                  <p className="text-lg font-bold text-slate-900 dark:text-white">{campaign.stats.impressions}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">Impressions</p>
                </div>
                <div className="text-center p-3 bg-slate-50 dark:bg-slate-700/50 rounded-lg">
                  <p className="text-lg font-bold text-slate-900 dark:text-white">{campaign.stats.clicks}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">Clicks</p>
                </div>
                <div className="text-center p-3 bg-slate-50 dark:bg-slate-700/50 rounded-lg">
                  <p className="text-lg font-bold text-slate-900 dark:text-white">{campaign.stats.conversions}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">Conversions</p>
                </div>
                <div className="text-center p-3 bg-green-50 dark:bg-green-900/20 rounded-lg">
                  <p className="text-lg font-bold text-green-600 dark:text-green-400">${campaign.stats.revenue.toLocaleString()}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">Revenue</p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500 dark:text-slate-500">Campaign Period:</span>
                <span className="text-xs text-slate-600 dark:text-slate-400">
                  {formatDateSafe(campaign.startDate)} - {formatDateSafe(campaign.endDate)}
                </span>
              </div>
            </div>
          ))}
        </div>
      ) : (
        /* Offers View */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {offers.map((offer) => (
            <div key={offer.offerId} className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
              <div className="p-6">
                <div className="flex items-start justify-between mb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-blue-100 dark:bg-blue-900/20 rounded-lg flex items-center justify-center">
                      {getOfferTypeIcon(offer.offerType)}
                    </div>
                    <div>
                      <h3 className="font-semibold text-slate-900 dark:text-white">{offer.name}</h3>
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${getSegmentColor(offer.guestSegment)}`}>
                        {offer.guestSegment}
                      </span>
                    </div>
                  </div>
                  <div className={`w-2 h-2 rounded-full ${offer.active ? 'bg-green-500' : 'bg-slate-300'}`} />
                </div>

                <p className="text-sm text-slate-600 dark:text-slate-400 mb-4">{offer.description}</p>

                <div className="flex items-center gap-3 mb-4">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-500 line-through">${offer.originalPrice}</p>
                    <p className="text-xl font-bold text-slate-900 dark:text-white">${offer.discountedPrice}</p>
                  </div>
                  <div className="px-2 py-1 bg-red-100 dark:bg-red-900/20 text-red-700 dark:text-red-400 rounded-lg">
                    <span className="text-sm font-bold">{offer.discountPercentage}% OFF</span>
                  </div>
                </div>

                <div className="space-y-2 mb-4">
                  {offer.conditions.slice(0, 2).map((condition, index) => (
                    <div key={index} className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                      <CheckCircle2 className="w-3 h-3 text-green-600 dark:text-green-400" />
                      <span>{condition}</span>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between pt-4 border-t border-slate-200 dark:border-slate-700">
                  <div className="text-center">
                    <p className="text-lg font-bold text-green-600 dark:text-green-400">{offer.conversionRate}%</p>
                    <p className="text-xs text-slate-600 dark:text-slate-400">Conversion</p>
                  </div>
                  <button className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                    <Edit className="w-4 h-4 text-slate-600 dark:text-slate-400" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default UpsellingEngine;
