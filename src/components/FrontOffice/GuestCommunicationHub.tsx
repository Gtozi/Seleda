/**
 * Guest Communication Hub
 * Omnichannel messaging system with WhatsApp, SMS, email, and in-app chat
 */

import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import {
  MessageSquare,
  Phone,
  Mail,
  Send,
  Search,
  Filter,
  Clock,
  CheckCircle2,
  AlertCircle,
  Plus,
  Smartphone,
  Globe,
  User,
  Paperclip,
  Smile,
  MoreVertical,
  Archive,
  Star,
  Reply,
  Forward
} from 'lucide-react';

interface CommunicationChannel {
  type: 'email' | 'sms' | 'whatsapp' | 'in_app';
  address: string;
  verified: boolean;
  preferred: boolean;
}

interface GuestMessage {
  id: string;
  guestId: string;
  guestName: string;
  roomNumber?: string;
  channel: 'email' | 'sms' | 'whatsapp' | 'in_app';
  subject?: string;
  message: string;
  direction: 'inbound' | 'outbound';
  status: 'sent' | 'delivered' | 'read' | 'failed';
  timestamp: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  attachments?: string[];
  threadId?: string;
}

interface Conversation {
  id: string;
  guestId: string;
  guestName: string;
  roomNumber?: string;
  channels: CommunicationChannel[];
  lastMessage: string;
  lastMessageTime: string;
  unreadCount: number;
  status: 'active' | 'archived';
  priority: 'low' | 'normal' | 'high' | 'urgent';
}

const asArray = (v: any): any[] => {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') {
    for (const k of ['data', 'items', 'records', 'rows', 'results', 'communications', 'messages']) {
      if (Array.isArray(v[k])) return v[k];
    }
  }
  return [];
};

const asObject = (v: any): Record<string, any> =>
  v && typeof v === 'object' && !Array.isArray(v) ? v : {};

const toText = (v: any): string => (v == null ? '' : typeof v === 'object' ? '' : String(v));

const formatTimeSafe = (v: any): string => {
  const d = new Date(v);
  return isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

const COMM_CHANNELS = ['email', 'sms', 'whatsapp', 'in_app'] as const;
const MSG_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;

const GuestCommunicationHub = () => {
  const [selectedConversation, setSelectedConversation] = useState<Conversation | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterChannel, setFilterChannel] = useState<'all' | 'email' | 'sms' | 'whatsapp' | 'in_app'>('all');
  const [newMessage, setNewMessage] = useState('');

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<GuestMessage[]>([]);

  const fetchCommunications = useCallback(async () => {
    if (!supabase) return;
    try {
      const { data: comms } = await supabase
        .from('guest_communications')
        .select('*')
        .order('created_at', { ascending: true })
        .limit(300);

      const rows = asArray(comms);
      const mappedMsgs: GuestMessage[] = rows.map((rRaw: any, idx: number) => {
        const r = asObject(rRaw);
        const channelRaw = toText(r.channel).toLowerCase();
        const priorityRaw = toText(r.priority).toLowerCase();
        return {
        id: toText(r.id) || `msg-${idx}`,
        guestId: toText(r.guest_id ?? r.reservation_id ?? r.from_name) || 'guest',
        guestName: r.from_type === 'guest' ? (toText(r.from_name) || 'Guest') : (toText(r.to_name) || 'Guest'),
        roomNumber: toText(r.room_number) || undefined,
        channel: (COMM_CHANNELS as readonly string[]).includes(channelRaw) ? channelRaw as GuestMessage['channel'] : 'in_app',
        message: toText(r.content ?? r.subject ?? r.message),
        direction: r.from_type === 'staff' ? 'outbound' : 'inbound',
        status: (r.status === 'unread' ? 'delivered' : 'read') as any,
        timestamp: toText(r.sent_at ?? r.created_at) || new Date().toISOString(),
        priority: (MSG_PRIORITIES as readonly string[]).includes(priorityRaw) ? priorityRaw as GuestMessage['priority'] : 'normal',
        } as GuestMessage;
      });
      setMessages(mappedMsgs);

      const convMap = new Map<string, Conversation>();
      for (const m of mappedMsgs) {
        const existing = convMap.get(m.guestId);
        if (!existing) {
          convMap.set(m.guestId, {
            id: m.guestId,
            guestId: m.guestId,
            guestName: m.guestName,
            roomNumber: m.roomNumber,
            channels: [{ type: m.channel, address: m.guestName, verified: true, preferred: true }],
            lastMessage: m.message,
            lastMessageTime: m.timestamp,
            unreadCount: m.direction === 'inbound' && m.status !== 'read' ? 1 : 0,
            status: 'active',
            priority: m.priority,
          });
        } else {
          existing.lastMessage = m.message;
          existing.lastMessageTime = m.timestamp;
          if (!existing.channels.some((c) => c.type === m.channel)) {
            existing.channels.push({ type: m.channel, address: m.guestName, verified: true, preferred: false });
          }
          if (m.direction === 'inbound' && m.status !== 'read') existing.unreadCount += 1;
        }
      }
      const list = Array.from(convMap.values()).reverse();
      setConversations(list);
      if (list.length > 0 && !selectedConversation) {
        setSelectedConversation(list[0]);
      }
    } catch (err) {
      console.error('Failed to load guest communications:', err);
    }
  }, [selectedConversation]);

  useEffect(() => {
    fetchCommunications();
  }, [fetchCommunications]);

  const filteredConversations = useMemo(() => {
    return conversations.filter(conv => {
      const matchesSearch = conv.guestName.toLowerCase().includes(searchQuery.toLowerCase()) ||
                           conv.roomNumber?.includes(searchQuery);
      const matchesChannel = filterChannel === 'all' ||
                              conv.channels.some(ch => ch.type === filterChannel);
      return matchesSearch && matchesChannel;
    });
  }, [conversations, searchQuery, filterChannel]);

  const getChannelIcon = (channel: string) => {
    switch (channel) {
      case 'whatsapp': return <Smartphone className="w-4 h-4 text-green-600" />;
      case 'sms': return <Phone className="w-4 h-4 text-blue-600" />;
      case 'email': return <Mail className="w-4 h-4 text-slate-600" />;
      case 'in_app': return <MessageSquare className="w-4 h-4 text-purple-600" />;
      default: return <MessageSquare className="w-4 h-4" />;
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'sent': return <Clock className="w-3 h-3 text-slate-400" />;
      case 'delivered': return <CheckCircle2 className="w-3 h-3 text-blue-400" />;
      case 'read': return <CheckCircle2 className="w-3 h-3 text-green-400" />;
      case 'failed': return <AlertCircle className="w-3 h-3 text-red-400" />;
      default: return <Clock className="w-3 h-3 text-slate-400" />;
    }
  };

  const getPriorityColor = (priority: string) => {
    switch (priority) {
      case 'urgent': return 'bg-red-100 text-red-700 dark:bg-red-900/20 dark:text-red-400';
      case 'high': return 'bg-orange-100 text-orange-700 dark:bg-orange-900/20 dark:text-orange-400';
      case 'normal': return 'bg-blue-100 text-blue-700 dark:bg-blue-900/20 dark:text-blue-400';
      case 'low': return 'bg-slate-100 text-slate-700 dark:bg-slate-900/20 dark:text-slate-400';
      default: return 'bg-slate-100 text-slate-700';
    }
  };

  const handleSendMessage = async () => {
    if (!newMessage.trim() || !selectedConversation || !supabase) return;
    const content = newMessage.trim();
    setNewMessage('');
    const channel = selectedConversation.channels.find(c => c.preferred)?.type || 'in_app';
    await (supabase as any).from('guest_communications').insert({
      type: 'message',
      from_name: 'Front Desk',
      from_type: 'staff',
      to_name: selectedConversation.guestName,
      to_type: 'guest',
      guest_id: selectedConversation.guestId.startsWith('RES-') ? null : selectedConversation.guestId,
      room_number: selectedConversation.roomNumber || null,
      content,
      channel,
      priority: 'medium',
      status: 'read',
      sent_at: new Date().toISOString(),
    });
    await fetchCommunications();
  };

  return (
    <div className="flex h-[calc(100vh-200px)] bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
      {/* Conversations Sidebar */}
      <div className="w-96 border-r border-slate-200 dark:border-slate-700 flex flex-col">
        {/* Header */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-700">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-4">Messages</h2>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="text"
                placeholder="Search conversations..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2 border border-slate-300 dark:border-slate-600 rounded-lg text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
            </div>
            <button className="p-2 border border-slate-300 dark:border-slate-600 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700">
              <Filter className="w-4 h-4 text-slate-600 dark:text-slate-400" />
            </button>
          </div>
        </div>

        {/* Channel Filter */}
        <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-700 flex gap-2 overflow-x-auto">
          {['all', 'whatsapp', 'sms', 'email', 'in_app'].map((channel) => (
            <button
              key={channel}
              onClick={() => setFilterChannel(channel as any)}
              className={`px-3 py-1 rounded-full text-xs font-medium capitalize whitespace-nowrap ${
                filterChannel === channel
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              {channel === 'all' ? 'All' : channel.replace('_', ' ')}
            </button>
          ))}
        </div>

        {/* Conversations List */}
        <div className="flex-1 overflow-y-auto">
          {filteredConversations.map((conversation) => (
            <div
              key={conversation.id}
              onClick={() => setSelectedConversation(conversation)}
              className={`p-4 border-b border-slate-200 dark:border-slate-700 cursor-pointer transition-colors ${
                selectedConversation?.id === conversation.id
                  ? 'bg-blue-50 dark:bg-blue-900/20'
                  : 'hover:bg-slate-50 dark:hover:bg-slate-700/50'
              }`}
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 bg-blue-100 dark:bg-blue-900/20 rounded-full flex items-center justify-center shrink-0">
                  <User className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between mb-1">
                    <p className="font-medium text-slate-900 dark:text-white truncate">{conversation.guestName}</p>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {formatTimeSafe(conversation.lastMessageTime)}
                    </span>
                  </div>
                  {conversation.roomNumber && (
                    <p className="text-xs text-slate-600 dark:text-slate-400 mb-1">Room {conversation.roomNumber}</p>
                  )}
                  <div className="flex items-center gap-2 mb-1">
                    {conversation.channels.slice(0, 2).map((channel) => (
                      <div key={channel.type} className="flex items-center gap-1">
                        {getChannelIcon(channel.type)}
                      </div>
                    ))}
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-400 truncate">{conversation.lastMessage}</p>
                  <div className="flex items-center gap-2 mt-2">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium capitalize ${getPriorityColor(conversation.priority)}`}>
                      {conversation.priority}
                    </span>
                    {conversation.unreadCount > 0 && (
                      <span className="px-2 py-0.5 bg-blue-600 text-white rounded-full text-xs font-medium">
                        {conversation.unreadCount}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* New Message Button */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-700">
          <button className="w-full flex items-center justify-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium transition-colors">
            <Plus className="w-4 h-4" />
            New Conversation
          </button>
        </div>
      </div>

      {/* Message View */}
      <div className="flex-1 flex flex-col">
        {selectedConversation ? (
          <>
            {/* Conversation Header */}
            <div className="p-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-blue-100 dark:bg-blue-900/20 rounded-full flex items-center justify-center">
                  <User className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                </div>
                <div>
                  <h3 className="font-semibold text-slate-900 dark:text-white">{selectedConversation.guestName}</h3>
                  <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
                    {selectedConversation.roomNumber && <span>Room {selectedConversation.roomNumber}</span>}
                    {selectedConversation.channels.map((channel) => (
                      <div key={channel.type} className="flex items-center gap-1">
                        {getChannelIcon(channel.type)}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  <Star className="w-4 h-4 text-slate-600 dark:text-slate-400" />
                </button>
                <button className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  <Archive className="w-4 h-4 text-slate-600 dark:text-slate-400" />
                </button>
                <button className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  <MoreVertical className="w-4 h-4 text-slate-600 dark:text-slate-400" />
                </button>
              </div>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {messages.map((message) => (
                <div
                  key={message.id}
                  className={`flex ${message.direction === 'outbound' ? 'justify-end' : 'justify-start'}`}
                >
                  <div className={`max-w-[70%] ${message.direction === 'outbound' ? 'order-2' : 'order-1'}`}>
                    <div
                      className={`rounded-lg p-3 ${
                        message.direction === 'outbound'
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-700 text-slate-900 dark:text-white'
                      }`}
                    >
                      <p className="text-sm">{message.message}</p>
                    </div>
                    <div className={`flex items-center gap-1 mt-1 text-xs text-slate-500 dark:text-slate-400 ${message.direction === 'outbound' ? 'justify-end' : 'justify-start'}`}>
                      {formatTimeSafe(message.timestamp)}
                      {message.direction === 'outbound' && getStatusIcon(message.status)}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Message Input */}
            <div className="p-4 border-t border-slate-200 dark:border-slate-700">
              <div className="flex items-end gap-2">
                <button className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  <Paperclip className="w-4 h-4 text-slate-600 dark:text-slate-400" />
                </button>
                <div className="flex-1 relative">
                  <textarea
                    value={newMessage}
                    onChange={(e) => setNewMessage(e.target.value)}
                    placeholder="Type your message..."
                    rows={1}
                    className="w-full px-4 py-2 border border-slate-300 dark:border-slate-600 rounded-lg resize-none bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  />
                </div>
                <button className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  <Smile className="w-4 h-4 text-slate-600 dark:text-slate-400" />
                </button>
                <button
                  onClick={handleSendMessage}
                  disabled={!newMessage.trim()}
                  className="p-2 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 dark:disabled:bg-slate-600 rounded-lg transition-colors"
                >
                  <Send className="w-4 h-4 text-white" />
                </button>
              </div>
              <div className="flex items-center gap-2 mt-2 text-xs text-slate-500 dark:text-slate-400">
                <span>Send via:</span>
                {selectedConversation.channels.map((channel) => (
                  <button
                    key={channel.type}
                    className={`flex items-center gap-1 px-2 py-1 rounded ${
                      channel.preferred
                        ? 'bg-blue-100 dark:bg-blue-900/20 text-blue-700 dark:text-blue-400'
                        : 'bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {getChannelIcon(channel.type)}
                    <span className="capitalize">{channel.type}</span>
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center">
            <div className="text-center">
              <MessageSquare className="w-12 h-12 text-slate-400 mx-auto mb-4" />
              <p className="text-slate-600 dark:text-slate-400">Select a conversation to start messaging</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default GuestCommunicationHub;
