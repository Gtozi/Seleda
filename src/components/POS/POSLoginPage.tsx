/**
 * @license
 * SPDX-License-Identifier: Apache-2.5
 */

import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Store, Lock, User, ArrowRight } from 'lucide-react';
import { login, logout } from '../../lib/auth';
import { usePublicSettings } from '../PublicPortal/shared';

// ── API response normalization helpers ─────────────────────────────
const asArray = (v: any): any[] => {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') {
    for (const k of ['data', 'items', 'records', 'rows', 'results', 'outlets']) {
      if (Array.isArray(v[k])) return v[k];
    }
  }
  return [];
};

const asObject = (v: any): Record<string, any> =>
  v && typeof v === 'object' && !Array.isArray(v) ? v : {};

const toText = (v: any): string => (v == null ? '' : typeof v === 'object' ? '' : String(v));

const normalizeOutletLink = (o: any, i: number): any => {
  const r = asObject(o);
  return {
    ...r,
    outlet_id: toText(r.outlet_id ?? r.id) || `outlet-${i}`,
    outlet_name: toText(r.outlet_name ?? r.name),
    outlet_type: toText(r.outlet_type ?? r.type),
    outlet_code: toText(r.outlet_code ?? r.code),
    user_role: toText(r.user_role ?? r.role) || undefined,
    is_primary: !!(r.is_primary ?? r.isPrimary),
  };
};

interface POSLoginProps {
  onLoginSuccess: (user: any) => void;
}

export async function fetchPOSOutlets(): Promise<any[]> {
  try {
    const res = await fetch('/api/pos/my-outlets', { credentials: 'include' });
    if (!res.ok) return [];
    const data = await res.json().catch(() => null);
    return asArray(asObject(data).outlets ?? data).map(normalizeOutletLink);
  } catch {
    return [];
  }
}

export function buildPOSUser(user: any, outlets: any[]) {
  const u = asObject(user);
  const list = Array.isArray(outlets) ? outlets : [];
  const email = toText(u.email);
  return {
    id: toText(u.id),
    authUserId: u.authUserId ?? u.auth_user_id,
    email,
    name: toText(u.name) || email.split('@')[0] || 'POS User',
    outlets: list,
    primaryOutlet: list.find((o: any) => asObject(o).is_primary) || list[0],
    erpUser: u,
  };
}

export default function POSLoginPage({ onLoginSuccess }: POSLoginProps) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const sessionExpired = searchParams.get('reason') === 'session_expired';
  const publicSettings = usePublicSettings();
  const erpLogo = publicSettings.erpLogo || '';
  const erpName = publicSettings.erpName || 'SELEDA';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      // ERP session login — /api/pos/* endpoints authenticate via the
      // hotel_erp_session cookie, so the POS must mint an ERP session.
      const result = await login(email, password);
      if (!result.success || !result.user) {
        throw new Error(result.error || 'Login failed. Please check your credentials.');
      }

      // Check if user has POS outlet access (bridges auth_user_id -> pos_outlet_roles)
      const outlets = await fetchPOSOutlets();
      if (outlets.length === 0) {
        setError('You do not have access to any POS outlets. Please contact your administrator.');
        await logout();
        return;
      }

      onLoginSuccess(buildPOSUser(result.user, outlets));
      const redirectParam = searchParams.get('redirect');
      const validRedirect = redirectParam
        && (redirectParam === '/pos' || redirectParam.startsWith('/pos?') || redirectParam.startsWith('/pos#') || (redirectParam.startsWith('/pos/') && !redirectParam.startsWith('/pos/login')))
        ? redirectParam
        : '/pos';
      navigate(validRedirect, { replace: true });
    } catch (err: any) {
      console.error('POS login error:', err);
      setError(err.message || 'Login failed. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-indigo-900 to-slate-900 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        {/* Logo and Header */}
        <div className="text-center mb-8">
          {erpLogo ? (
            <div className="inline-flex items-center justify-center w-20 h-20 bg-white/95 rounded-3xl shadow-2xl shadow-indigo-500/30 mb-6 p-2 overflow-hidden">
              <img src={erpLogo} alt={erpName} className="w-full h-full object-contain" />
            </div>
          ) : (
            <div className="inline-flex items-center justify-center w-20 h-20 bg-gradient-to-br from-indigo-500 to-purple-600 rounded-3xl shadow-2xl shadow-indigo-500/30 mb-6">
              <Store size={40} className="text-white" />
            </div>
          )}
          <h1 className="text-3xl font-black text-white mb-2">{erpName} POS</h1>
          <p className="text-slate-400 text-sm">Point of Sale System</p>
        </div>

        {/* Login Card */}
        <div className="bg-white/10 backdrop-blur-xl border border-white/20 rounded-3xl p-8 shadow-2xl">
          <h2 className="text-xl font-bold text-white mb-6">Sign In</h2>

          {sessionExpired && !error && (
            <div className="mb-4 p-3 bg-amber-500/20 border border-amber-500/30 rounded-xl text-amber-200 text-sm">
              Your session expired because the session time limit was reached. Please sign in again.
            </div>
          )}

          {error && (
            <div className="mb-4 p-3 bg-rose-500/20 border border-rose-500/30 rounded-xl text-rose-200 text-sm">
              {error}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-2">
                Email
              </label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="w-full pl-11 pr-4 py-3 bg-white/5 border border-white/10 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
                  placeholder="Enter your email"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-2">
                Password
              </label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="w-full pl-11 pr-4 py-3 bg-white/5 border border-white/10 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
                  placeholder="Enter your password"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white rounded-xl font-bold transition-all flex items-center justify-center gap-2 shadow-lg shadow-indigo-500/25 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? (
                <>
                  <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></div>
                  Signing in...
                </>
              ) : (
                <>
                  Sign In
                  <ArrowRight size={18} />
                </>
              )}
            </button>
          </form>

          <div className="mt-6 pt-6 border-t border-white/10 text-center">
            <p className="text-slate-400 text-xs">
              Need POS access? Contact your system administrator.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="mt-8 text-center">
          <p className="text-slate-500 text-xs">
            SELEDA Hotel Management System
          </p>
        </div>
      </div>
    </div>
  );
}
