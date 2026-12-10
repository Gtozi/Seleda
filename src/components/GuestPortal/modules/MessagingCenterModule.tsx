/**
 * Messaging Center Module
 * Guest ↔ hotel messaging thread backed by `guest_communications` —
 * the same rows concierge staff reply to from the Concierge portal.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  MessageSquare,
  Send,
  Clock,
  CheckCircle2,
  AlertCircle,
  Loader2,
  RefreshCw
} from 'lucide-react';

interface MessagingCenterModuleProps {
  reservationId?: string;
  guestId?: string;
}

interface CommRow {
  id: string;
  message: string;
  message_type: string;
  status: string;
  reply: string | null;
  replied_by: string | null;
  replied_at: string | null;
  created_at: string;
}

interface ThreadItem {
  id: string;
  sender: 'Guest' | 'Hotel';
  content: string;
  timestamp: string;
  senderName?: string | null;
}

// ── Response-safety helpers ──
const asArray = (v: any): any[] => {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') {
    for (const k of ['data', 'items', 'records', 'rows', 'results', 'reservations', 'messages', 'communications']) {
      if (Array.isArray(v[k])) return v[k];
    }
  }
  return [];
};
const asObject = (v: any): Record<string, any> =>
  v && typeof v === 'object' && !Array.isArray(v) ? v : {};
const toText = (v: any): string => (v == null ? '' : typeof v === 'object' ? '' : String(v));
const fmtDateTime = (v: any): string => {
  const t = toText(v);
  const d = new Date(t);
  return isNaN(d.getTime()) || !t ? '—' : d.toLocaleString();
};
const ts = (v: any): number => {
  const t = +new Date(toText(v));
  return isNaN(t) ? 0 : t;
};

const normalizeCommRow = (r: any, i: number): CommRow => {
  const o = asObject(r);
  return {
    ...o,
    id: toText(o.id) || `msg-${i}`,
    message: toText(o.message ?? o.content ?? o.body ?? o.text),
    message_type: toText(o.message_type ?? o.messageType ?? o.type) || 'general',
    status: toText(o.status) || 'sent',
    reply: o.reply == null ? null : toText(o.reply),
    replied_by: o.replied_by == null && o.repliedBy == null ? null : toText(o.replied_by ?? o.repliedBy),
    replied_at: o.replied_at == null && o.repliedAt == null ? null : toText(o.replied_at ?? o.repliedAt),
    created_at: toText(o.created_at ?? o.createdAt ?? o.timestamp),
  } as CommRow;
};

function authHeaders(json = false): Record<string, string> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('auth_token') : null;
  const headers: Record<string, string> = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (json) headers['Content-Type'] = 'application/json';
  return headers;
}

const MessagingCenterModule: React.FC<MessagingCenterModuleProps> = ({
  reservationId,
  guestId
}) => {
  const [rows, setRows] = useState<CommRow[]>([]);
  const [resolvedReservationId, setResolvedReservationId] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [newMessage, setNewMessage] = useState('');
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const fetchThread = useCallback(async () => {
    if (!reservationId && !guestId) {
      setRows([]);
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      setError(null);

      let resvId = reservationId;
      if (!resvId && guestId) {
        // Pick the in-house stay first, else the soonest upcoming reservation.
        const res = await fetch(`/api/guest-portal/reservations/${encodeURIComponent(guestId)}`, {
          headers: authHeaders(), credentials: 'include',
        });
        const payload = asObject(await res.json().catch(() => ({})));
        if (!res.ok) throw new Error(toText(payload.error) || `Failed to resolve stay (${res.status})`);
        const list = asArray(payload.reservations ?? payload.data).map(asObject);
        const today = new Date().toISOString().slice(0, 10);
        resvId = toText(list.find(r => r.status === 'CheckedIn')?.id)
          || toText(list.filter(r => ['Reserved', 'Pending', 'Confirmed'].includes(toText(r.status))
              && toText(r.checkInDate ?? r.check_in_date) <= today && toText(r.checkOutDate ?? r.check_out_date) >= today)[0]?.id)
          || toText(list.filter(r => ['Reserved', 'Pending', 'Confirmed'].includes(toText(r.status)))
              .sort((a, b) => toText(a.checkInDate ?? a.check_in_date).localeCompare(toText(b.checkInDate ?? b.check_in_date)))[0]?.id);
        resvId = resvId || undefined;
      }

      if (!resvId) {
        setResolvedReservationId(undefined);
        setRows([]);
        return;
      }
      setResolvedReservationId(resvId);

      const res = await fetch(`/api/guest-portal/communications/${encodeURIComponent(resvId)}`, {
        headers: authHeaders(),
        credentials: 'include',
      });
      const payload = asObject(await res.json().catch(() => ({})));
      if (!res.ok) throw new Error(toText(payload.error) || `Failed to load messages (${res.status})`);
      setRows(asArray(payload.messages ?? payload.data ?? payload.items ?? payload.communications).map(normalizeCommRow));
    } catch (e: any) {
      setError(e?.message || 'Failed to load messages');
    } finally {
      setLoading(false);
    }
  }, [reservationId, guestId]);

  useEffect(() => { fetchThread(); }, [fetchThread]);

  // Flatten each communication row into guest message + optional hotel reply.
  const thread: ThreadItem[] = rows.flatMap((r) => {
    const items: ThreadItem[] = [{
      id: `${r.id}-msg`,
      sender: 'Guest',
      content: r.message,
      timestamp: r.created_at,
    }];
    if (r.reply) {
      items.push({
        id: `${r.id}-reply`,
        sender: 'Hotel',
        content: r.reply,
        timestamp: r.replied_at || r.created_at,
        senderName: r.replied_by,
      });
    }
    return items;
  }).sort((a, b) => ts(a.timestamp) - ts(b.timestamp));

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [thread.length]);

  const handleSendMessage = async () => {
    if (!newMessage.trim() || !resolvedReservationId || sending) return;
    try {
      setSending(true);
      setError(null);
      const res = await fetch('/api/guest-portal/communications', {
        method: 'POST',
        headers: authHeaders(true),
        credentials: 'include',
        body: JSON.stringify({
          reservation_id: resolvedReservationId,
          message: newMessage.trim(),
          message_type: 'Inquiry',
        }),
      });
      const payload = asObject(await res.json().catch(() => ({})));
      if (!res.ok) throw new Error(toText(payload.error) || `Failed to send (${res.status})`);
      setNewMessage('');
      fetchThread();
    } catch (e: any) {
      setError(e?.message || 'Failed to send message');
    } finally {
      setSending(false);
    }
  };

  if (!guestId && !reservationId) {
    return (
      <div className="p-4 sm:p-6">
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-8 sm:p-12 text-center">
          <MessageSquare className="w-12 h-12 mx-auto text-slate-300 dark:text-slate-600 mb-4" />
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white mb-2">Sign in required</h3>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Sign in to message the hotel team.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Messaging Center</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Message the hotel team — concierge replies appear here
          </p>
        </div>
        <button
          onClick={fetchThread}
          disabled={loading}
          className="flex items-center gap-2 px-4 py-2 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-900/20 transition text-sm font-medium disabled:opacity-50"
        >
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-900/20 dark:text-red-300">
          <AlertCircle size={16} />
          {error}
        </div>
      )}

      {/* Chat area */}
      <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 flex flex-col h-[calc(100dvh-14.5rem)] min-h-[22rem] sm:h-auto sm:min-h-[28rem]">
        {/* Chat header */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-700">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-indigo-100 dark:bg-indigo-900/20 rounded-lg flex items-center justify-center text-indigo-600 dark:text-indigo-400">
              <MessageSquare size={20} />
            </div>
            <div>
              <h3 className="font-semibold text-slate-900 dark:text-white">Hotel Team</h3>
              <div className="flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 size={12} />
                <span>Front desk &amp; concierge</span>
              </div>
            </div>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 p-4 overflow-y-auto space-y-4">
          {loading && rows.length === 0 ? (
            <div className="flex items-center justify-center py-16 text-slate-400">
              <Loader2 size={22} className="animate-spin" />
            </div>
          ) : !resolvedReservationId ? (
            <div className="flex-1 flex items-center justify-center py-16">
              <div className="text-center">
                <MessageSquare size={48} className="mx-auto text-slate-400 mb-4" />
                <p className="text-slate-600 dark:text-slate-400">Messaging is available once your reservation is linked</p>
              </div>
            </div>
          ) : thread.length === 0 ? (
            <div className="flex-1 flex items-center justify-center py-16">
              <div className="text-center">
                <MessageSquare size={48} className="mx-auto text-slate-400 mb-4" />
                <p className="text-slate-600 dark:text-slate-400">No messages yet</p>
                <p className="text-xs text-slate-500 mt-1">Send a message and the hotel team will reply here</p>
              </div>
            </div>
          ) : (
            <>
              {thread.map((message) => (
                <div
                  key={message.id}
                  className={`flex ${message.sender === 'Guest' ? 'justify-end' : 'justify-start'}`}
                >
                  <div className={`max-w-[85%] sm:max-w-[70%] p-3 rounded-lg break-words ${
                    message.sender === 'Guest'
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-700 text-slate-900 dark:text-white'
                  }`}>
                    {message.senderName && (
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-0.5">{message.senderName}</p>
                    )}
                    <p className="text-sm">{message.content}</p>
                    <div className={`flex items-center gap-1 mt-1 text-xs ${
                      message.sender === 'Guest' ? 'text-indigo-200' : 'text-slate-500 dark:text-slate-400'
                    }`}>
                      <Clock size={10} />
                      <span>{fmtDateTime(message.timestamp)}</span>
                    </div>
                  </div>
                </div>
              ))}
              <div ref={bottomRef} />
            </>
          )}
        </div>

        {/* Message input */}
        <div className="p-3 sm:p-4 border-t border-slate-200 dark:border-slate-700">
          <div className="flex gap-2">
            <input
              type="text"
              value={newMessage}
              onChange={(e) => setNewMessage(e.target.value)}
              onKeyPress={(e) => e.key === 'Enter' && handleSendMessage()}
              placeholder={resolvedReservationId ? 'Type your message...' : 'Link a reservation to send messages'}
              disabled={!resolvedReservationId || sending}
              className="flex-1 min-w-0 px-3.5 sm:px-4 py-2.5 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50"
            />
            <button
              onClick={handleSendMessage}
              disabled={!newMessage.trim() || !resolvedReservationId || sending}
              className="p-2.5 min-w-[44px] min-h-[44px] flex items-center justify-center shrink-0 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {sending ? <Loader2 size={20} className="animate-spin" /> : <Send size={20} />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default MessagingCenterModule;
