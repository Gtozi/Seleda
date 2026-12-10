/**
 * Billing & Folio Module (Guest Portal)
 * Display current folio, charges by category, download invoice, split bill,
 * pay outstanding balance.
 *
 * DB-integrated: folio data is fetched from /api/reservations/:id/folio and all
 * payments/invoices go through src/services/folioService.ts. The legacy
 * hardcoded mock data and `// Simulate ...` stubs have been removed.
 */

import { useState, useEffect, useCallback } from 'react';
import {
  Receipt,
  Download,
  CreditCard,
  Split,
  AlertCircle,
  CheckCircle2,
  Calendar,
  DollarSign,
  X,
  Loader2,
} from 'lucide-react';
import {
  fetchReservationFolio,
  postPayment,
  PaymentSplit,
} from '../../../services/folioService';
import { MappedFolio, MappedFolioLine, MappedFolioPayment } from '../../../services/dataMapper';
import { usePublicSettings } from '../../PublicPortal/shared';
import { DEFAULT_GUEST_PORTAL_CONFIG } from '../../../config/guestPortalConfig';

interface BillingFolioModuleProps {
  reservationId?: string;
  guestId?: string;
}

const getCategoryColor = (lineType: string): string => {
  const colors: Record<string, string> = {
    Room: 'bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-900/20 dark:border-blue-700/50 dark:text-blue-400',
    'F&B': 'bg-orange-100 text-orange-700 border-orange-200 dark:bg-orange-900/20 dark:border-orange-700/50 dark:text-orange-400',
    Spa: 'bg-purple-100 text-purple-700 border-purple-200 dark:bg-purple-900/20 dark:border-purple-700/50 dark:text-purple-400',
    Transfer: 'bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-900/20 dark:border-emerald-700/50 dark:text-emerald-400',
    Laundry: 'bg-cyan-100 text-cyan-700 border-cyan-200 dark:bg-cyan-900/20 dark:border-cyan-700/50 dark:text-cyan-400',
    Extra: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-900/20 dark:border-slate-700/50 dark:text-slate-400',
  };
  return colors[lineType] || colors.Extra;
};

// ── Response-safety helpers ──
const asArray = (v: any): any[] => {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') {
    for (const k of ['data', 'items', 'records', 'rows', 'results', 'reservations', 'folios', 'lines', 'payments', 'charges']) {
      if (Array.isArray(v[k])) return v[k];
    }
  }
  return [];
};
const asObject = (v: any): Record<string, any> =>
  v && typeof v === 'object' && !Array.isArray(v) ? v : {};
const objOrNull = (v: any): Record<string, any> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? v : null;
const toText = (v: any): string => (v == null ? '' : typeof v === 'object' ? '' : String(v));
const num = (v: any): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : 0;
};
const fmtDate = (v: any): string => {
  const d = new Date(toText(v));
  return isNaN(d.getTime()) || !toText(v) ? '—' : d.toLocaleDateString();
};
const fmtDateTime = (v: any): string => {
  const t = toText(v);
  const d = new Date(t);
  return isNaN(d.getTime()) || !t ? '—' : d.toLocaleString();
};

const FOLIO_STATUSES = ['Open', 'Closed', 'Suspended', 'Pending'] as const;

const normalizeFolio = (f: any, i: number): MappedFolio => {
  const o = asObject(f);
  const status = toText(o.status);
  return {
    ...o,
    id: toText(o.id) || `folio-${i}`,
    reservationId: toText(o.reservationId ?? o.reservation_id),
    folioType: toText(o.folioType ?? o.folio_type),
    status: (FOLIO_STATUSES as readonly string[]).includes(status) ? status : 'Open',
    balance: num(o.balance),
    totalCharges: num(o.totalCharges ?? o.total_charges),
    totalPayments: num(o.totalPayments ?? o.total_payments),
    taxTotal: num(o.taxTotal ?? o.tax_total),
    serviceChargeTotal: num(o.serviceChargeTotal ?? o.service_charge_total),
    currency: toText(o.currency) || 'USD',
  } as MappedFolio;
};

const normalizeLine = (l: any, i: number): MappedFolioLine => {
  const o = asObject(l);
  return {
    ...o,
    id: toText(o.id) || `line-${i}`,
    folioId: toText(o.folioId ?? o.folio_id),
    transactionDate: toText(o.transactionDate ?? o.transaction_date ?? o.postingDate ?? o.posting_date),
    postingDate: toText(o.postingDate ?? o.posting_date ?? o.transactionDate ?? o.transaction_date),
    description: toText(o.description),
    amount: num(o.amount),
    quantity: num(o.quantity ?? 1),
    lineType: toText(o.lineType ?? o.line_type) || 'Extra',
    taxAmount: num(o.taxAmount ?? o.tax_amount),
    isVoided: !!(o.isVoided ?? o.is_voided),
    sourceModule: toText(o.sourceModule ?? o.source_module),
  } as MappedFolioLine;
};

const normalizePayment = (p: any, i: number): MappedFolioPayment => {
  const o = asObject(p);
  return {
    ...o,
    id: toText(o.id) || `payment-${i}`,
    folioId: toText(o.folioId ?? o.folio_id),
    paymentDate: toText(o.paymentDate ?? o.payment_date ?? o.createdAt ?? o.created_at),
    amount: num(o.amount),
    paymentMethod: toText(o.paymentMethod ?? o.payment_method) || 'Other',
    referenceNumber: toText(o.referenceNumber ?? o.reference_number) || undefined,
    isVoided: !!(o.isVoided ?? o.is_voided),
    isRefund: !!(o.isRefund ?? o.is_refund),
    postedToGl: !!(o.postedToGl ?? o.posted_to_gl),
  } as MappedFolioPayment;
};

function authHeaders(): Record<string, string> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('auth_token') : null;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

const BillingFolioModule: React.FC<BillingFolioModuleProps> = ({ reservationId, guestId }) => {
  const publicSettings = usePublicSettings();
  const paymentMethods = publicSettings.guestPortalConfig?.paymentMethods || DEFAULT_GUEST_PORTAL_CONFIG.paymentMethods;

  const [resolvedReservationId, setResolvedReservationId] = useState<string | undefined>();
  const [folios, setFolios] = useState<MappedFolio[]>([]);
  const [lines, setLines] = useState<MappedFolioLine[]>([]);
  const [payments, setPayments] = useState<MappedFolioPayment[]>([]);
  const [billingBreakdown, setBillingBreakdown] = useState<any | null>(null);
  const [consolidatedBalance, setConsolidatedBalance] = useState(0);
  const [consolidatedCharges, setConsolidatedCharges] = useState(0);
  const [consolidatedPayments, setConsolidatedPayments] = useState(0);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showSplitBillModal, setShowSplitBillModal] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState(paymentMethods[0] || 'Cash');
  const [paymentReference, setPaymentReference] = useState('');
  const [submittingPayment, setSubmittingPayment] = useState(false);

  const [splitWays, setSplitWays] = useState(2);
  const [splitMethods, setSplitMethods] = useState<string[]>([paymentMethods[0] || 'Cash', paymentMethods[0] || 'Cash']);
  const [submittingSplit, setSubmittingSplit] = useState(false);

  const [invoiceInFlight, setInvoiceInFlight] = useState(false);
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; message: string } | null>(null);

  const showToast = (kind: 'success' | 'error', message: string) => {
    setToast({ kind, message });
    setTimeout(() => setToast(null), 3500);
  };

  const loadFolio = useCallback(async () => {
    if (!reservationId && !guestId) {
      setFolios([]);
      setLines([]);
      setPayments([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      let resvId = reservationId;
      if (!resvId && guestId) {
        // Pick the in-house stay first, else the soonest upcoming reservation.
        const res = await fetch(`/api/guest-portal/reservations/${encodeURIComponent(guestId)}`, {
          headers: authHeaders(), credentials: 'include',
        });
        const payload = asObject(await res.json().catch(() => ({})));
        if (!res.ok) throw new Error(toText(payload.error) || `Failed to resolve stay (${res.status})`);
        const rows = asArray(payload.reservations).map(asObject);
        const today = new Date().toISOString().slice(0, 10);
        resvId = toText(rows.find(r => r.status === 'CheckedIn')?.id)
          || toText(rows.filter(r => ['Reserved', 'Pending', 'Confirmed'].includes(toText(r.status))
              && toText(r.checkInDate ?? r.check_in_date) <= today && toText(r.checkOutDate ?? r.check_out_date) >= today)[0]?.id)
          || toText(rows.filter(r => ['Reserved', 'Pending', 'Confirmed'].includes(toText(r.status)))
              .sort((a, b) => toText(a.checkInDate ?? a.check_in_date).localeCompare(toText(b.checkInDate ?? b.check_in_date)))[0]?.id);
        resvId = resvId || undefined;
      }
      if (!resvId) {
        setResolvedReservationId(undefined);
        setFolios([]);
        setLines([]);
        setPayments([]);
        return;
      }
      setResolvedReservationId(resvId);
      const data = asObject(await fetchReservationFolio(resvId, guestId));
      setFolios(asArray(data.folios).map(normalizeFolio));
      setLines(asArray(data.lines).map(normalizeLine));
      setPayments(asArray(data.payments).map(normalizePayment));
      setBillingBreakdown(objOrNull(data.billingBreakdown));
      setConsolidatedBalance(num(data.consolidatedBalance));
      setConsolidatedCharges(num(data.consolidatedCharges));
      setConsolidatedPayments(num(data.consolidatedPayments));
    } catch (err: any) {
      setError(toText(err?.message) || 'Failed to load folio');
    } finally {
      setLoading(false);
    }
  }, [reservationId, guestId]);

  useEffect(() => {
    loadFolio();
  }, [loadFolio]);

  // Use billing breakdown for tax/service charge when available, else sum from folios.
  const taxTotal = num(billingBreakdown?.taxTotal ?? billingBreakdown?.tax_total
    ?? folios.reduce((s, f) => s + num(asObject(f).taxTotal), 0));
  const serviceChargeTotal = num(billingBreakdown?.serviceChargeTotal ?? billingBreakdown?.service_charge_total
    ?? folios.reduce((s, f) => s + num(asObject(f).serviceChargeTotal), 0));
  const currency = toText(folios[0]?.currency) || 'USD';
  const folioStatus = folios.some((f) => f.status === 'Open') ? 'Open' : folios.length ? 'Closed' : '—';
  const primaryFolio = folios[0] || null;

  // Keep payment amount in sync with balance when modal opens.
  useEffect(() => {
    if (showPaymentModal) setPaymentAmount(consolidatedBalance > 0 ? consolidatedBalance : 0);
  }, [showPaymentModal, consolidatedBalance]);

  // Invoice generation is staff-only (it writes invoice + journal-entry
  // records), so guests get a folio statement rendered from the loaded data.
  const handleDownloadStatement = () => {
    if (!primaryFolio) return;
    setInvoiceInFlight(true);
    try {
      const statement = {
        type: 'folio_statement',
        generatedAt: new Date().toISOString(),
        reservationId: resolvedReservationId,
        currency,
        status: folioStatus,
        totals: {
          charges: consolidatedCharges,
          payments: consolidatedPayments,
          tax: taxTotal,
          serviceCharge: serviceChargeTotal,
          balance: consolidatedBalance,
        },
        charges: lines.map((l) => ({
          date: l.transactionDate,
          description: l.description,
          type: l.lineType,
          quantity: (l as any).quantity,
          amount: l.amount,
        })),
        payments: payments.map((p) => ({
          date: p.paymentDate,
          method: p.paymentMethod,
          reference: p.referenceNumber,
          amount: p.amount,
        })),
      };
      const blob = new Blob([JSON.stringify(statement, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `folio-statement-${resolvedReservationId || 'guest'}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('success', 'Folio statement downloaded');
    } catch (err: any) {
      showToast('error', toText(err?.message) || 'Failed to download statement');
    } finally {
      setInvoiceInFlight(false);
    }
  };

  const handleMakePayment = async () => {
    if (!resolvedReservationId) return;
    if (!paymentMethod || typeof paymentAmount !== 'number' || paymentAmount <= 0) {
      showToast('error', 'A positive amount and payment method are required');
      return;
    }
    if (paymentAmount > consolidatedBalance + 0.05) {
      showToast('error', 'Payment amount exceeds outstanding balance');
      return;
    }
    setSubmittingPayment(true);
    try {
      const split: PaymentSplit = {
        amount: paymentAmount,
        paymentMethod,
        reference: paymentReference.trim() || null,
      };
      await postPayment(resolvedReservationId, split, guestId);
      showToast('success', 'Payment recorded');
      setShowPaymentModal(false);
      setPaymentReference('');
      await loadFolio();
    } catch (err: any) {
      showToast('error', toText(err?.message) || 'Failed to process payment');
    } finally {
      setSubmittingPayment(false);
    }
  };

  const handleSplitBill = async () => {
    if (!resolvedReservationId) return;
    if (splitWays < 2 || splitWays > 10) {
      showToast('error', 'Split ways must be between 2 and 10');
      return;
    }
    const perPerson = consolidatedBalance / splitWays;
    if (!(perPerson > 0)) {
      showToast('error', 'Outstanding balance must be greater than zero to split');
      return;
    }
    setSubmittingSplit(true);
    try {
      const splits: PaymentSplit[] = Array.from({ length: splitWays }, (_, i) => ({
        amount: Math.round(perPerson * 100) / 100,
        paymentMethod: splitMethods[i] || PAYMENT_METHODS[0],
      }));
      // Adjust last split for rounding so the total exactly matches the balance.
      const total = splits.reduce((s, p) => s + p.amount, 0);
      splits[splits.length - 1].amount = Math.round((perPerson + (consolidatedBalance - total)) * 100) / 100;

      await postPayment(resolvedReservationId, splits, guestId);
      showToast('success', `Bill split into ${splitWays} payments`);
      setShowSplitBillModal(false);
      await loadFolio();
    } catch (err: any) {
      showToast('error', toText(err?.message) || 'Failed to split bill');
    } finally {
      setSubmittingSplit(false);
    }
  };

  const updateSplitMethod = (index: number, method: string) => {
    setSplitMethods((prev) => {
      const next = [...prev];
      next[index] = method;
      return next;
    });
  };

  // No guest context at all — match the other guest modules' sign-in state
  if (!guestId && !reservationId) {
    return (
      <div className="p-4 sm:p-6">
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-8 sm:p-12 text-center">
          <Receipt className="w-12 h-12 mx-auto text-slate-300 dark:text-slate-600 mb-4" />
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white mb-2">Sign in required</h3>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Sign in to view your folio and manage payments.
          </p>
        </div>
      </div>
    );
  }

  // Guest signed in but no stay could be resolved
  if (!reservationId && !resolvedReservationId && !loading && !error) {
    return (
      <div className="p-4 sm:p-6">
        <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-xl p-4 sm:p-6 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-amber-600 mt-0.5" />
          <div>
            <h3 className="font-semibold text-amber-800 dark:text-amber-400">No reservation found</h3>
            <p className="text-sm text-amber-700 dark:text-amber-500 mt-1">
              There is no current or upcoming stay linked to your account, so no folio is available yet.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Billing & Folio</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            View your folio and manage payments
          </p>
        </div>
        <button
          onClick={handleDownloadStatement}
          disabled={invoiceInFlight || !primaryFolio}
          className="flex items-center gap-2 px-4 py-2.5 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-900/20 transition text-sm font-medium disabled:opacity-50 shrink-0"
        >
          {invoiceInFlight ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download size={16} />}
          Download Statement
        </button>
      </div>

      {/* Toast */}
      {toast && (
        <div
          className={`flex items-center gap-2 px-4 py-3 rounded-lg text-sm font-medium ${
            toast.kind === 'success'
              ? 'bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-400 border border-green-200 dark:border-green-800'
              : 'bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-800'
          }`}
        >
          {toast.kind === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
          {toast.message}
        </div>
      )}

      {loading ? (
        <div className="flex flex-col items-center justify-center py-16 text-slate-500">
          <Loader2 className="w-8 h-8 animate-spin mb-3" />
          <p className="text-sm">Loading folio...</p>
        </div>
      ) : error ? (
        <div className="flex flex-col items-center justify-center py-16 text-red-600 dark:text-red-400">
          <AlertCircle className="w-8 h-8 mb-3" />
          <p className="text-sm">{error}</p>
          <button onClick={loadFolio} className="mt-3 text-sm text-indigo-600 hover:underline">
            Try again
          </button>
        </div>
      ) : folios.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-slate-500 dark:text-slate-400">
          <Receipt className="w-8 h-8 mb-3 opacity-50" />
          <p className="text-sm">No folio available for this reservation yet.</p>
        </div>
      ) : (
        <>
          {/* Folio Summary */}
          <div className="bg-gradient-to-br from-indigo-500 to-purple-600 rounded-xl p-4 sm:p-6 text-white">
            <div className="flex flex-wrap items-start justify-between gap-3 mb-6">
              <div>
                <div className="text-sm font-medium opacity-90 mb-1">Folio Status</div>
                <div className="flex items-center gap-2">
                  <Receipt size={22} />
                  <span className="text-xl sm:text-2xl font-bold">{folioStatus}</span>
                </div>
              </div>
              <div className="sm:text-right">
                <div className="text-sm font-medium opacity-90 mb-1">Outstanding Balance</div>
                <div className="text-2xl sm:text-3xl font-bold">
                  {currency} {consolidatedBalance.toFixed(2)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="bg-white/10 rounded-lg p-3 backdrop-blur">
                <div className="text-xs opacity-75 mb-1">Total Charges</div>
                <div className="text-lg font-bold">{currency} {consolidatedCharges.toFixed(2)}</div>
              </div>
              <div className="bg-white/10 rounded-lg p-3 backdrop-blur">
                <div className="text-xs opacity-75 mb-1">Payments</div>
                <div className="text-lg font-bold">{currency} {consolidatedPayments.toFixed(2)}</div>
              </div>
              <div className="bg-white/10 rounded-lg p-3 backdrop-blur">
                <div className="text-xs opacity-75 mb-1">Tax</div>
                <div className="text-lg font-bold">{currency} {taxTotal.toFixed(2)}</div>
              </div>
              <div className="bg-white/10 rounded-lg p-3 backdrop-blur">
                <div className="text-xs opacity-75 mb-1">Service Charge</div>
                <div className="text-lg font-bold">{currency} {serviceChargeTotal.toFixed(2)}</div>
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <button
              onClick={() => setShowPaymentModal(true)}
              disabled={consolidatedBalance <= 0}
              className="flex items-center justify-center gap-3 p-4 bg-emerald-600 text-white rounded-xl hover:bg-emerald-700 transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <CreditCard size={24} />
              <div className="text-left">
                <div className="font-semibold">Pay Outstanding Balance</div>
                <div className="text-sm opacity-90">{currency} {consolidatedBalance.toFixed(2)}</div>
              </div>
            </button>
            <button
              onClick={() => setShowSplitBillModal(true)}
              disabled={consolidatedBalance <= 0}
              className="flex items-center justify-center gap-3 p-4 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-900/20 transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Split size={24} />
              <div className="text-left">
                <div className="font-semibold">Split Bill</div>
                <div className="text-sm opacity-90">Divide charges among guests</div>
              </div>
            </button>
          </div>

          {/* Folio Lines */}
          <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4 sm:p-6">
            <h3 className="text-lg font-semibold text-slate-900 dark:text-white mb-4">Folio Details</h3>
            {lines.length === 0 ? (
              <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                No charge lines on this folio.
              </div>
            ) : (
              <div className="space-y-3">
                {lines.map((line) => (
                  <div
                    key={line.id}
                    className="flex items-start sm:items-center justify-between gap-3 p-3.5 sm:p-4 border border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-900/20"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4 min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Calendar size={14} className="text-slate-400" />
                        <span className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                          {fmtDate(line.transactionDate)}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 dark:text-white break-words">{line.description}</div>
                        <div
                          className={`px-2 py-0.5 rounded-full text-xs font-medium border ${getCategoryColor(
                            line.lineType
                          )} inline-block mt-1`}
                        >
                          {line.lineType}
                        </div>
                      </div>
                    </div>
                    <div className="font-semibold text-slate-900 dark:text-white shrink-0">
                      {currency} {line.amount.toFixed(2)}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Summary */}
            <div className="mt-6 pt-4 sm:pt-6 border-t border-slate-200 dark:border-slate-700">
              <div className="space-y-2">
                <div className="flex justify-between text-sm">
                  <span className="text-slate-600 dark:text-slate-400">Subtotal (Charges)</span>
                  <span className="font-medium text-slate-900 dark:text-white">
                    {currency} {consolidatedCharges.toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-slate-600 dark:text-slate-400">Tax</span>
                  <span className="font-medium text-slate-900 dark:text-white">
                    {currency} {taxTotal.toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-slate-600 dark:text-slate-400">Service Charge</span>
                  <span className="font-medium text-slate-900 dark:text-white">
                    {currency} {serviceChargeTotal.toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-slate-600 dark:text-slate-400">Payments</span>
                  <span className="font-medium text-emerald-600 dark:text-emerald-400">
                    -{currency} {consolidatedPayments.toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between text-lg font-bold pt-2 border-t border-slate-200 dark:border-slate-700">
                  <span className="text-slate-900 dark:text-white">Balance Due</span>
                  <span className={consolidatedBalance > 0 ? 'text-indigo-600 dark:text-indigo-400' : 'text-emerald-600'}>
                    {currency} {consolidatedBalance.toFixed(2)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Payments History */}
          {payments.length > 0 && (
            <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4 sm:p-6">
              <h3 className="text-lg font-semibold text-slate-900 dark:text-white mb-4">Payment History</h3>
              <div className="space-y-2">
                {payments.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between p-3 border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    <div className="flex items-center gap-3">
                      <CreditCard size={16} className="text-slate-400" />
                      <div>
                        <div className="text-sm font-medium text-slate-900 dark:text-white">{p.paymentMethod}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {fmtDateTime(p.paymentDate)}
                          {p.referenceNumber ? ` · Ref ${p.referenceNumber}` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                      {currency} {p.amount.toFixed(2)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* Payment Modal */}
      {showPaymentModal && (
        <div className="fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center z-50">
          <div className="bg-white dark:bg-slate-800 rounded-t-2xl sm:rounded-xl p-4 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 max-w-md w-full sm:mx-4 max-h-[85dvh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-slate-900 dark:text-white">Make Payment</h3>
              <button
                onClick={() => setShowPaymentModal(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X size={20} />
              </button>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                  Payment Amount
                </label>
                <div className="relative">
                  <DollarSign size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={paymentAmount}
                    onChange={(e) => setPaymentAmount(parseFloat(e.target.value) || 0)}
                    className="w-full pl-10 pr-4 py-2 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                  Payment Method
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full px-4 py-2 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {paymentMethods.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                  Reference (optional)
                </label>
                <input
                  type="text"
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value)}
                  placeholder="Transaction reference"
                  className="w-full px-4 py-2 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div className="p-4 bg-slate-50 dark:bg-slate-900/20 rounded-lg">
                <div className="flex justify-between items-center">
                  <span className="text-sm text-slate-600 dark:text-slate-400">Remaining Balance</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {currency} {Math.max(0, consolidatedBalance - paymentAmount).toFixed(2)}
                  </span>
                </div>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                This records your payment on the folio for the front desk to reconcile (e.g. a
                mobile-money or bank-transfer reference). No card is charged by this action.
              </p>
            </div>
            <div className="flex justify-end gap-3 mt-6">
              <button
                onClick={() => setShowPaymentModal(false)}
                className="px-4 py-2 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-900/20 transition text-sm font-medium"
              >
                Cancel
              </button>
              <button
                onClick={handleMakePayment}
                disabled={submittingPayment}
                className="flex items-center gap-2 px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition text-sm font-medium disabled:opacity-50"
              >
                {submittingPayment ? <Loader2 className="w-4 h-4 animate-spin" /> : <CreditCard size={16} />}
                Process Payment
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Split Bill Modal */}
      {showSplitBillModal && (
        <div className="fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center z-50">
          <div className="bg-white dark:bg-slate-800 rounded-t-2xl sm:rounded-xl p-4 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 max-w-md w-full sm:mx-4 max-h-[85dvh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-slate-900 dark:text-white">Split Bill</h3>
              <button
                onClick={() => setShowSplitBillModal(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X size={20} />
              </button>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                  Number of Ways to Split
                </label>
                <input
                  type="number"
                  min={2}
                  max={10}
                  value={splitWays}
                  onChange={(e) => {
                    const n = Math.max(2, Math.min(10, parseInt(e.target.value, 10) || 2));
                    setSplitWays(n);
                    setSplitMethods((prev) =>
                      Array.from({ length: n }, (_, i) => prev[i] || paymentMethods[0] || 'Cash')
                    );
                  }}
                  className="w-full px-4 py-2 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {Array.from({ length: splitWays }, (_, i) => (
                  <div key={i} className="flex items-center gap-3">
                    <span className="text-sm text-slate-500 w-6">#{i + 1}</span>
                    <select
                      value={splitMethods[i] || paymentMethods[0] || 'Cash'}
                      onChange={(e) => updateSplitMethod(i, e.target.value)}
                      className="flex-1 px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      {paymentMethods.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                    <span className="text-sm font-medium text-slate-900 dark:text-white w-24 text-right">
                      {currency} {(consolidatedBalance / splitWays).toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="p-4 bg-slate-50 dark:bg-slate-900/20 rounded-lg">
                <div className="flex justify-between items-center">
                  <span className="text-sm text-slate-600 dark:text-slate-400">Amount per Person</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {currency} {(consolidatedBalance / splitWays).toFixed(2)}
                  </span>
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-3 mt-6">
              <button
                onClick={() => setShowSplitBillModal(false)}
                className="px-4 py-2 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-900/20 transition text-sm font-medium"
              >
                Cancel
              </button>
              <button
                onClick={handleSplitBill}
                disabled={submittingSplit}
                className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition text-sm font-medium disabled:opacity-50"
              >
                {submittingSplit ? <Loader2 className="w-4 h-4 animate-spin" /> : <Split size={16} />}
                Split Bill
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default BillingFolioModule;
