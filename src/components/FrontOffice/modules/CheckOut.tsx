/**
 * Front Office Check-Out Module
 * Settlement and folio closure
 *
 * Fully DB-integrated: fetches checked-in reservations + their folios from
 * Supabase via checkOutService, supports search/filter, per-step checklist
 * toggling, settlement/refund payments, guest feedback, folio closure,
 * invoice printing/download, and check-out completion.
 */

import { useState, useEffect, useCallback } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  LogOut,
  FileText,
  CreditCard,
  DollarSign,
  CheckCircle2,
  Clock,
  Printer,
  RefreshCw,
  Filter,
  Receipt,
  MessageSquare,
  Download,
  Star,
  BedDouble,
  Calendar,
  X,
  Search,
  Loader2,
  AlertCircle,
  Users,
  UserCircle,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import {
  getPendingCheckOuts,
  searchCheckOuts,
  updateCheckOutStep,
  getFolioDetails,
  processSettlement,
  processRefund,
  submitGuestFeedback,
  getRecentFeedback,
  closeFolio,
  completeCheckOut,
  toggleLateCheckOut,
  getReservationForInvoice,
  printGroupInvoice,
  downloadInvoiceCsv,
  processGroupSettlement,
  markStepForGroup,
  expressCheckOutGroup,
  crossCheckFolioForAction,
  crossCheckFolioForGroup,
  autoCheckBillSteps,
  type CheckOutRequest,
  type FolioDetails,
  type GroupBatchResult,
  type BillAction,
  type FolioCrossCheckResult,
} from '../../../services/checkOutService';
import { supabase } from '../../../lib/supabase';
import { useERP } from '../../../context/ERPContext';
import UnifiedInvoiceTemplate, { type InvoiceItem, type InvoicePayment } from '../../Shared/UnifiedInvoiceTemplate';
import UnifiedDocumentTemplate from '../../Shared/UnifiedDocumentTemplate';
import { fetchRuntimeDocumentTemplate } from '../../../services/documentTemplateService';

type PaymentMethod = 'cash' | 'credit_card' | 'debit_card' | 'bank_transfer' | 'mobile_payment';

interface FeedbackEntry {
  id: string;
  guest_name: string;
  rating: number;
  comment: string | null;
  feedback_date: string;
  reservation_id: string | null;
}

const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'credit_card', label: 'Credit Card' },
  { value: 'debit_card', label: 'Debit Card' },
  { value: 'bank_transfer', label: 'Bank Transfer' },
  { value: 'mobile_payment', label: 'Mobile Payment' },
];

interface CheckOutProps {
  onNavigateToFolio?: (reservationId: string) => void;
}

// ── API response normalization helpers ────────────────────────────────────
const asArray = <T = any>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const asObject = (v: unknown): Record<string, any> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, any>) : {};
const toText = (v: unknown, fallback = ''): string =>
  v === null || v === undefined ? fallback : String(v);
const num = (v: unknown, fallback = 0): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const fmtDate = (v: unknown): string => {
  if (!v) return '';
  const d = new Date(v as any);
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString();
};
const nightsBetween = (checkIn: unknown, checkOut: unknown, fallback = 1): number => {
  const a = new Date(checkIn as any).getTime();
  const b = new Date(checkOut as any).getTime();
  if (isNaN(a) || isNaN(b)) return fallback;
  return Math.max(1, Math.ceil((b - a) / (1000 * 60 * 60 * 24)));
};

const CHECK_OUT_STATUSES = ['pending', 'in-progress', 'completed', 'failed'] as const;

const normalizeCheckOutRequest = (r: any): CheckOutRequest => {
  const o = asObject(r);
  const statusRaw = toText(o.status ?? o.check_out_status, 'pending');
  const status: CheckOutRequest['status'] = (CHECK_OUT_STATUSES as readonly string[]).includes(statusRaw)
    ? (statusRaw as CheckOutRequest['status'])
    : 'pending';
  return {
    id: toText(o.id ?? o.reservationId, ''),
    guestName: toText(o.guestName ?? o.guest_name, 'Guest'),
    reservationId: toText(o.reservationId ?? o.reservation_id ?? o.id, ''),
    roomNumber: toText(o.roomNumber ?? o.room_number, 'Unassigned'),
    roomType: toText(o.roomType ?? o.room_type, 'Standard'),
    checkInDate: toText(o.checkInDate ?? o.check_in_date, ''),
    checkOutDate: toText(o.checkOutDate ?? o.check_out_date, ''),
    checkOutTime: toText(o.checkOutTime ?? o.check_out_time, '11:00'),
    nights: Math.max(1, num(o.nights, 1)),
    status,
    folioId: o.folioId != null ? toText(o.folioId) : null,
    folioBalance: num(o.folioBalance ?? o.folio_balance, 0),
    balance: num(o.balance, 0),
    lateCheckoutRequested: Boolean(o.lateCheckoutRequested ?? o.late_check_out_requested),
    lateCheckoutFee: o.lateCheckoutFee != null ? num(o.lateCheckoutFee) : undefined,
    invoiceReviewed: Boolean(o.invoiceReviewed),
    settlementProcessed: Boolean(o.settlementProcessed),
    refundProcessed: Boolean(o.refundProcessed),
    feedbackCollected: Boolean(o.feedbackCollected),
    folioClosed: Boolean(o.folioClosed),
    groupBookingId: o.groupBookingId ?? o.group_booking_id ?? null,
    bookingGroupId: o.bookingGroupId ?? o.booking_group_id ?? null,
  };
};

const normalizeGroupBooking = (g: any) => {
  const o = asObject(g);
  const name = toText(o.group_name ?? o.name ?? o.id, '');
  return {
    ...o,
    id: toText(o.id, ''),
    group_name: name,
    name,
    contact_name: toText(o.contact_name, ''),
    contact_email: toText(o.contact_email, ''),
    contact_phone: toText(o.contact_phone, ''),
    contact_company: toText(o.contact_company, ''),
  };
};

const normalizeFolioDetails = (d: any): FolioDetails => {
  const o = asObject(d);
  const folio = o.folio && typeof o.folio === 'object' ? o.folio : null;
  return {
    folio,
    charges: asArray(o.charges),
    payments: asArray(o.payments),
    balance: num(o.balance, 0),
  };
};

const normalizeFeedbackEntry = (f: any): FeedbackEntry => {
  const o = asObject(f);
  return {
    id: toText(o.id, ''),
    guest_name: toText(o.guest_name ?? o.guestName, 'Guest'),
    rating: Math.min(5, Math.max(1, num(o.rating, 0))),
    comment: o.comment == null ? null : toText(o.comment),
    feedback_date: toText(o.feedback_date ?? o.feedbackDate, ''),
    reservation_id: o.reservation_id != null ? toText(o.reservation_id) : null,
  };
};

const CheckOut = ({ onNavigateToFolio }: CheckOutProps) => {
  const { formatAmount, globalHotelSettings, currentPropertyId } = useERP();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const selectedReservationId = searchParams.get('reservationId') || undefined;
  const [checkOuts, setCheckOuts] = useState<CheckOutRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'in-progress' | 'completed'>('all');
  const [showFilterPanel, setShowFilterPanel] = useState(false);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Modals
  const [invoiceModalCheckOut, setInvoiceModalCheckOut] = useState<CheckOutRequest | null>(null);
  const [folioDetails, setFolioDetails] = useState<FolioDetails | null>(null);
  const [folioLoading, setFolioLoading] = useState(false);

  const [settlementCheckOut, setSettlementCheckOut] = useState<CheckOutRequest | null>(null);
  const [settlementAmount, setSettlementAmount] = useState(0);
  const [settlementMethod, setSettlementMethod] = useState<PaymentMethod>('credit_card');
  const [settlementReference, setSettlementReference] = useState('');

  const [refundCheckOut, setRefundCheckOut] = useState<CheckOutRequest | null>(null);
  const [refundAmount, setRefundAmount] = useState(0);
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>('credit_card');
  const [refundReference, setRefundReference] = useState('');

  const [feedbackCheckOut, setFeedbackCheckOut] = useState<CheckOutRequest | null>(null);
  const [feedbackRating, setFeedbackRating] = useState(5);
  const [feedbackComment, setFeedbackComment] = useState('');

  const [showFeedbackList, setShowFeedbackList] = useState(false);
  const [feedbackList, setFeedbackList] = useState<FeedbackEntry[]>([]);
  const [feedbackListLoading, setFeedbackListLoading] = useState(false);

  const [invoicePrintProps, setInvoicePrintProps] = useState<{
    invoiceNumber: string;
    date: string;
    title: string;
    customerName: string;
    customerEmail?: string;
    customerPhone?: string;
    roomNo?: string;
    stayDetails?: { checkIn?: string; checkOut?: string; nights?: number; roomType?: string; rate?: number };
    items: InvoiceItem[];
    subtotal: number;
    total: number;
    payments: InvoicePayment[];
    balanceDue: number;
  } | null>(null);

  const [clearanceModal, setClearanceModal] = useState<{
    title: string;
    referenceNumber: string;
    recipientName: string;
    body: string;
    variables: Record<string, string | number | null | undefined>;
  } | null>(null);

  // Group check-out state
  const selectedGroupId = searchParams.get('groupId') || undefined;
  const selectedGroupName = searchParams.get('groupName') || undefined;
  const [groupBookings, setGroupBookings] = useState<any[]>([]);
  const [groupCheckOuts, setGroupCheckOuts] = useState<CheckOutRequest[]>([]);
  const [expandedGroupIds, setExpandedGroupIds] = useState<Set<string>>(new Set());
  const [groupActionLoading, setGroupActionLoading] = useState(false);

  // Group-level settlement modal state
  const [groupSettlement, setGroupSettlement] = useState<{
    group: any;
    members: CheckOutRequest[];
  } | null>(null);
  const [groupSettlementAmount, setGroupSettlementAmount] = useState(0);
  const [groupSettlementMethod, setGroupSettlementMethod] = useState<PaymentMethod>('credit_card');
  const [groupSettlementReference, setGroupSettlementReference] = useState('');

  // Fetch check-outs from database
  const fetchCheckOuts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      let data: CheckOutRequest[];
      if (searchTerm.trim()) {
        data = asArray<CheckOutRequest>(await searchCheckOuts(searchTerm.trim())).map(normalizeCheckOutRequest);
      } else {
        data = asArray<CheckOutRequest>(await getPendingCheckOuts()).map(normalizeCheckOutRequest);
      }

      // If a specific reservation is selected (e.g. navigated from Front Desk), filter for it
      if (selectedReservationId) {
        data = data.filter((co) => co.reservationId === selectedReservationId);
      }

      if (statusFilter !== 'all') {
        data = data.filter((co) => co.status === statusFilter);
      }

      setCheckOuts(data);
    } catch (err) {
      console.error('Error fetching check-outs:', err);
      setError('Failed to load check-outs. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [searchTerm, statusFilter, selectedReservationId]);

  useEffect(() => {
    fetchCheckOuts();
  }, [fetchCheckOuts, refreshTrigger]);

  // Fetch group bookings with checked-in reservations (eligible for group check-out)
  useEffect(() => {
    const fetchGroupCheckOuts = async () => {
      try {
        // Fetch group bookings that are checked in
        const { data: groups, error: groupsError } = await supabase
          .from('group_bookings')
          .select('*')
          .in('status', ['CheckedIn', 'Confirmed']);
        if (groupsError) throw groupsError;

        // Fetch checked-in reservations linked to groups
        const { data: groupRes, error: resError } = await supabase
          .from('reservations')
          .select(`
            id, guest_name, guest_email, guest_phone, room_type, room_number,
            check_in_date, check_out_date, status, total_amount, deposit_amount,
            late_check_out_requested, group_booking_id, booking_group_id, notes,
            adults, children
          `)
          .in('status', ['CheckedIn', 'CheckedOut']);
        if (resError) throw resError;

        setGroupBookings(asArray<any>(groups).map(normalizeGroupBooking));

        // Build CheckOutRequest for each group member (reuse the service's build logic via getPendingCheckOuts)
        // We filter the already-fetched checkOuts by group membership
        const groupCheckOutList = asArray<any>(groupRes).map((res: any) => {
          const resObj = asObject(res);
          const matching = checkOuts.find((co) => co.reservationId === toText(resObj.id));
          if (matching) return matching;
          // Fallback: construct a minimal CheckOutRequest
          const fallbackBalance = Math.max(0, num(resObj.total_amount) - num(resObj.deposit_amount));
          const resId = toText(resObj.id);
          return normalizeCheckOutRequest({
            id: `CO-${resId}`,
            guestName: resObj.guest_name,
            reservationId: resId,
            roomNumber: resObj.room_number || 'Unassigned',
            roomType: resObj.room_type,
            checkInDate: resObj.check_in_date,
            checkOutDate: resObj.check_out_date,
            checkOutTime: '11:00',
            nights: nightsBetween(resObj.check_in_date, resObj.check_out_date),
            status: resObj.status === 'CheckedOut' ? 'completed' : 'pending',
            folioId: null,
            folioBalance: 0,
            balance: fallbackBalance,
            lateCheckoutRequested: Boolean(resObj.late_check_out_requested),
            // Auto-check rules: invoice & settlement when balance === 0, refund when balance >= 0
            invoiceReviewed: fallbackBalance === 0,
            settlementProcessed: fallbackBalance === 0,
            refundProcessed: fallbackBalance >= 0,
            feedbackCollected: false,
            folioClosed: false,
            groupBookingId: resObj.group_booking_id || null,
            bookingGroupId: resObj.booking_group_id || null,
          });
        });
        setGroupCheckOuts(groupCheckOutList);

        // Auto-expand the group selected via URL param
        if (selectedGroupId) {
          setExpandedGroupIds((prev) => new Set(prev).add(selectedGroupId));
        }
      } catch (error) {
        console.error('Error fetching group check-outs:', error);
      }
    };
    fetchGroupCheckOuts();
  }, [refreshTrigger, selectedGroupId, checkOuts]);

  const statusColors: Record<string, string> = {
    pending: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400',
    'in-progress': 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
    completed: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400',
    failed: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
  };

  const checkOutSteps = [
    { id: 'invoice', label: 'Invoice Review', icon: FileText, description: 'Review folio charges' },
    { id: 'settlement', label: 'Settlement', icon: CreditCard, description: 'Process payment' },
    { id: 'refund', label: 'Refund Processing', icon: DollarSign, description: 'Handle refunds' },
    { id: 'feedback', label: 'Feedback Collection', icon: MessageSquare, description: 'Guest feedback' },
    { id: 'folio', label: 'Folio Closure', icon: Receipt, description: 'Close folio' },
  ] as const;

  const handleRefresh = () => setRefreshTrigger((prev) => prev + 1);

  const handleSearch = (value: string) => setSearchTerm(value);

  // Local optimistic update helper for a single check-out field
  const updateLocalStep = (reservationId: string, step: keyof CheckOutRequest, value: unknown) => {
    setCheckOuts((prev) =>
      prev.map((co) =>
        co.reservationId === reservationId ? { ...co, [step]: value } : co
      )
    );
  };

  // ── Folio cross-check helper ────────────────────────────────────────────
  // Before any bill-related action, verify the folio state against the DB.
  // If routing is needed and onNavigateToFolio is available, route the user
  // to the Folio & Billing module and return null. Otherwise return the
  // fresh cross-check result so the caller can proceed (and optionally use
  // the live folio details).
  const crossCheckAndRoute = async (
    checkOut: CheckOutRequest,
    action: BillAction
  ): Promise<FolioCrossCheckResult | null> => {
    const check = await crossCheckFolioForAction(checkOut.reservationId, checkOut, action);
    if (check.needsRouting) {
      if (onNavigateToFolio) {
        alert(check.reason);
        onNavigateToFolio(checkOut.reservationId);
        return null;
      }
      // No folio navigation available — still warn but let the caller decide.
      alert(`Folio attention needed:\n\n${check.reason}\n\nPlease visit Folio & Billing to resolve this before proceeding.`);
      return null;
    }
    return check;
  };

  // Toggle a checklist step
  const handleStepToggle = async (checkOut: CheckOutRequest, step: keyof CheckOutRequest) => {
    setBusyId(checkOut.reservationId);
    const newValue = !checkOut[step];
    const success = await updateCheckOutStep(checkOut.reservationId, step as any, newValue);
    if (success) {
      updateLocalStep(checkOut.reservationId, step, newValue as boolean);
    } else {
      alert('Failed to update step. Please try again.');
    }
    setBusyId(null);
  };

  // ── Invoice Review ──────────────────────────────────────────────────────
  const handleReviewInvoice = async (checkOut: CheckOutRequest) => {
    setBusyId(checkOut.reservationId);
    // Cross-check folio before opening invoice review
    const check = await crossCheckAndRoute(checkOut, 'invoice');
    if (!check) {
      setBusyId(null);
      return;
    }
    setInvoiceModalCheckOut(checkOut);
    setFolioLoading(true);
    setFolioDetails(null);
    try {
      // Use the fresh details from the cross-check
      setFolioDetails(normalizeFolioDetails(check.details));
      // Mark invoice reviewed step if not already
      if (!checkOut.invoiceReviewed) {
        const ok = await updateCheckOutStep(checkOut.reservationId, 'invoiceReviewed', true);
        if (ok) updateLocalStep(checkOut.reservationId, 'invoiceReviewed', true);
      }
    } catch (err) {
      console.error('Error loading folio details:', err);
      alert('Failed to load folio details.');
    } finally {
      setFolioLoading(false);
      setBusyId(null);
    }
  };

  // ── Settlement ──────────────────────────────────────────────────────────
  const openSettlementModal = async (checkOut: CheckOutRequest) => {
    setBusyId(checkOut.reservationId);
    // Cross-check folio — routes to Folio & Billing if there's an open
    // folio with a balance (full payment workflow lives there).
    const check = await crossCheckAndRoute(checkOut, 'settlement');
    if (!check) {
      setBusyId(null);
      return;
    }
    // Folio balance is 0 or no folio — use the modal fallback
    setSettlementCheckOut(checkOut);
    setSettlementAmount(checkOut.balance > 0 ? checkOut.balance : 0);
    setSettlementMethod('credit_card');
    setSettlementReference('');
    setBusyId(null);
  };

  const handleProcessSettlement = async () => {
    if (!settlementCheckOut) return;
    if (settlementAmount <= 0) {
      alert('Settlement amount must be greater than zero.');
      return;
    }
    setBusyId(settlementCheckOut.reservationId);
    const ok = await processSettlement(
      settlementCheckOut.reservationId,
      settlementAmount,
      settlementMethod,
      settlementReference
    );
    if (ok) {
      const newBalance = Math.max(0, settlementCheckOut.balance - settlementAmount);
      const stepOk = await updateCheckOutStep(settlementCheckOut.reservationId, 'settlementProcessed', true);
      if (stepOk) {
        updateLocalStep(settlementCheckOut.reservationId, 'settlementProcessed', true);
        updateLocalStep(settlementCheckOut.reservationId, 'balance', newBalance);
      }
      // Auto-check invoice/settlement when balance === 0, refund when balance >= 0
      const auto = await autoCheckBillSteps(settlementCheckOut.reservationId, newBalance);
      if (auto.invoiceReviewed) updateLocalStep(settlementCheckOut.reservationId, 'invoiceReviewed', true);
      if (auto.settlementProcessed) updateLocalStep(settlementCheckOut.reservationId, 'settlementProcessed', true);
      if (auto.refundProcessed) updateLocalStep(settlementCheckOut.reservationId, 'refundProcessed', true);
      setSettlementCheckOut(null);
      setRefreshTrigger((prev) => prev + 1);
    } else {
      alert('Failed to process settlement. Please try again.');
    }
    setBusyId(null);
  };

  // ── Refund ──────────────────────────────────────────────────────────────
  const openRefundModal = async (checkOut: CheckOutRequest) => {
    setBusyId(checkOut.reservationId);
    // Cross-check folio — refunds require an existing folio with payments
    const check = await crossCheckAndRoute(checkOut, 'refund');
    if (!check) {
      setBusyId(null);
      return;
    }
    setRefundCheckOut(checkOut);
    setRefundAmount(0);
    setRefundMethod('credit_card');
    setRefundReference('');
    setBusyId(null);
  };

  const handleProcessRefund = async () => {
    if (!refundCheckOut) return;
    if (refundAmount <= 0) {
      alert('Refund amount must be greater than zero.');
      return;
    }
    setBusyId(refundCheckOut.reservationId);
    const ok = await processRefund(
      refundCheckOut.reservationId,
      refundAmount,
      refundMethod,
      refundReference
    );
    if (ok) {
      const stepOk = await updateCheckOutStep(refundCheckOut.reservationId, 'refundProcessed', true);
      if (stepOk) updateLocalStep(refundCheckOut.reservationId, 'refundProcessed', true);
      setRefundCheckOut(null);
      setRefreshTrigger((prev) => prev + 1);
    } else {
      alert('Failed to process refund. Please try again.');
    }
    setBusyId(null);
  };

  // ── Feedback ────────────────────────────────────────────────────────────
  const openFeedbackModal = (checkOut: CheckOutRequest) => {
    setFeedbackCheckOut(checkOut);
    setFeedbackRating(5);
    setFeedbackComment('');
  };

  const handleSubmitFeedback = async () => {
    if (!feedbackCheckOut) return;
    if (feedbackRating < 1 || feedbackRating > 5) {
      alert('Rating must be between 1 and 5.');
      return;
    }
    setBusyId(feedbackCheckOut.reservationId);
    const ok = await submitGuestFeedback(
      feedbackCheckOut.reservationId,
      feedbackCheckOut.guestName,
      feedbackRating,
      feedbackComment
    );
    if (ok) {
      const stepOk = await updateCheckOutStep(feedbackCheckOut.reservationId, 'feedbackCollected', true);
      if (stepOk) updateLocalStep(feedbackCheckOut.reservationId, 'feedbackCollected', true);
      setFeedbackCheckOut(null);
    } else {
      alert('Failed to submit feedback. Please try again.');
    }
    setBusyId(null);
  };

  // ── Folio Closure ───────────────────────────────────────────────────────
  const handleCloseFolio = async (checkOut: CheckOutRequest) => {
    if (!checkOut.invoiceReviewed || !checkOut.settlementProcessed) {
      alert('Please complete invoice review and settlement before closing the folio.');
      return;
    }
    setBusyId(checkOut.reservationId);
    // Cross-check folio — verifies folio exists, is open, and has zero balance
    const check = await crossCheckAndRoute(checkOut, 'closeFolio');
    if (!check) {
      setBusyId(null);
      return;
    }
    if (!confirm('Close this folio? This action finalizes the guest account.')) {
      setBusyId(null);
      return;
    }
    const ok = await closeFolio(checkOut.reservationId);
    if (ok) {
      const stepOk = await updateCheckOutStep(checkOut.reservationId, 'folioClosed', true);
      if (stepOk) updateLocalStep(checkOut.reservationId, 'folioClosed', true);
      setRefreshTrigger((prev) => prev + 1);
    } else {
      alert('Failed to close folio. Please try again.');
    }
    setBusyId(null);
  };

  // ── Complete Check-Out ──────────────────────────────────────────────────
  const handleCompleteCheckOut = async (checkOut: CheckOutRequest) => {
    const allDone =
      checkOut.invoiceReviewed &&
      checkOut.settlementProcessed &&
      checkOut.refundProcessed &&
      checkOut.feedbackCollected &&
      checkOut.folioClosed;
    if (!allDone) {
      alert('All check-out steps must be completed before finishing.');
      return;
    }
    setBusyId(checkOut.reservationId);
    // Cross-check folio — verifies the folio is actually closed in the DB
    const check = await crossCheckAndRoute(checkOut, 'complete');
    if (!check) {
      setBusyId(null);
      return;
    }
    if (!confirm(`Complete check-out for ${checkOut.guestName}? This will mark the reservation as checked out.`)) {
      setBusyId(null);
      return;
    }
    const ok = await completeCheckOut(checkOut.reservationId);
    if (ok) {
      setCheckOuts((prev) =>
        prev.map((co) =>
          co.reservationId === checkOut.reservationId ? { ...co, status: 'completed' } : co
        )
      );
      alert('Check-out completed successfully!');
    } else {
      alert('Failed to complete check-out. Please try again.');
    }
    setBusyId(null);
  };

  // ── Express Check-Out (zero balance) ────────────────────────────────────
  const handleExpressCheckOut = async (checkOut: CheckOutRequest) => {
    if (checkOut.balance > 0) {
      alert('Express check-out is only available for guests with a zero balance.');
      return;
    }
    setBusyId(checkOut.reservationId);
    // Cross-check folio — verifies zero balance and closed folio in DB
    const check = await crossCheckAndRoute(checkOut, 'express');
    if (!check) {
      setBusyId(null);
      return;
    }
    if (!confirm(`Process express check-out for ${checkOut.guestName}?`)) {
      setBusyId(null);
      return;
    }
    // Mark all required steps
    const steps: (keyof CheckOutRequest)[] = [
      'invoiceReviewed',
      'settlementProcessed',
      'refundProcessed',
      'feedbackCollected',
      'folioClosed',
    ];
    for (const step of steps) {
      if (!(checkOut as any)[step]) {
        await updateCheckOutStep(checkOut.reservationId, step as any, true);
        updateLocalStep(checkOut.reservationId, step, true);
      }
    }
    if (checkOut.folioId) {
      await closeFolio(checkOut.reservationId);
    }
    const ok = await completeCheckOut(checkOut.reservationId);
    if (ok) {
      setCheckOuts((prev) =>
        prev.map((co) =>
          co.reservationId === checkOut.reservationId ? { ...co, status: 'completed' } : co
        )
      );
      alert('Express check-out completed successfully!');
    } else {
      alert('Failed to complete express check-out.');
    }
    setBusyId(null);
  };

  // ── Late Check-Out ──────────────────────────────────────────────────────
  const handleToggleLateCheckOut = async (checkOut: CheckOutRequest) => {
    setBusyId(checkOut.reservationId);
    const newValue = !checkOut.lateCheckoutRequested;
    const ok = await toggleLateCheckOut(checkOut.reservationId, newValue);
    if (ok) {
      updateLocalStep(checkOut.reservationId, 'lateCheckoutRequested', newValue);
    } else {
      alert('Failed to update late check-out request.');
    }
    setBusyId(null);
  };

  // ── Print / Download ────────────────────────────────────────────────────
  const openBrandedInvoice = async (reservationId: string) => {
    const [reservationRaw, detailsRaw] = await Promise.all([
      getReservationForInvoice(reservationId),
      getFolioDetails(reservationId),
    ]);
    const reservation = asObject(reservationRaw);
    if (!reservation || Object.keys(reservation).length === 0) {
      alert('Failed to load reservation details for printing');
      return;
    }
    const details = normalizeFolioDetails(detailsRaw);
    const checkIn = fmtDate(reservation.check_in_date) || undefined;
    const checkOut = fmtDate(reservation.check_out_date) || undefined;
    const nights = nightsBetween(reservation.check_in_date, reservation.check_out_date);
    const items: InvoiceItem[] = details.charges.length > 0
      ? details.charges.map((c: any) => ({
          productName: toText(c.description || c.line_type, 'Folio Charge'),
          quantity: num(c.quantity, 1),
          price: num(c.unit_price ?? c.amount, 0),
        }))
      : [{
          productName: `Room Accommodation (${toText(reservation.room_type, 'Standard')})`,
          quantity: nights,
          price: num(reservation.rate ?? (num(reservation.total_amount) / nights), 0),
        }];
    const totalCharges = items.reduce((s, it) => s + it.price * it.quantity, 0);
    const payments: InvoicePayment[] = details.payments.map((p: any) => ({
      method: `${toText(p.payment_method, 'Payment')}${p.is_refund ? ' (Refund)' : ''}`,
      amount: num(p.amount, 0) * (p.is_refund ? -1 : 1),
      date: fmtDate(p.payment_date) || undefined,
    }));
    setInvoicePrintProps({
      invoiceNumber: toText(details.folio?.folio_number, `INV-${reservationId}`),
      date: new Date().toLocaleDateString(),
      title: 'GUEST FOLIO INVOICE',
      customerName: toText(reservation.guest_name, 'Guest'),
      customerEmail: toText(reservation.guest_email) || undefined,
      customerPhone: toText(reservation.guest_phone) || undefined,
      roomNo: toText(reservation.room_number) || undefined,
      stayDetails: {
        checkIn,
        checkOut,
        nights,
        roomType: toText(reservation.room_type, 'Standard'),
        rate: num(reservation.rate, 0),
      },
      items,
      subtotal: totalCharges,
      total: totalCharges,
      payments,
      balanceDue: num(details.balance, 0),
    });
  };

  const handlePrintClearance = async (checkOut: CheckOutRequest) => {
    setBusyId(checkOut.reservationId);
    try {
      const template = await fetchRuntimeDocumentTemplate('check_out_clearance', currentPropertyId);
      const fallbackBody = [
        'GUEST CHECK-OUT CLEARANCE',
        '',
        `Guest Name: ${checkOut.guestName}`,
        `Reservation ID: ${checkOut.reservationId}`,
        `Room: ${checkOut.roomNumber} (${checkOut.roomType})`,
        `Check-In Date: ${fmtDate(checkOut.checkInDate)}`,
        `Departure Date: ${fmtDate(checkOut.checkOutDate)}`,
        `Final Balance: ${formatAmount(checkOut.balance)}`,
        '',
        'All room keys/keycards have been returned and all folio charges have been reviewed and settled. Thank you for staying with us.',
      ].join('\n');
      setClearanceModal({
        title: template?.name || 'Check-Out & Key Return Clearance',
        referenceNumber: checkOut.reservationId,
        recipientName: checkOut.guestName,
        body: template?.body || fallbackBody,
        variables: {
          guestName: checkOut.guestName,
          reservationId: checkOut.reservationId,
          roomNumber: checkOut.roomNumber,
          roomType: checkOut.roomType,
          checkOutDate: fmtDate(checkOut.checkOutDate),
          amount: formatAmount(checkOut.balance),
        },
      });
    } finally {
      setBusyId(null);
    }
  };

  const handlePrintInvoice = async (checkOut: CheckOutRequest) => {
    setBusyId(checkOut.reservationId);
    try {
      await openBrandedInvoice(checkOut.reservationId);
    } finally {
      setBusyId(null);
    }
  };

  const handleDownloadInvoice = async (checkOut: CheckOutRequest) => {
    setBusyId(checkOut.reservationId);
    try {
      const [reservationRaw, detailsRaw] = await Promise.all([
        getReservationForInvoice(checkOut.reservationId),
        getFolioDetails(checkOut.reservationId),
      ]);
      const reservation = asObject(reservationRaw);
      if (reservation && Object.keys(reservation).length > 0) {
        downloadInvoiceCsv(reservation, normalizeFolioDetails(detailsRaw));
      } else {
        alert('Failed to load reservation details for download');
      }
    } finally {
      setBusyId(null);
    }
  };

  // ── Feedback list (Quick Action) ────────────────────────────────────────
  const handleViewFeedback = async () => {
    setShowFeedbackList(true);
    setFeedbackListLoading(true);
    try {
      const list = await getRecentFeedback(10);
      setFeedbackList(asArray<any>(list).map(normalizeFeedbackEntry));
    } finally {
      setFeedbackListLoading(false);
    }
  };

  // ── Group check-out handlers ─────────────────────────────────────────────
  const toggleGroupExpand = (groupId: string) => {
    setExpandedGroupIds((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  // Update a group member's step locally
  const updateGroupMemberLocal = (reservationId: string, step: keyof CheckOutRequest, value: unknown) => {
    setGroupCheckOuts((prev) =>
      prev.map((co) =>
        co.reservationId === reservationId ? { ...co, [step]: value } : co
      )
    );
  };

  // Toggle a checklist step for a group member
  const handleGroupMemberStepToggle = async (checkOut: CheckOutRequest, step: keyof CheckOutRequest) => {
    setBusyId(checkOut.reservationId);
    const newValue = !checkOut[step];
    const success = await updateCheckOutStep(checkOut.reservationId, step as any, newValue);
    if (success) {
      updateGroupMemberLocal(checkOut.reservationId, step, newValue);
    } else {
      alert('Failed to update step. Please try again.');
    }
    setBusyId(null);
  };

  // Review invoice for a group member
  const handleGroupMemberReviewInvoice = async (checkOut: CheckOutRequest) => {
    setBusyId(checkOut.reservationId);
    // Cross-check folio before opening invoice review
    const check = await crossCheckAndRoute(checkOut, 'invoice');
    if (!check) {
      setBusyId(null);
      return;
    }
    setInvoiceModalCheckOut(checkOut);
    setFolioLoading(true);
    setFolioDetails(null);
    try {
      setFolioDetails(normalizeFolioDetails(check.details));
      if (!checkOut.invoiceReviewed) {
        const ok = await updateCheckOutStep(checkOut.reservationId, 'invoiceReviewed', true);
        if (ok) updateGroupMemberLocal(checkOut.reservationId, 'invoiceReviewed', true);
      }
    } catch (err) {
      console.error('Error loading folio details:', err);
      alert('Failed to load folio details.');
    } finally {
      setFolioLoading(false);
      setBusyId(null);
    }
  };

  // Settlement for a group member (opens same modal — cross-check inside)
  const handleGroupMemberSettlement = async (checkOut: CheckOutRequest) => {
    await openSettlementModal(checkOut);
  };

  // Complete check-out for a single group member
  const handleGroupMemberCompleteCheckOut = async (checkOut: CheckOutRequest) => {
    const allDone =
      checkOut.invoiceReviewed &&
      checkOut.settlementProcessed &&
      checkOut.refundProcessed &&
      checkOut.feedbackCollected &&
      checkOut.folioClosed;
    if (!allDone) {
      alert('All check-out steps must be completed before finishing.');
      return;
    }
    setBusyId(checkOut.reservationId);
    // Cross-check folio — verifies the folio is actually closed in the DB
    const check = await crossCheckAndRoute(checkOut, 'complete');
    if (!check) {
      setBusyId(null);
      return;
    }
    if (!confirm(`Complete check-out for ${checkOut.guestName}?`)) {
      setBusyId(null);
      return;
    }
    const ok = await completeCheckOut(checkOut.reservationId);
    if (ok) {
      updateGroupMemberLocal(checkOut.reservationId, 'status', 'completed');
      alert('Check-out completed successfully!');
    } else {
      alert('Failed to complete check-out. Please try again.');
    }
    setBusyId(null);
  };

  // Express check-out for a single group member
  const handleGroupMemberExpressCheckOut = async (checkOut: CheckOutRequest) => {
    if (checkOut.balance > 0) {
      alert('Express check-out is only available for guests with a zero balance.');
      return;
    }
    setBusyId(checkOut.reservationId);
    // Cross-check folio — verifies zero balance and closed folio in DB
    const check = await crossCheckAndRoute(checkOut, 'express');
    if (!check) {
      setBusyId(null);
      return;
    }
    if (!confirm(`Process express check-out for ${checkOut.guestName}?`)) {
      setBusyId(null);
      return;
    }
    const steps: (keyof CheckOutRequest)[] = ['invoiceReviewed', 'settlementProcessed', 'refundProcessed', 'feedbackCollected', 'folioClosed'];
    for (const step of steps) {
      if (!(checkOut as any)[step]) {
        await updateCheckOutStep(checkOut.reservationId, step as any, true);
        updateGroupMemberLocal(checkOut.reservationId, step, true);
      }
    }
    if (checkOut.folioId) {
      await closeFolio(checkOut.reservationId);
    }
    const ok = await completeCheckOut(checkOut.reservationId);
    if (ok) {
      updateGroupMemberLocal(checkOut.reservationId, 'status', 'completed');
      alert('Express check-out completed successfully!');
    } else {
      alert('Failed to complete express check-out.');
    }
    setBusyId(null);
  };

  // Print invoice for a single group member
  const handleGroupMemberPrintInvoice = async (checkOut: CheckOutRequest) => {
    setBusyId(checkOut.reservationId);
    try {
      await openBrandedInvoice(checkOut.reservationId);
    } finally {
      setBusyId(null);
    }
  };

  // ── Group-level batch handlers ───────────────────────────────────────────

  // Helper: summarize a list of GroupBatchResult into an alert string
  const summarizeBatchResults = (results: GroupBatchResult[]): string => {
    const success = results.filter((r) => r.success);
    const failed = results.filter((r) => !r.success);
    let msg = `${success.length} of ${results.length} succeeded.`;
    if (failed.length > 0) {
      msg += `\n\nFailed:\n${failed.map((r) => `• ${r.guestName}: ${r.error || 'Unknown error'}`).join('\n')}`;
    }
    return msg;
  };

  // Mark invoice reviewed for all group members (parallel) — with folio cross-check
  const handleGroupMarkAllInvoicesReviewed = async (groupMembers: CheckOutRequest[]) => {
    const pending = groupMembers.filter((m) => !m.invoiceReviewed);
    if (pending.length === 0) {
      alert('All members already have invoices reviewed.');
      return;
    }
    setGroupActionLoading(true);
    // Cross-check folios for all pending members in parallel
    const checks = await crossCheckFolioForGroup(pending, 'invoice');
    const needsRouting = checks.filter((c) => c.check.needsRouting);
    if (needsRouting.length > 0) {
      setGroupActionLoading(false);
      const reasons = needsRouting.map((c) => `• ${c.member.guestName}: ${c.check.reason}`).join('\n');
      if (onNavigateToFolio) {
        alert(`The following member(s) need folio attention before invoice review:\n\n${reasons}\n\nRouting to Folio & Billing for the first member.`);
        onNavigateToFolio(needsRouting[0].member.reservationId);
      } else {
        alert(`The following member(s) need folio attention before invoice review:\n\n${reasons}\n\nPlease visit Folio & Billing to resolve these before proceeding.`);
      }
      return;
    }
    if (!confirm(`Mark invoice reviewed for ${pending.length} member(s)?`)) {
      setGroupActionLoading(false);
      return;
    }
    const results = await markStepForGroup(pending, 'invoiceReviewed', true);
    results.forEach((r) => {
      if (r.success) updateGroupMemberLocal(r.reservationId, 'invoiceReviewed', true);
    });
    setGroupActionLoading(false);
    setRefreshTrigger((prev) => prev + 1);
    alert(summarizeBatchResults(results));
  };

  // Mark refund processed for all group members (parallel)
  const handleGroupMarkAllRefundsProcessed = async (groupMembers: CheckOutRequest[]) => {
    const pending = groupMembers.filter((m) => !m.refundProcessed);
    if (pending.length === 0) {
      alert('All members already have refunds processed.');
      return;
    }
    if (!confirm(`Mark refund processed for ${pending.length} member(s)?`)) return;
    setGroupActionLoading(true);
    const results = await markStepForGroup(pending, 'refundProcessed', true);
    results.forEach((r) => {
      if (r.success) updateGroupMemberLocal(r.reservationId, 'refundProcessed', true);
    });
    setGroupActionLoading(false);
    setRefreshTrigger((prev) => prev + 1);
    alert(summarizeBatchResults(results));
  };

  // Mark feedback collected for all group members (parallel)
  const handleGroupMarkAllFeedbackCollected = async (groupMembers: CheckOutRequest[]) => {
    const pending = groupMembers.filter((m) => !m.feedbackCollected);
    if (pending.length === 0) {
      alert('All members already have feedback collected.');
      return;
    }
    if (!confirm(`Mark feedback collected for ${pending.length} member(s)?`)) return;
    setGroupActionLoading(true);
    const results = await markStepForGroup(pending, 'feedbackCollected', true);
    results.forEach((r) => {
      if (r.success) updateGroupMemberLocal(r.reservationId, 'feedbackCollected', true);
    });
    setGroupActionLoading(false);
    setRefreshTrigger((prev) => prev + 1);
    alert(summarizeBatchResults(results));
  };

  // Close folios for all group members (parallel) — with folio cross-check
  const handleGroupCloseFoliosAll = async (groupMembers: CheckOutRequest[]) => {
    const pending = groupMembers.filter((co) => !co.folioClosed && co.folioId);
    if (pending.length === 0) {
      alert('No open folios to close (or no folios exist).');
      return;
    }
    setGroupActionLoading(true);
    // Cross-check folios for all pending members in parallel
    const checks = await crossCheckFolioForGroup(pending, 'closeFolio');
    const needsRouting = checks.filter((c) => c.check.needsRouting);
    if (needsRouting.length > 0) {
      setGroupActionLoading(false);
      const reasons = needsRouting.map((c) => `• ${c.member.guestName}: ${c.check.reason}`).join('\n');
      if (onNavigateToFolio) {
        alert(`The following member(s) need folio attention before closing:\n\n${reasons}\n\nRouting to Folio & Billing for the first member.`);
        onNavigateToFolio(needsRouting[0].member.reservationId);
      } else {
        alert(`The following member(s) need folio attention before closing:\n\n${reasons}\n\nPlease visit Folio & Billing to resolve these before proceeding.`);
      }
      return;
    }
    if (!confirm(`Close folios for ${pending.length} member(s)?`)) {
      setGroupActionLoading(false);
      return;
    }
    const tasks = pending.map(async (co) => {
      const ok = await closeFolio(co.reservationId);
      if (ok) {
        await updateCheckOutStep(co.reservationId, 'folioClosed', true);
        updateGroupMemberLocal(co.reservationId, 'folioClosed', true);
      }
      return { reservationId: co.reservationId, guestName: co.guestName, success: ok, error: ok ? undefined : 'Failed to close folio' };
    });
    const results = await Promise.all(tasks);
    setGroupActionLoading(false);
    setRefreshTrigger((prev) => prev + 1);
    alert(summarizeBatchResults(results));
  };

  // Express check-out for all zero-balance group members (parallel) — with folio cross-check
  const handleGroupExpressCheckOutAll = async (group: any, groupMembers: CheckOutRequest[]) => {
    const eligible = groupMembers.filter((co) => co.balance <= 0 && co.status !== 'completed');
    if (eligible.length === 0) {
      alert('No eligible zero-balance members for express check-out.');
      return;
    }
    setGroupActionLoading(true);
    // Cross-check folios for all eligible members in parallel
    const checks = await crossCheckFolioForGroup(eligible, 'express');
    const needsRouting = checks.filter((c) => c.check.needsRouting);
    if (needsRouting.length > 0) {
      setGroupActionLoading(false);
      const reasons = needsRouting.map((c) => `• ${c.member.guestName}: ${c.check.reason}`).join('\n');
      if (onNavigateToFolio) {
        alert(`The following member(s) need folio attention before express check-out:\n\n${reasons}\n\nRouting to Folio & Billing for the first member.`);
        onNavigateToFolio(needsRouting[0].member.reservationId);
      } else {
        alert(`The following member(s) need folio attention before express check-out:\n\n${reasons}\n\nPlease visit Folio & Billing to resolve these before proceeding.`);
      }
      return;
    }
    if (!confirm(`Express check-out for ${eligible.length} zero-balance member(s) in group "${group.group_name || group.name || group.id}"?`)) {
      setGroupActionLoading(false);
      return;
    }
    const results = await expressCheckOutGroup(eligible);
    results.forEach((r) => {
      if (r.success) updateGroupMemberLocal(r.reservationId, 'status', 'completed');
    });
    const successCount = results.filter((r) => r.success).length;
    if (successCount > 0 && group.id) {
      await supabase.from('group_bookings').update({ status: 'Completed' }).eq('id', group.id);
    }
    setGroupActionLoading(false);
    setRefreshTrigger((prev) => prev + 1);
    alert(summarizeBatchResults(results));
  };

  // Open the group-level settlement modal — with folio cross-check
  const handleGroupSettlementOpen = async (group: any, groupMembers: CheckOutRequest[]) => {
    const payable = groupMembers.filter((m) => m.balance > 0);
    if (payable.length === 0) {
      alert('No members have an outstanding balance to settle.');
      return;
    }
    setGroupActionLoading(true);
    // Cross-check folios for all payable members in parallel
    const checks = await crossCheckFolioForGroup(payable, 'settlement');
    const needsRouting = checks.filter((c) => c.check.needsRouting);
    if (needsRouting.length > 0) {
      setGroupActionLoading(false);
      const reasons = needsRouting.map((c) => `• ${c.member.guestName}: ${c.check.reason}`).join('\n');
      if (onNavigateToFolio) {
        alert(`The following member(s) need folio attention before group settlement:\n\n${reasons}\n\nRouting to Folio & Billing for the first member.`);
        onNavigateToFolio(needsRouting[0].member.reservationId);
      } else {
        alert(`The following member(s) need folio attention before group settlement:\n\n${reasons}\n\nPlease visit Folio & Billing to resolve these before proceeding.`);
      }
      return;
    }
    // Use fresh balances from the cross-check for the modal
    const freshMembers = groupMembers.map((m) => {
      const check = checks.find((c) => c.member.reservationId === m.reservationId);
      if (check) {
        return { ...m, balance: num(check.check.details?.balance), folioBalance: num(check.check.details?.balance) };
      }
      return m;
    });
    const totalBalance = freshMembers.reduce((s, m) => s + Math.max(0, m.balance), 0);
    setGroupSettlement({ group, members: freshMembers });
    setGroupSettlementAmount(totalBalance);
    setGroupSettlementMethod('credit_card');
    setGroupSettlementReference('');
    setGroupActionLoading(false);
  };

  // Process the group-level settlement
  const handleGroupSettlementProcess = async () => {
    if (!groupSettlement) return;
    if (groupSettlementAmount <= 0) {
      alert('Settlement amount must be greater than zero.');
      return;
    }
    const { group, members } = groupSettlement;
    const payable = members.filter((m) => m.balance > 0);
    if (payable.length === 0) {
      alert('No members have an outstanding balance to settle.');
      return;
    }
    setGroupActionLoading(true);
    const results = await processGroupSettlement(
      payable,
      groupSettlementAmount,
      groupSettlementMethod,
      groupSettlementReference
    );
    results.forEach((r) => {
      if (r.success) {
        updateGroupMemberLocal(r.reservationId, 'settlementProcessed', true);
        const member = members.find((m) => m.reservationId === r.reservationId);
        if (member) {
          const totalBalance = members.reduce((s, m) => s + Math.max(0, m.balance), 0);
          const proportional = groupSettlementAmount < totalBalance && totalBalance > 0;
          const settled = proportional
            ? Math.min(member.balance, Math.round((groupSettlementAmount * member.balance / totalBalance) * 100) / 100)
            : member.balance;
          const remainingBalance = Math.max(0, member.balance - settled);
          updateGroupMemberLocal(r.reservationId, 'balance', remainingBalance);
          // Auto-check invoice/settlement when balance === 0, refund when balance >= 0
          if (remainingBalance === 0) {
            updateGroupMemberLocal(r.reservationId, 'invoiceReviewed', true);
            updateGroupMemberLocal(r.reservationId, 'settlementProcessed', true);
          }
          if (remainingBalance >= 0) updateGroupMemberLocal(r.reservationId, 'refundProcessed', true);
        }
      }
    });
    setGroupActionLoading(false);
    setGroupSettlement(null);
    setRefreshTrigger((prev) => prev + 1);
    alert(`Group settlement for "${group.group_name || group.name || group.id}":\n\n${summarizeBatchResults(results)}`);
  };

  // Complete check-out for all eligible group members (parallel) — with folio cross-check
  const handleGroupCompleteCheckOutAll = async (group: any, groupMembers: CheckOutRequest[]) => {
    const eligible = groupMembers.filter((co) =>
      co.invoiceReviewed && co.settlementProcessed && co.refundProcessed && co.feedbackCollected && co.folioClosed && co.status !== 'completed'
    );
    if (eligible.length === 0) {
      alert('No members have completed all check-out steps yet.');
      return;
    }
    setGroupActionLoading(true);
    // Cross-check folios for all eligible members in parallel
    const checks = await crossCheckFolioForGroup(eligible, 'complete');
    const needsRouting = checks.filter((c) => c.check.needsRouting);
    if (needsRouting.length > 0) {
      setGroupActionLoading(false);
      const reasons = needsRouting.map((c) => `• ${c.member.guestName}: ${c.check.reason}`).join('\n');
      if (onNavigateToFolio) {
        alert(`The following member(s) need folio attention before completing check-out:\n\n${reasons}\n\nRouting to Folio & Billing for the first member.`);
        onNavigateToFolio(needsRouting[0].member.reservationId);
      } else {
        alert(`The following member(s) need folio attention before completing check-out:\n\n${reasons}\n\nPlease visit Folio & Billing to resolve these before proceeding.`);
      }
      return;
    }
    if (!confirm(`Complete check-out for all ${eligible.length} eligible member(s) in group "${group.group_name || group.name || group.id}"?`)) {
      setGroupActionLoading(false);
      return;
    }
    const tasks = eligible.map(async (co) => {
      const ok = await completeCheckOut(co.reservationId);
      if (ok) updateGroupMemberLocal(co.reservationId, 'status', 'completed');
      return { reservationId: co.reservationId, guestName: co.guestName, success: ok, error: ok ? undefined : 'Failed to complete check-out' };
    });
    const results = await Promise.all(tasks);
    const successCount = results.filter((r) => r.success).length;
    // Update group booking status only when ALL members are checked out
    const allMembersComplete = groupMembers.every((m) => m.status === 'completed' || results.find((r) => r.reservationId === m.reservationId && r.success));
    if (successCount > 0 && allMembersComplete && group.id) {
      await supabase.from('group_bookings').update({ status: 'Completed' }).eq('id', group.id);
    }
    setGroupActionLoading(false);
    setRefreshTrigger((prev) => prev + 1);
    alert(summarizeBatchResults(results));
  };

  // Print group invoice (primary contact + per-member folio summary)
  const handlePrintGroupInvoice = async (group: any, groupMembers: CheckOutRequest[]) => {
    setGroupActionLoading(true);
    try {
      // Fetch folio details for each member
      const memberFolios: { reservationId: string; details: FolioDetails }[] = [];
      for (const co of groupMembers) {
        const details = normalizeFolioDetails(await getFolioDetails(co.reservationId));
        memberFolios.push({ reservationId: co.reservationId, details });
      }
      // Build a members array with reservation data for the invoice
      const membersData = groupMembers.map((co) => ({
        id: co.reservationId,
        guest_name: co.guestName,
        guest_email: '',
        guest_phone: '',
        room_type: co.roomType,
        room_number: co.roomNumber,
        check_in_date: co.checkInDate,
        check_out_date: co.checkOutDate,
        adults: 1,
        children: 0,
        total_amount: co.folioBalance,
      }));
      printGroupInvoice(group, membersData, memberFolios, {
        hotelName: globalHotelSettings.customHotelName,
        hotelAddress: globalHotelSettings.customHotelAddress,
        hotelPhone: globalHotelSettings.contactPhone,
        hotelEmail: globalHotelSettings.contactEmail,
        hotelTin: globalHotelSettings.hotelTin,
        hotelVatNo: globalHotelSettings.hotelVatNo,
        formatAmount,
      });
    } finally {
      setGroupActionLoading(false);
    }
  };

  const checklistItems: {
    key: keyof CheckOutRequest;
    label: string;
    description: string;
    icon: typeof FileText;
  }[] = [
    { key: 'invoiceReviewed', label: 'Invoice Reviewed', description: 'Review folio charges', icon: FileText },
    { key: 'settlementProcessed', label: 'Settlement Processed', description: 'Payment settlement', icon: CreditCard },
    { key: 'refundProcessed', label: 'Refund Processed', description: 'Handle refunds', icon: DollarSign },
    { key: 'feedbackCollected', label: 'Feedback Collected', description: 'Guest feedback', icon: MessageSquare },
    { key: 'folioClosed', label: 'Folio Closed', description: 'Close folio', icon: Receipt },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Check-Out</h1>
          <p className="text-gray-600 dark:text-gray-400 mt-1">Settlement and folio closure</p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={handleRefresh}
            disabled={loading}
            className="flex items-center gap-2 px-4 py-2 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-700 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            onClick={() => setShowFilterPanel((v) => !v)}
            className={`flex items-center gap-2 px-4 py-2 border rounded-lg transition-colors ${
              showFilterPanel || statusFilter !== 'all'
                ? 'bg-blue-600 text-white border-blue-600'
                : 'bg-white dark:bg-slate-800 border-gray-200 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-700'
            }`}
          >
            <Filter className="w-4 h-4" />
            Filter
          </button>
        </div>
      </div>

      {/* Filter Panel */}
      {showFilterPanel && (
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 shadow-sm p-4">
          <div className="flex items-center gap-4 flex-wrap">
            <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Status:</span>
            {(['all', 'pending', 'in-progress', 'completed'] as const).map((s) => (
              <button
                key={s}
                onClick={() => setStatusFilter(s)}
                className={`px-3 py-1.5 text-sm rounded-lg border transition-colors ${
                  statusFilter === s
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white dark:bg-slate-900 border-gray-200 dark:border-slate-700 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-700'
                }`}
              >
                {s === 'all' ? 'All' : s.replace('-', ' ')}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Check-Out Process Steps (static guide) */}
      <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 shadow-sm p-6">
        <h2 className="text-lg font-bold text-gray-900 dark:text-white mb-4">Check-Out Process</h2>
        <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
          {checkOutSteps.map((step, index) => {
            const Icon = step.icon;
            return (
              <div key={step.id} className="flex flex-col items-center text-center p-4 bg-gray-50 dark:bg-slate-900/50 rounded-lg">
                <div className="w-12 h-12 bg-red-100 dark:bg-red-900/30 rounded-full flex items-center justify-center mb-3">
                  <Icon className="w-6 h-6 text-red-600 dark:text-red-400" />
                </div>
                <div className="text-sm font-medium text-gray-900 dark:text-white mb-1">{step.label}</div>
                <div className="text-xs text-gray-500 dark:text-gray-400">{step.description}</div>
                <div className="mt-2 text-xs font-medium text-gray-400">Step {index + 1}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Pending Check-Outs (includes group bookings as expandable rows) */}
      <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 shadow-sm">
        <div className="p-4 border-b border-gray-200 dark:border-slate-700 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-bold text-gray-900 dark:text-white">Pending Check-Outs</h2>
            {selectedReservationId && (
              <span className="ml-1 text-xs font-normal text-blue-600 dark:text-blue-400">
                (filtered by selected reservation)
              </span>
            )}
            {selectedGroupName && (
              <span className="ml-1 px-2 py-0.5 text-xs font-medium rounded-full bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300">
                {selectedGroupName}
              </span>
            )}
            {groupBookings.filter((g) => {
              const members = groupCheckOuts.filter((r) => r.groupBookingId === g.id || r.bookingGroupId === g.id);
              return members.length > 0;
            }).length > 0 && (
              <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300 flex items-center gap-1">
                <Users className="w-3 h-3" />
                {groupBookings.filter((g) => {
                  const members = groupCheckOuts.filter((r) => r.groupBookingId === g.id || r.bookingGroupId === g.id);
                  return members.length > 0;
                }).length} group(s)
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => handleSearch(e.target.value)}
                placeholder="Search by guest or reservation ID..."
                className="pl-9 pr-4 py-2 border border-gray-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>
        </div>

        {/* States */}
        {loading ? (
          <div className="p-12 flex flex-col items-center justify-center text-gray-500 dark:text-gray-400">
            <Loader2 className="w-8 h-8 animate-spin mb-3" />
            <p>Loading check-outs...</p>
          </div>
        ) : error ? (
          <div className="p-12 flex flex-col items-center justify-center text-red-600 dark:text-red-400">
            <AlertCircle className="w-8 h-8 mb-3" />
            <p>{error}</p>
            <button onClick={handleRefresh} className="mt-3 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700">
              Retry
            </button>
          </div>
        ) : checkOuts.length === 0 && (groupBookings.length === 0 || groupCheckOuts.length === 0) ? (
          <div className="p-12 flex flex-col items-center justify-center text-gray-500 dark:text-gray-400">
            <LogOut className="w-8 h-8 mb-3" />
            <p>No check-outs found{searchTerm ? ` for "${searchTerm}"` : ''}.</p>
          </div>
        ) : (
          <>
          {/* ── Group check-outs (expandable/collapsible rows with per-member check-out) ── */}
          <div className="divide-y divide-gray-200 dark:divide-slate-700">
            {groupBookings.map((group) => {
              const groupMembers = groupCheckOuts.filter(
                (r) => r.groupBookingId === group.id || r.bookingGroupId === group.id
              );
              if (groupMembers.length === 0) return null;
              const isExpanded = expandedGroupIds.has(group.id);
              const groupName = group.group_name || group.name || group.id;
              const allInvoice = groupMembers.every((m) => m.invoiceReviewed);
              const allSettlement = groupMembers.every((m) => m.settlementProcessed);
              const allRefund = groupMembers.every((m) => m.refundProcessed);
              const allFeedback = groupMembers.every((m) => m.feedbackCollected);
              const allFolio = groupMembers.every((m) => m.folioClosed);
              const allComplete = groupMembers.every((m) => m.status === 'completed');
              const totalBalance = groupMembers.reduce((s, m) => s + Math.max(0, m.balance), 0);
              const zeroBalanceCount = groupMembers.filter((m) => m.balance <= 0 && m.status !== 'completed').length;
              const completedCount = groupMembers.filter((m) => m.status === 'completed').length;

              return (
                <div key={`group-${group.id}`} className="p-4 bg-purple-50/30 dark:bg-purple-900/10">
                  {/* Group header row */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <button
                        onClick={() => toggleGroupExpand(group.id)}
                        className="p-1 hover:bg-gray-100 dark:hover:bg-slate-700 rounded transition-colors"
                      >
                        {isExpanded ? (
                          <ChevronDown className="w-5 h-5 text-purple-600 dark:text-purple-400" />
                        ) : (
                          <ChevronRight className="w-5 h-5 text-purple-600 dark:text-purple-400" />
                        )}
                      </button>
                      <div className="flex items-center gap-2">
                        <Users className="w-5 h-5 text-purple-600 dark:text-purple-400" />
                        <div>
                          <div className="font-semibold text-gray-900 dark:text-white">{groupName}</div>
                          <div className="text-xs text-gray-500 dark:text-gray-400">
                            {group.contact_name || '—'} · {groupMembers.length} room{groupMembers.length !== 1 ? 's' : ''} · Total balance: ${totalBalance.toFixed(2)}
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handlePrintGroupInvoice(group, groupMembers)}
                        disabled={groupActionLoading}
                        className="flex items-center gap-2 px-3 py-2 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-700 transition-colors text-sm disabled:opacity-50"
                        title="Print group invoice with primary contact and guest folio summary"
                      >
                        <Printer className="w-4 h-4" />
                        Print Group Invoice
                      </button>
                      <button
                        onClick={() => handleGroupCompleteCheckOutAll(group, groupMembers)}
                        disabled={groupActionLoading}
                        className="flex items-center gap-2 px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-colors text-sm disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <LogOut className="w-4 h-4" />
                        Check Out All
                      </button>
                    </div>
                  </div>

                  {/* Expanded: primary contact + group-level actions + per-member rows */}
                  {isExpanded && (
                    <div className="mt-4 ml-10 space-y-4">
                      {/* Primary Contact Info Card */}
                      <div className="bg-purple-50 dark:bg-purple-900/20 rounded-lg p-4 border border-purple-200 dark:border-purple-800">
                        <div className="flex items-center gap-2 mb-3">
                          <UserCircle className="w-5 h-5 text-purple-600 dark:text-purple-400" />
                          <h4 className="text-sm font-bold text-purple-900 dark:text-purple-300">Primary Contact Information</h4>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
                          <div>
                            <div className="text-xs text-gray-500 dark:text-gray-400">Contact Name</div>
                            <div className="font-medium text-gray-900 dark:text-white">{group.contact_name || groupMembers[0]?.guestName || 'N/A'}</div>
                          </div>
                          <div>
                            <div className="text-xs text-gray-500 dark:text-gray-400">Email</div>
                            <div className="font-medium text-gray-900 dark:text-white">{group.contact_email || 'N/A'}</div>
                          </div>
                          <div>
                            <div className="text-xs text-gray-500 dark:text-gray-400">Phone</div>
                            <div className="font-medium text-gray-900 dark:text-white">{group.contact_phone || 'N/A'}</div>
                          </div>
                          {group.contact_company && (
                            <div>
                              <div className="text-xs text-gray-500 dark:text-gray-400">Company</div>
                              <div className="font-medium text-gray-900 dark:text-white">{group.contact_company}</div>
                            </div>
                          )}
                          <div>
                            <div className="text-xs text-gray-500 dark:text-gray-400">Check-Out Date</div>
                            <div className="font-medium text-gray-900 dark:text-white">
                              {fmtDate(groupMembers[0]?.checkOutDate) || 'N/A'}
                            </div>
                          </div>
                          <div>
                            <div className="text-xs text-gray-500 dark:text-gray-400">Total Balance</div>
                            <div className="font-medium text-gray-900 dark:text-white">${totalBalance.toFixed(2)}</div>
                          </div>
                        </div>
                      </div>

                      {/* Group-Level Checklist Summary + Batch Actions */}
                      <div className="bg-white dark:bg-slate-800 rounded-lg p-4 border border-gray-200 dark:border-slate-700">
                        <div className="flex items-center justify-between mb-3">
                          <h4 className="text-sm font-bold text-gray-900 dark:text-white">Group Check-Out Process (applies to all {groupMembers.length} members)</h4>
                          <span className="text-xs text-gray-500 dark:text-gray-400">
                            {completedCount}/{groupMembers.length} checked out · {zeroBalanceCount} zero-balance
                          </span>
                        </div>
                        <div className="grid grid-cols-2 md:grid-cols-6 gap-2 mb-3">
                          <div className={`flex items-center gap-2 p-2 rounded-lg ${allInvoice ? 'bg-green-100 dark:bg-green-900/30' : 'bg-gray-50 dark:bg-slate-900/50'}`}>
                            <FileText className={`w-4 h-4 ${allInvoice ? 'text-green-600 dark:text-green-400' : 'text-gray-400'}`} />
                            <div className="text-xs">
                              <div className="font-medium text-gray-900 dark:text-white">Invoice</div>
                              <div className="text-gray-500 dark:text-gray-400">{allInvoice ? 'All reviewed' : 'Pending'}</div>
                            </div>
                            {allInvoice && <CheckCircle2 className="w-4 h-4 text-green-600 dark:text-green-400 ml-auto" />}
                          </div>
                          <div className={`flex items-center gap-2 p-2 rounded-lg ${allSettlement ? 'bg-green-100 dark:bg-green-900/30' : 'bg-gray-50 dark:bg-slate-900/50'}`}>
                            <CreditCard className={`w-4 h-4 ${allSettlement ? 'text-green-600 dark:text-green-400' : 'text-gray-400'}`} />
                            <div className="text-xs">
                              <div className="font-medium text-gray-900 dark:text-white">Settlement</div>
                              <div className="text-gray-500 dark:text-gray-400">{allSettlement ? 'All settled' : 'Pending'}</div>
                            </div>
                            {allSettlement && <CheckCircle2 className="w-4 h-4 text-green-600 dark:text-green-400 ml-auto" />}
                          </div>
                          <div className={`flex items-center gap-2 p-2 rounded-lg ${allRefund ? 'bg-green-100 dark:bg-green-900/30' : 'bg-gray-50 dark:bg-slate-900/50'}`}>
                            <DollarSign className={`w-4 h-4 ${allRefund ? 'text-green-600 dark:text-green-400' : 'text-gray-400'}`} />
                            <div className="text-xs">
                              <div className="font-medium text-gray-900 dark:text-white">Refund</div>
                              <div className="text-gray-500 dark:text-gray-400">{allRefund ? 'All processed' : 'Pending'}</div>
                            </div>
                            {allRefund && <CheckCircle2 className="w-4 h-4 text-green-600 dark:text-green-400 ml-auto" />}
                          </div>
                          <div className={`flex items-center gap-2 p-2 rounded-lg ${allFeedback ? 'bg-green-100 dark:bg-green-900/30' : 'bg-gray-50 dark:bg-slate-900/50'}`}>
                            <MessageSquare className={`w-4 h-4 ${allFeedback ? 'text-green-600 dark:text-green-400' : 'text-gray-400'}`} />
                            <div className="text-xs">
                              <div className="font-medium text-gray-900 dark:text-white">Feedback</div>
                              <div className="text-gray-500 dark:text-gray-400">{allFeedback ? 'All collected' : 'Pending'}</div>
                            </div>
                            {allFeedback && <CheckCircle2 className="w-4 h-4 text-green-600 dark:text-green-400 ml-auto" />}
                          </div>
                          <div className={`flex items-center gap-2 p-2 rounded-lg ${allFolio ? 'bg-green-100 dark:bg-green-900/30' : 'bg-gray-50 dark:bg-slate-900/50'}`}>
                            <Receipt className={`w-4 h-4 ${allFolio ? 'text-green-600 dark:text-green-400' : 'text-gray-400'}`} />
                            <div className="text-xs">
                              <div className="font-medium text-gray-900 dark:text-white">Folios</div>
                              <div className="text-gray-500 dark:text-gray-400">{allFolio ? 'All closed' : 'Pending'}</div>
                            </div>
                            {allFolio && <CheckCircle2 className="w-4 h-4 text-green-600 dark:text-green-400 ml-auto" />}
                          </div>
                          <div className={`flex items-center gap-2 p-2 rounded-lg ${allComplete ? 'bg-green-100 dark:bg-green-900/30' : 'bg-gray-50 dark:bg-slate-900/50'}`}>
                            <LogOut className={`w-4 h-4 ${allComplete ? 'text-green-600 dark:text-green-400' : 'text-gray-400'}`} />
                            <div className="text-xs">
                              <div className="font-medium text-gray-900 dark:text-white">Checked Out</div>
                              <div className="text-gray-500 dark:text-gray-400">{allComplete ? 'All done' : 'Pending'}</div>
                            </div>
                            {allComplete && <CheckCircle2 className="w-4 h-4 text-green-600 dark:text-green-400 ml-auto" />}
                          </div>
                        </div>
                        {/* Group-level batch action buttons */}
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            onClick={() => handleGroupMarkAllInvoicesReviewed(groupMembers)}
                            disabled={groupActionLoading || allInvoice}
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors text-xs disabled:opacity-50 disabled:cursor-not-allowed ${
                              allInvoice
                                ? 'bg-green-600 text-white'
                                : 'bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-700 text-gray-700 dark:text-gray-300'
                            }`}
                          >
                            <FileText className="w-3.5 h-3.5" />
                            {allInvoice ? 'All Invoices Reviewed' : 'Mark All Invoices Reviewed'}
                          </button>
                          <button
                            onClick={() => handleGroupSettlementOpen(group, groupMembers)}
                            disabled={groupActionLoading || totalBalance <= 0 || allSettlement}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors text-xs disabled:opacity-50 disabled:cursor-not-allowed"
                            title={totalBalance <= 0 ? 'No outstanding balance' : 'Settle the entire group balance in one payment'}
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            Group Settlement
                          </button>
                          <button
                            onClick={() => handleGroupMarkAllRefundsProcessed(groupMembers)}
                            disabled={groupActionLoading || allRefund}
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors text-xs disabled:opacity-50 disabled:cursor-not-allowed ${
                              allRefund
                                ? 'bg-green-600 text-white'
                                : 'bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-700 text-gray-700 dark:text-gray-300'
                            }`}
                          >
                            <DollarSign className="w-3.5 h-3.5" />
                            {allRefund ? 'All Refunds Processed' : 'Mark All Refunds Processed'}
                          </button>
                          <button
                            onClick={() => handleGroupMarkAllFeedbackCollected(groupMembers)}
                            disabled={groupActionLoading || allFeedback}
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors text-xs disabled:opacity-50 disabled:cursor-not-allowed ${
                              allFeedback
                                ? 'bg-green-600 text-white'
                                : 'bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-700 text-gray-700 dark:text-gray-300'
                            }`}
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            {allFeedback ? 'All Feedback Collected' : 'Mark All Feedback Collected'}
                          </button>
                          <button
                            onClick={() => handleGroupCloseFoliosAll(groupMembers)}
                            disabled={groupActionLoading || allFolio}
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors text-xs disabled:opacity-50 disabled:cursor-not-allowed ${
                              allFolio
                                ? 'bg-green-600 text-white'
                                : 'bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-700 text-gray-700 dark:text-gray-300'
                            }`}
                          >
                            <Receipt className="w-3.5 h-3.5" />
                            {allFolio ? 'All Folios Closed' : 'Close All Folios'}
                          </button>
                          <button
                            onClick={() => handlePrintGroupInvoice(group, groupMembers)}
                            disabled={groupActionLoading}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-700 transition-colors text-xs"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            Print Group Invoice
                          </button>
                          <button
                            onClick={() => handleGroupExpressCheckOutAll(group, groupMembers)}
                            disabled={groupActionLoading || zeroBalanceCount === 0}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition-colors text-xs font-medium disabled:opacity-50 disabled:cursor-not-allowed"
                            title={zeroBalanceCount === 0 ? 'No zero-balance members' : `Express check-out for ${zeroBalanceCount} zero-balance member(s)`}
                          >
                            <LogOut className="w-3.5 h-3.5" />
                            Express Check-Out All ({zeroBalanceCount})
                          </button>
                          <button
                            onClick={() => handleGroupCompleteCheckOutAll(group, groupMembers)}
                            disabled={groupActionLoading}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-colors text-xs font-medium disabled:opacity-50"
                          >
                            <LogOut className="w-3.5 h-3.5" />
                            Complete Group Check-Out
                          </button>
                        </div>
                      </div>

                      {/* Per-member check-out rows */}
                      <div className="space-y-3">
                        {groupMembers.map((memberCO) => {
                          const isBusy = busyId === memberCO.reservationId;
                          const memberAllDone =
                            memberCO.invoiceReviewed &&
                            memberCO.settlementProcessed &&
                            memberCO.refundProcessed &&
                            memberCO.feedbackCollected &&
                            memberCO.folioClosed;
                          return (
                            <div key={memberCO.id} className="bg-gray-50 dark:bg-slate-900/50 rounded-lg p-4 border border-gray-200 dark:border-slate-700">
                              {/* Member info header */}
                              <div className="flex items-start justify-between mb-3">
                                <div className="flex-1">
                                  <div className="flex items-center gap-2 mb-1">
                                    <h4 className="text-base font-bold text-gray-900 dark:text-white">{memberCO.guestName}</h4>
                                    <span className={`px-2 py-0.5 text-xs font-medium rounded-full ${statusColors[memberCO.status]}`}>
                                      {memberCO.status.replace('-', ' ')}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-4 text-xs text-gray-600 dark:text-gray-400">
                                    <span className="flex items-center gap-1"><BedDouble className="w-3.5 h-3.5" /> {memberCO.roomType}</span>
                                    <span className="flex items-center gap-1"><Calendar className="w-3.5 h-3.5" /> Room: {memberCO.roomNumber}</span>
                                    <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> {memberCO.nights} nights</span>
                                  </div>
                                </div>
                                <div className="text-right">
                                  <div className={`text-sm font-bold ${memberCO.balance > 0 ? 'text-red-600' : 'text-green-600'}`}>
                                    ${memberCO.balance.toFixed(2)}
                                  </div>
                                  <div className="text-xs text-gray-500 dark:text-gray-400">Balance</div>
                                </div>
                              </div>

                              {/* Check-Out Checklist (clickable, same 5 steps) */}
                              <div className="grid grid-cols-1 md:grid-cols-5 gap-2 mb-3">
                                {checklistItems.map((item) => {
                                  const Icon = item.icon;
                                  const done = Boolean((memberCO as any)[item.key]);
                                  return (
                                    <button
                                      key={item.key}
                                      onClick={() => handleGroupMemberStepToggle(memberCO, item.key)}
                                      disabled={isBusy}
                                      className={`flex items-center gap-2 p-2 rounded-lg text-left transition-colors disabled:opacity-50 ${
                                        done ? 'bg-green-100 dark:bg-green-900/30' : 'bg-white dark:bg-slate-800 hover:bg-gray-100 dark:hover:bg-slate-700'
                                      }`}
                                    >
                                      <Icon className={`w-4 h-4 ${done ? 'text-green-600 dark:text-green-400' : 'text-gray-400'}`} />
                                      <div className="flex-1 min-w-0">
                                        <div className="text-xs font-medium text-gray-900 dark:text-white">{item.label}</div>
                                        <div className="text-[10px] text-gray-500 dark:text-gray-400">{item.description}</div>
                                      </div>
                                      {done && <CheckCircle2 className="w-4 h-4 text-green-600 dark:text-green-400 shrink-0" />}
                                    </button>
                                  );
                                })}
                              </div>

                              {/* Action Buttons (same as individual check-out) */}
                              <div className="flex items-center justify-between flex-wrap gap-2">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <button
                                    onClick={() => handleGroupMemberReviewInvoice(memberCO)}
                                    disabled={isBusy}
                                    className="flex items-center gap-1.5 px-2.5 py-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors text-xs disabled:opacity-50"
                                  >
                                    <FileText className="w-3.5 h-3.5" />
                                    Review Invoice
                                  </button>
                                  <button
                                    onClick={() => handleGroupMemberSettlement(memberCO)}
                                    disabled={isBusy}
                                    className="flex items-center gap-1.5 px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-700 transition-colors text-xs disabled:opacity-50"
                                  >
                                    <CreditCard className="w-3.5 h-3.5" />
                                    Settlement
                                  </button>
                                  <button
                                    onClick={() => openRefundModal(memberCO)}
                                    disabled={isBusy}
                                    className="flex items-center gap-1.5 px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-700 transition-colors text-xs disabled:opacity-50"
                                  >
                                    <DollarSign className="w-3.5 h-3.5" />
                                    Refund
                                  </button>
                                  <button
                                    onClick={() => openFeedbackModal(memberCO)}
                                    disabled={isBusy}
                                    className="flex items-center gap-1.5 px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-700 transition-colors text-xs disabled:opacity-50"
                                  >
                                    <MessageSquare className="w-3.5 h-3.5" />
                                    Feedback
                                  </button>
                                  <button
                                    onClick={() => handleCloseFolio(memberCO)}
                                    disabled={isBusy}
                                    className="flex items-center gap-1.5 px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-700 transition-colors text-xs disabled:opacity-50"
                                  >
                                    <Receipt className="w-3.5 h-3.5" />
                                    Close Folio
                                  </button>
                                </div>
                                <div className="flex items-center gap-2">
                                  <button
                                    onClick={() => handleGroupMemberPrintInvoice(memberCO)}
                                    disabled={isBusy}
                                    className="flex items-center gap-1.5 px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-700 transition-colors text-xs disabled:opacity-50"
                                  >
                                    <Printer className="w-3.5 h-3.5" />
                                    Print
                                  </button>
                                  <button
                                    onClick={() => handleGroupMemberExpressCheckOut(memberCO)}
                                    disabled={isBusy || memberCO.balance > 0}
                                    title={memberCO.balance > 0 ? 'Only available for zero-balance guests' : 'Express check-out'}
                                    className="flex items-center gap-1.5 px-2.5 py-1.5 bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition-colors text-xs disabled:opacity-50"
                                  >
                                    <LogOut className="w-3.5 h-3.5" />
                                    Express
                                  </button>
                                  {memberAllDone && (
                                    <button
                                      onClick={() => handleGroupMemberCompleteCheckOut(memberCO)}
                                      disabled={isBusy}
                                      className="flex items-center gap-1.5 px-3 py-1.5 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors text-xs font-medium disabled:opacity-50"
                                    >
                                      <LogOut className="w-3.5 h-3.5" />
                                      Complete Check-Out
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {/* ── Individual pending check-outs (excluding group members) ── */}
            {checkOuts
              .filter((co) => !co.groupBookingId && !co.bookingGroupId)
              .map((checkOut) => {
              const isBusy = busyId === checkOut.reservationId;
              const allDone =
                checkOut.invoiceReviewed &&
                checkOut.settlementProcessed &&
                checkOut.refundProcessed &&
                checkOut.feedbackCollected &&
                checkOut.folioClosed;
              return (
                <div key={checkOut.id} className="p-6 hover:bg-gray-50 dark:hover:bg-slate-700/50 transition-colors">
                  <div className="flex items-start justify-between mb-4">
                    <div className="flex-1">
                      <div className="flex items-center gap-3 mb-2">
                        <h3 className="text-xl font-bold text-gray-900 dark:text-white">{checkOut.guestName}</h3>
                        <span className={`px-3 py-1 text-sm font-medium rounded-full ${statusColors[checkOut.status]}`}>
                          {checkOut.status.replace('-', ' ')}
                        </span>
                        {checkOut.lateCheckoutRequested && (
                          <button
                            onClick={() => handleToggleLateCheckOut(checkOut)}
                            disabled={isBusy}
                            title="Click to cancel late check-out request"
                            className="px-3 py-1 bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400 text-sm font-medium rounded-full flex items-center gap-1 hover:bg-orange-200 dark:hover:bg-orange-900/50 disabled:opacity-50"
                          >
                            <Clock className="w-3 h-3" />
                            Late Check-Out
                          </button>
                        )}
                        {!checkOut.lateCheckoutRequested && (
                          <button
                            onClick={() => handleToggleLateCheckOut(checkOut)}
                            disabled={isBusy}
                            title="Request late check-out"
                            className="px-3 py-1 bg-gray-100 text-gray-600 dark:bg-slate-700 dark:text-gray-300 text-sm font-medium rounded-full flex items-center gap-1 hover:bg-gray-200 dark:hover:bg-slate-600 disabled:opacity-50"
                          >
                            <Clock className="w-3 h-3" />
                            Request Late
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                        <div className="flex items-center gap-2">
                          <FileText className="w-4 h-4 text-gray-400" />
                          <span className="text-gray-600 dark:text-gray-400">Reservation:</span>
                          <span className="text-gray-900 dark:text-white">{checkOut.reservationId}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <BedDouble className="w-4 h-4 text-gray-400" />
                          <span className="text-gray-600 dark:text-gray-400">Room:</span>
                          <span className="text-gray-900 dark:text-white">{checkOut.roomNumber} ({checkOut.roomType})</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Calendar className="w-4 h-4 text-gray-400" />
                          <span className="text-gray-600 dark:text-gray-400">Stay:</span>
                          <span className="text-gray-900 dark:text-white">{checkOut.nights} nights</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Clock className="w-4 h-4 text-gray-400" />
                          <span className="text-gray-600 dark:text-gray-400">Check-Out:</span>
                          <span className="text-gray-900 dark:text-white">{checkOut.checkOutTime}</span>
                        </div>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-lg font-bold text-gray-900 dark:text-white">${checkOut.folioBalance.toFixed(2)}</div>
                      <div className="text-xs text-gray-500 dark:text-gray-400">
                        {checkOut.folioId ? 'Folio Balance' : 'Estimated Balance'}
                      </div>
                      {checkOut.lateCheckoutFee ? (
                        <div className="text-sm text-orange-600 dark:text-orange-400">+${checkOut.lateCheckoutFee} late fee</div>
                      ) : null}
                    </div>
                  </div>

                  {/* Check-Out Checklist (clickable) */}
                  <div className="bg-gray-50 dark:bg-slate-900/50 rounded-lg p-4">
                    <h4 className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">Check-Out Checklist</h4>
                    <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
                      {checklistItems.map((item) => {
                        const Icon = item.icon;
                        const done = Boolean((checkOut as any)[item.key]);
                        return (
                          <button
                            key={item.key}
                            onClick={() => handleStepToggle(checkOut, item.key)}
                            disabled={isBusy}
                            className={`flex items-center gap-2 p-3 rounded-lg text-left transition-colors disabled:opacity-50 ${
                              done ? 'bg-green-100 dark:bg-green-900/30' : 'bg-white dark:bg-slate-800 hover:bg-gray-100 dark:hover:bg-slate-700'
                            }`}
                          >
                            <Icon className={`w-5 h-5 ${done ? 'text-green-600 dark:text-green-400' : 'text-gray-400'}`} />
                            <div className="flex-1">
                              <div className="text-sm font-medium text-gray-900 dark:text-white">{item.label}</div>
                              <div className="text-xs text-gray-500 dark:text-gray-400">{item.description}</div>
                            </div>
                            {done && <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400 ml-auto" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex items-center justify-between mt-4 flex-wrap gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        onClick={() => handleReviewInvoice(checkOut)}
                        disabled={isBusy}
                        className="flex items-center gap-2 px-3 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors text-sm disabled:opacity-50"
                      >
                        <FileText className="w-4 h-4" />
                        Review Invoice
                      </button>
                      <button
                        onClick={() => openSettlementModal(checkOut)}
                        disabled={isBusy}
                        className="flex items-center gap-2 px-3 py-2 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-700 transition-colors text-sm disabled:opacity-50"
                      >
                        <CreditCard className="w-4 h-4" />
                        Process Settlement
                      </button>
                      <button
                        onClick={() => openRefundModal(checkOut)}
                        disabled={isBusy}
                        className="flex items-center gap-2 px-3 py-2 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-700 transition-colors text-sm disabled:opacity-50"
                      >
                        <DollarSign className="w-4 h-4" />
                        Process Refund
                      </button>
                      <button
                        onClick={() => openFeedbackModal(checkOut)}
                        disabled={isBusy}
                        className="flex items-center gap-2 px-3 py-2 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-700 transition-colors text-sm disabled:opacity-50"
                      >
                        <MessageSquare className="w-4 h-4" />
                        Collect Feedback
                      </button>
                      <button
                        onClick={() => handleCloseFolio(checkOut)}
                        disabled={isBusy}
                        className="flex items-center gap-2 px-3 py-2 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-700 transition-colors text-sm disabled:opacity-50"
                      >
                        <Receipt className="w-4 h-4" />
                        Close Folio
                      </button>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        onClick={() => handlePrintInvoice(checkOut)}
                        disabled={isBusy}
                        className="flex items-center gap-2 px-3 py-2 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-700 transition-colors text-sm disabled:opacity-50"
                      >
                        <Printer className="w-4 h-4" />
                        Print
                      </button>
                      <button
                        onClick={() => handlePrintClearance(checkOut)}
                        disabled={isBusy}
                        className="flex items-center gap-2 px-3 py-2 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-700 transition-colors text-sm disabled:opacity-50"
                        title="Print Check-Out & Key Return Clearance"
                      >
                        <FileText className="w-4 h-4" />
                        Clearance
                      </button>
                      <button
                        onClick={() => handleDownloadInvoice(checkOut)}
                        disabled={isBusy}
                        className="flex items-center gap-2 px-3 py-2 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-700 transition-colors text-sm disabled:opacity-50"
                      >
                        <Download className="w-4 h-4" />
                        Download
                      </button>
                      <button
                        onClick={() => handleExpressCheckOut(checkOut)}
                        disabled={isBusy || checkOut.balance > 0}
                        title={checkOut.balance > 0 ? 'Only available for zero-balance guests' : 'Express check-out'}
                        className="flex items-center gap-2 px-3 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition-colors text-sm disabled:opacity-50"
                      >
                        <LogOut className="w-4 h-4" />
                        Express
                      </button>
                      {allDone && (
                        <button
                          onClick={() => handleCompleteCheckOut(checkOut)}
                          disabled={isBusy}
                          className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors text-sm disabled:opacity-50"
                        >
                          <LogOut className="w-4 h-4" />
                          Complete Check-Out
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
            </>
          )}
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 shadow-sm p-6">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 bg-blue-100 dark:bg-blue-900/30 rounded-lg flex items-center justify-center">
              <FileText className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            </div>
            <h3 className="font-bold text-gray-900 dark:text-white">Express Check-Out</h3>
          </div>
          <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
            Quick check-out for guests with zero balance. Use the "Express" button on any zero-balance guest.
          </p>
          <div className="text-xs text-gray-500 dark:text-gray-400">
            {checkOuts.filter((c) => c.balance <= 0).length} eligible guest(s)
          </div>
        </div>

        <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 shadow-sm p-6">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 bg-orange-100 dark:bg-orange-900/30 rounded-lg flex items-center justify-center">
              <Clock className="w-5 h-5 text-orange-600 dark:text-orange-400" />
            </div>
            <h3 className="font-bold text-gray-900 dark:text-white">Late Check-Out</h3>
          </div>
          <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
            Toggle late check-out requests per guest using the badge on each card.
          </p>
          <div className="text-xs text-gray-500 dark:text-gray-400">
            {checkOuts.filter((c) => c.lateCheckoutRequested).length} request(s) active
          </div>
        </div>

        <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 shadow-sm p-6">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 bg-purple-100 dark:bg-purple-900/30 rounded-lg flex items-center justify-center">
              <Star className="w-5 h-5 text-purple-600 dark:text-purple-400" />
            </div>
            <h3 className="font-bold text-gray-900 dark:text-white">Guest Feedback</h3>
          </div>
          <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">Collect and review guest feedback</p>
          <button
            onClick={handleViewFeedback}
            className="w-full px-4 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition-colors text-sm"
          >
            View Feedback
          </button>
        </div>
      </div>

      {/* ── Invoice Review Modal ─────────────────────────────────────────── */}
      {invoiceModalCheckOut && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-slate-800 rounded-xl shadow-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <div className="p-4 border-b border-gray-200 dark:border-slate-700 flex items-center justify-between">
              <h3 className="text-lg font-bold text-gray-900 dark:text-white">
                Invoice Review — {invoiceModalCheckOut.guestName}
              </h3>
              <button onClick={() => setInvoiceModalCheckOut(null)} className="text-gray-500 hover:text-gray-700 dark:hover:text-gray-300">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6">
              {folioLoading ? (
                <div className="flex items-center justify-center py-12 text-gray-500">
                  <Loader2 className="w-6 h-6 animate-spin mr-2" /> Loading folio...
                </div>
              ) : folioDetails ? (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 gap-4 text-sm">
                    <div><span className="text-gray-500">Reservation:</span> <span className="font-medium text-gray-900 dark:text-white">{invoiceModalCheckOut.reservationId}</span></div>
                    <div><span className="text-gray-500">Room:</span> <span className="font-medium text-gray-900 dark:text-white">{invoiceModalCheckOut.roomNumber} ({invoiceModalCheckOut.roomType})</span></div>
                    <div><span className="text-gray-500">Folio ID:</span> <span className="font-medium text-gray-900 dark:text-white">{folioDetails.folio?.id || 'No folio'}</span></div>
                    <div><span className="text-gray-500">Folio Status:</span> <span className="font-medium text-gray-900 dark:text-white">{folioDetails.folio?.status || 'N/A'}</span></div>
                  </div>

                  <div>
                    <h4 className="text-sm font-bold text-gray-900 dark:text-white mb-2">Charges</h4>
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-gray-200 dark:border-slate-700">
                          <th className="text-left py-2">Date</th>
                          <th className="text-left py-2">Description</th>
                          <th className="text-right py-2">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {folioDetails.charges.length === 0 ? (
                          <tr><td colSpan={3} className="py-4 text-center text-gray-500">No charges</td></tr>
                        ) : (
                          folioDetails.charges.map((c: any) => (
                            <tr key={c.id} className="border-b border-gray-100 dark:border-slate-700">
                              <td className="py-2">{fmtDate(c.transaction_date)}</td>
                              <td className="py-2">{toText(c.description)}</td>
                              <td className="py-2 text-right">${num(c.amount).toFixed(2)}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  <div>
                    <h4 className="text-sm font-bold text-gray-900 dark:text-white mb-2">Payments</h4>
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-gray-200 dark:border-slate-700">
                          <th className="text-left py-2">Date</th>
                          <th className="text-left py-2">Method</th>
                          <th className="text-right py-2">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {folioDetails.payments.length === 0 ? (
                          <tr><td colSpan={3} className="py-4 text-center text-gray-500">No payments</td></tr>
                        ) : (
                          folioDetails.payments.map((p: any) => (
                            <tr key={p.id} className="border-b border-gray-100 dark:border-slate-700">
                              <td className="py-2">{fmtDate(p.payment_date)}</td>
                              <td className="py-2">{toText(p.payment_method)}{p.is_refund ? ' (Refund)' : ''}</td>
                              <td className="py-2 text-right">${num(p.amount).toFixed(2)}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex justify-between items-center pt-4 border-t border-gray-200 dark:border-slate-700">
                    <span className="text-lg font-bold text-gray-900 dark:text-white">Balance Due</span>
                    <span className="text-2xl font-bold text-gray-900 dark:text-white">${num(folioDetails.balance).toFixed(2)}</span>
                  </div>

                  <div className="flex justify-end gap-2">
                    <button onClick={() => setInvoiceModalCheckOut(null)} className="px-4 py-2 bg-gray-200 dark:bg-slate-700 text-gray-800 dark:text-white rounded-lg hover:bg-gray-300 dark:hover:bg-slate-600">
                      Close
                    </button>
                    <button
                      onClick={() => {
                        if (invoiceModalCheckOut) handlePrintInvoice(invoiceModalCheckOut);
                      }}
                      className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
                    >
                      <Printer className="w-4 h-4" /> Print
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-center text-gray-500 py-8">No folio details available.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Settlement Modal ─────────────────────────────────────────────── */}
      {settlementCheckOut && (
        <Modal title="Process Settlement" onClose={() => setSettlementCheckOut(null)}>
          <div className="space-y-4">
            <div className="text-sm text-gray-600 dark:text-gray-400">
              Guest: <span className="font-medium text-gray-900 dark:text-white">{settlementCheckOut.guestName}</span>
              <br />Current Balance: <span className="font-medium text-gray-900 dark:text-white">${settlementCheckOut.balance.toFixed(2)}</span>
            </div>
            <Field label="Amount">
              <input type="number" min={0} step="0.01" value={settlementAmount} onChange={(e) => setSettlementAmount(Number(e.target.value))} className={inputCls} />
            </Field>
            <Field label="Payment Method">
              <select value={settlementMethod} onChange={(e) => setSettlementMethod(e.target.value as PaymentMethod)} className={inputCls}>
                {PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </Field>
            <Field label="Reference (optional)">
              <input type="text" value={settlementReference} onChange={(e) => setSettlementReference(e.target.value)} className={inputCls} />
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setSettlementCheckOut(null)} className="px-4 py-2 bg-gray-200 dark:bg-slate-700 text-gray-800 dark:text-white rounded-lg hover:bg-gray-300 dark:hover:bg-slate-600">Cancel</button>
              <button onClick={handleProcessSettlement} disabled={busyId === settlementCheckOut.reservationId} className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50">
                {busyId === settlementCheckOut.reservationId ? 'Processing...' : 'Process Payment'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* ── Refund Modal ─────────────────────────────────────────────────── */}
      {refundCheckOut && (
        <Modal title="Process Refund" onClose={() => setRefundCheckOut(null)}>
          <div className="space-y-4">
            <div className="text-sm text-gray-600 dark:text-gray-400">
              Guest: <span className="font-medium text-gray-900 dark:text-white">{refundCheckOut.guestName}</span>
            </div>
            <Field label="Refund Amount">
              <input type="number" min={0} step="0.01" value={refundAmount} onChange={(e) => setRefundAmount(Number(e.target.value))} className={inputCls} />
            </Field>
            <Field label="Refund Method">
              <select value={refundMethod} onChange={(e) => setRefundMethod(e.target.value as PaymentMethod)} className={inputCls}>
                {PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </Field>
            <Field label="Reference (optional)">
              <input type="text" value={refundReference} onChange={(e) => setRefundReference(e.target.value)} className={inputCls} />
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setRefundCheckOut(null)} className="px-4 py-2 bg-gray-200 dark:bg-slate-700 text-gray-800 dark:text-white rounded-lg hover:bg-gray-300 dark:hover:bg-slate-600">Cancel</button>
              <button onClick={handleProcessRefund} disabled={busyId === refundCheckOut.reservationId} className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50">
                {busyId === refundCheckOut.reservationId ? 'Processing...' : 'Process Refund'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* ── Feedback Modal ───────────────────────────────────────────────── */}
      {feedbackCheckOut && (
        <Modal title="Collect Guest Feedback" onClose={() => setFeedbackCheckOut(null)}>
          <div className="space-y-4">
            <div className="text-sm text-gray-600 dark:text-gray-400">
              Guest: <span className="font-medium text-gray-900 dark:text-white">{feedbackCheckOut.guestName}</span>
            </div>
            <Field label="Rating">
              <div className="flex items-center gap-1">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} onClick={() => setFeedbackRating(n)} type="button">
                    <Star className={`w-7 h-7 ${n <= feedbackRating ? 'text-yellow-400 fill-yellow-400' : 'text-gray-300 dark:text-slate-600'}`} />
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Comment">
              <textarea rows={4} value={feedbackComment} onChange={(e) => setFeedbackComment(e.target.value)} className={inputCls} placeholder="Guest comments..." />
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setFeedbackCheckOut(null)} className="px-4 py-2 bg-gray-200 dark:bg-slate-700 text-gray-800 dark:text-white rounded-lg hover:bg-gray-300 dark:hover:bg-slate-600">Cancel</button>
              <button onClick={handleSubmitFeedback} disabled={busyId === feedbackCheckOut.reservationId} className="px-4 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 disabled:opacity-50">
                {busyId === feedbackCheckOut.reservationId ? 'Submitting...' : 'Submit Feedback'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* ── Feedback List Modal ──────────────────────────────────────────── */}
      {showFeedbackList && (
        <Modal title="Recent Guest Feedback" onClose={() => setShowFeedbackList(false)}>
          {feedbackListLoading ? (
            <div className="flex items-center justify-center py-12 text-gray-500">
              <Loader2 className="w-6 h-6 animate-spin mr-2" /> Loading...
            </div>
          ) : feedbackList.length === 0 ? (
            <p className="text-center text-gray-500 py-8">No feedback collected yet.</p>
          ) : (
            <div className="space-y-3 max-h-[60vh] overflow-y-auto">
              {feedbackList.map((fb) => (
                <div key={fb.id} className="p-4 bg-gray-50 dark:bg-slate-900/50 rounded-lg">
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-medium text-gray-900 dark:text-white">{fb.guest_name}</span>
                    <span className="text-xs text-gray-500">{fb.feedback_date}</span>
                  </div>
                  <div className="flex items-center gap-1 mb-2">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star key={n} className={`w-4 h-4 ${n <= fb.rating ? 'text-yellow-400 fill-yellow-400' : 'text-gray-300 dark:text-slate-600'}`} />
                    ))}
                  </div>
                  {fb.comment && <p className="text-sm text-gray-600 dark:text-gray-400">{fb.comment}</p>}
                </div>
              ))}
            </div>
          )}
        </Modal>
      )}

      {/* ── Group Settlement Modal ───────────────────────────────────────── */}
      {groupSettlement && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-slate-800 rounded-xl shadow-xl max-w-lg w-full max-h-[90vh] overflow-y-auto">
            <div className="p-4 border-b border-gray-200 dark:border-slate-700 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-gray-900 dark:text-white">Group Settlement</h3>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {groupSettlement.group.group_name || groupSettlement.group.name || groupSettlement.group.id} · {groupSettlement.members.filter((m) => m.balance > 0).length} member(s) with balance
                </p>
              </div>
              <button onClick={() => setGroupSettlement(null)} className="text-gray-500 hover:text-gray-700 dark:hover:text-gray-300">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              {/* Member balance breakdown */}
              <div className="bg-gray-50 dark:bg-slate-900/50 rounded-lg p-3 max-h-48 overflow-y-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-200 dark:border-slate-700">
                      <th className="text-left py-1.5">Guest</th>
                      <th className="text-right py-1.5">Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {groupSettlement.members.filter((m) => m.balance > 0).map((m) => (
                      <tr key={m.reservationId} className="border-b border-gray-100 dark:border-slate-700">
                        <td className="py-1.5 text-gray-900 dark:text-white">{m.guestName}</td>
                        <td className="py-1.5 text-right text-gray-900 dark:text-white">${m.balance.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between text-sm">
                <span className="text-gray-600 dark:text-gray-400">Total Group Balance:</span>
                <span className="text-lg font-bold text-gray-900 dark:text-white">
                  ${groupSettlement.members.reduce((s, m) => s + Math.max(0, m.balance), 0).toFixed(2)}
                </span>
              </div>

              <Field label="Settlement Amount">
                <input
                  type="number"
                  min={0}
                  step={0.01}
                  value={groupSettlementAmount}
                  onChange={(e) => setGroupSettlementAmount(Number(e.target.value))}
                  className={inputCls}
                />
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  If less than the total, the amount is distributed proportionally across member folios.
                </p>
              </Field>
              <Field label="Payment Method">
                <select value={groupSettlementMethod} onChange={(e) => setGroupSettlementMethod(e.target.value as PaymentMethod)} className={inputCls}>
                  {PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
              </Field>
              <Field label="Reference (optional)">
                <input type="text" value={groupSettlementReference} onChange={(e) => setGroupSettlementReference(e.target.value)} className={inputCls} />
              </Field>
              <div className="flex justify-end gap-2 pt-2">
                <button onClick={() => setGroupSettlement(null)} className="px-4 py-2 bg-gray-200 dark:bg-slate-700 text-gray-800 dark:text-white rounded-lg hover:bg-gray-300 dark:hover:bg-slate-600">Cancel</button>
                <button
                  onClick={handleGroupSettlementProcess}
                  disabled={groupActionLoading || groupSettlementAmount <= 0}
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
                >
                  {groupActionLoading ? 'Processing...' : 'Process Group Settlement'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Branded Guest Invoice Modal */}
      {invoicePrintProps && (
        <UnifiedInvoiceTemplate
          {...invoicePrintProps}
          onClose={() => setInvoicePrintProps(null)}
        />
      )}

      {/* Branded Check-Out Clearance Modal */}
      {clearanceModal && (
        <UnifiedDocumentTemplate
          title={clearanceModal.title}
          docType="check_out"
          department="Front Office"
          referenceNumber={clearanceModal.referenceNumber}
          recipientName={clearanceModal.recipientName}
          body={clearanceModal.body}
          variables={clearanceModal.variables}
          signatoryName="Front Desk Officer"
          signatoryTitle="Front Office"
          counterSignatoryLabel="Guest Signature"
          onClose={() => setClearanceModal(null)}
        />
      )}
    </div>
  );
};

// ── Small reusable UI helpers ──────────────────────────────────────────────
const inputCls =
  'w-full px-3 py-2 border border-gray-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">{label}</label>
      {children}
    </div>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-xl max-w-md w-full max-h-[90vh] overflow-y-auto">
        <div className="p-4 border-b border-gray-200 dark:border-slate-700 flex items-center justify-between">
          <h3 className="text-lg font-bold text-gray-900 dark:text-white">{title}</h3>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-700 dark:hover:text-gray-300">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </div>
  );
}

export default CheckOut;
