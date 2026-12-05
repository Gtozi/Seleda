// @ts-nocheck
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Global & Section-Scoped Error Boundary Component
 * Catches and handles React errors gracefully with clear recovery actions
 * and a structured bug-report message builder.
 *
 * NOTE: ts-nocheck is used because the React 19 bundled type definitions in
 * this project do not expose Component state/props correctly for class
 * components. The component is valid at runtime; once the type setup is
 * aligned (e.g. installing matching @types/react), this can be removed.
 */

import React, { ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw, Home, Copy, Check, Bug, Send } from 'lucide-react';
import { parseApiError, extractErrorMessage } from '../lib/apiError';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
  onError?: (error: Error, errorInfo: ErrorInfo) => void;
  /** 'app' renders full-screen recovery; 'section' renders an in-place card keeping navigation intact. */
  scope?: 'app' | 'section';
  /** Optional heading override for section-scoped boundaries (e.g. department name). */
  title?: string;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
  errorCount: number;
  errorId: string;
  occurredAt: string;
  copied: boolean;
  showReportForm: boolean;
  userNotes: string;
  reportSubmitting: boolean;
  reportStatus: { type: 'success' | 'error'; message: string } | null;
}

function generateErrorId(): string {
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  const time = Date.now().toString(36).slice(-4).toUpperCase();
  return `ERR-${time}${rand}`;
}

function isChunkLoadError(error: Error | null): boolean {
  const msg = error?.message || '';
  return (
    /Failed to fetch dynamically imported module/i.test(msg) ||
    /Loading chunk [\w-]+ failed/i.test(msg) ||
    /Importing a module script failed/i.test(msg)
  );
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
      errorCount: 0,
      errorId: '',
      occurredAt: '',
      copied: false,
      showReportForm: false,
      userNotes: '',
      reportSubmitting: false,
      reportStatus: null,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return {
      hasError: true,
      error,
      errorId: generateErrorId(),
      occurredAt: new Date().toISOString(),
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Error caught by boundary:', error, errorInfo);

    this.setState((prevState) => ({
      errorInfo,
      errorCount: prevState.errorCount + 1,
    }));

    this.logErrorToService(error, errorInfo, this.state.errorId);

    if (this.props.onError) {
      this.props.onError(error, errorInfo);
    }

    this.logToAudit(error, errorInfo);
  }

  private logErrorToService(error: Error, errorInfo: ErrorInfo, errorId: string) {
    try {
      fetch('/api/errors/log', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify({
          errorId,
          message: error.message,
          stack: error.stack,
          componentStack: errorInfo.componentStack,
          scope: this.props.scope || 'app',
          timestamp: new Date().toISOString(),
          userAgent: navigator.userAgent,
          url: window.location.href,
        }),
      })
        .then(async (res) => {
          if (res.ok) {
            const data = await res.json().catch(() => null);
            if (data?.errorId && data.errorId !== this.state.errorId) {
              this.setState({ errorId: data.errorId });
            }
          }
        })
        .catch((err) => {
          console.error('Failed to log error to service:', err);
        });
    } catch (err) {
      console.error('Error logging failed:', err);
    }
  }

  private logToAudit(error: Error, errorInfo: ErrorInfo) {
    try {
      fetch('/api/audit/system-error', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify({
          action: 'SYSTEM_ERROR',
          user: 'System',
          details: `[${this.state.errorId}] ${error.message}\n\nStack: ${error.stack}\n\nComponent Stack: ${errorInfo.componentStack}`,
          severity: 'Critical',
          status: 'Error',
        }),
      }).catch((err) => {
        console.error('Failed to log to audit:', err);
      });
    } catch (err) {
      console.error('Audit logging failed:', err);
    }
  }

  private buildBugReportMessage = (): string => {
    const { error, errorInfo, errorId, occurredAt, userNotes } = this.state;
    const stackLine = error?.stack
      ? error.stack
          .split('\n')
          .slice(0, 6)
          .join('\n')
      : '';
    const componentLine = errorInfo?.componentStack
      ? errorInfo.componentStack
          .split('\n')
          .filter((l) => l.trim())
          .slice(0, 5)
          .join('\n')
      : '';

    return [
      '=== SELEDA ERP Bug Report ===',
      `Reference ID: ${errorId || 'N/A'}`,
      `Time (UTC): ${occurredAt || new Date().toISOString()}`,
      `Page URL: ${window.location.href}`,
      `Section: ${this.props.title || (this.props.scope === 'section' ? 'Department Module' : 'Application Shell')}`,
      `Error Message: ${error?.message || 'Unknown error'}`,
      userNotes.trim() ? `\nWhat happened / Steps:\n${userNotes.trim()}` : '',
      `\nBrowser: ${navigator.userAgent}`,
      stackLine ? `\nStack Trace (top lines):\n${stackLine}` : '',
      componentLine ? `\nComponent Stack:\n${componentLine}` : '',
      '=============================',
    ]
      .filter(Boolean)
      .join('\n');
  };

  private handleReset = () => {
    this.setState({
      hasError: false,
      error: null,
      errorInfo: null,
      copied: false,
      showReportForm: false,
      userNotes: '',
      reportStatus: null,
    });
  };

  private handleReload = () => {
    window.location.reload();
  };

  private handleGoHome = () => {
    window.location.href = '/';
  };

  private handleCopyBugReport = async () => {
    try {
      await navigator.clipboard.writeText(this.buildBugReportMessage());
      this.setState({ copied: true });
      setTimeout(() => this.setState({ copied: false }), 2500);
    } catch {
      this.setState({
        reportStatus: {
          type: 'error',
          message: 'Clipboard access was blocked by the browser. Please copy the report text manually.',
        },
      });
    }
  };

  private handleSubmitBugReport = async (e: React.FormEvent) => {
    e.preventDefault();
    const { error, errorInfo, errorId, userNotes } = this.state;
    this.setState({ reportSubmitting: true, reportStatus: null });

    try {
      const response = await fetch('/api/errors/log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          errorId,
          message: error?.message || 'Unknown error',
          stack: error?.stack,
          componentStack: errorInfo?.componentStack,
          scope: this.props.scope || 'app',
          userDescription: userNotes.trim() || 'Submitted via ErrorBoundary bug report',
          timestamp: new Date().toISOString(),
          userAgent: navigator.userAgent,
          url: window.location.href,
        }),
      });

      if (!response.ok) {
        const parsed = await parseApiError(response, 'Failed to submit bug report');
        this.setState({
          reportSubmitting: false,
          reportStatus: { type: 'error', message: parsed.message },
        });
        return;
      }

      const data = await response.json().catch(() => ({}));
      const refId = data?.errorId || errorId;
      this.setState({
        errorId: refId,
        reportSubmitting: false,
        reportStatus: {
          type: 'success',
          message: `Bug report submitted (Reference: ${refId}). You can also copy the message below for support.`,
        },
      });
    } catch (err) {
      this.setState({
        reportSubmitting: false,
        reportStatus: {
          type: 'error',
          message: extractErrorMessage(err, 'Could not reach the server. Use "Copy Bug Report" to share it manually.'),
        },
      });
    }
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      const isSection = this.props.scope === 'section';
      const isDev = Boolean(import.meta.env?.DEV);
      const chunkError = isChunkLoadError(this.state.error);
      const heading =
        this.props.title ||
        (chunkError
          ? 'Update Available — Module Failed to Load'
          : isSection
            ? 'This section encountered an error'
            : 'Something went wrong');

      const summary = chunkError
        ? 'A newer version of the application may have been deployed, or a module failed to download. Reloading the page usually resolves this.'
        : isSection
          ? 'An unexpected error occurred while rendering this view. Your navigation and other departments remain available.'
          : 'The application encountered an unexpected error. The incident has been logged for review.';

      const containerClass = isSection
        ? 'flex items-center justify-center py-12 px-4'
        : 'min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-4';

      return (
        <div className={containerClass} role="alert">
          <div className="max-w-2xl w-full bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            {/* Header */}
            <div className="bg-gradient-to-r from-red-500 to-red-600 p-6">
              <div className="flex items-center justify-between gap-3 text-white">
                <div className="flex items-center gap-3">
                  <div className="p-3 bg-white/20 rounded-xl backdrop-blur">
                    <AlertTriangle size={28} />
                  </div>
                  <div>
                    <h1 className="text-xl font-bold">{heading}</h1>
                    <p className="text-red-100 text-sm mt-0.5">
                      {chunkError ? 'Please reload to fetch the latest version' : 'We apologize for the inconvenience'}
                    </p>
                  </div>
                </div>
                {this.state.errorId && (
                  <span className="text-xs font-mono bg-white/20 px-2.5 py-1 rounded-md shrink-0">
                    {this.state.errorId}
                  </span>
                )}
              </div>
            </div>

            {/* Content */}
            <div className="p-6 space-y-5">
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {summary}
              </p>

              {/* Safe Error Message Summary */}
              {this.state.error?.message && !chunkError && (
                <div className="text-xs font-mono text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 px-3 py-2.5 rounded-lg break-words">
                  {this.state.error.message}
                </div>
              )}

              {/* Technical Details (Development Only) */}
              {isDev && this.state.error && (
                <details className="bg-slate-50 dark:bg-slate-800/60 rounded-lg border border-slate-200 dark:border-slate-700">
                  <summary className="px-4 py-2.5 cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition">
                    Technical Details (Development Only)
                  </summary>
                  <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-700 space-y-3">
                    {this.state.error.stack && (
                      <div>
                        <div className="text-xs font-mono font-bold text-slate-500 mb-1">
                          Stack Trace:
                        </div>
                        <pre className="text-xs font-mono text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-900 p-2 rounded overflow-x-auto max-h-44 overflow-y-auto">
                          {this.state.error.stack}
                        </pre>
                      </div>
                    )}
                    {this.state.errorInfo?.componentStack && (
                      <div>
                        <div className="text-xs font-mono font-bold text-slate-500 mb-1">
                          Component Stack:
                        </div>
                        <pre className="text-xs font-mono text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-900 p-2 rounded overflow-x-auto max-h-44 overflow-y-auto">
                          {this.state.errorInfo.componentStack}
                        </pre>
                      </div>
                    )}
                  </div>
                </details>
              )}

              {/* Error Count Warning */}
              {this.state.errorCount > 1 && (
                <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 rounded-lg p-3.5">
                  <div className="flex items-start gap-3">
                    <AlertTriangle size={18} className="text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                    <div className="flex-1">
                      <h3 className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                        Repeated Error Detected
                      </h3>
                      <p className="text-xs text-amber-700 dark:text-amber-300 mt-0.5">
                        This error has occurred {this.state.errorCount} times. Reloading the page is recommended.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Actions */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {!chunkError && (
                  <button
                    onClick={this.handleReset}
                    className="flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg hover:bg-slate-800 dark:hover:bg-white transition font-medium text-sm"
                  >
                    <RefreshCw size={16} />
                    Try Again
                  </button>
                )}
                <button
                  onClick={this.handleReload}
                  className={
                    chunkError
                      ? 'sm:col-span-2 flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg hover:bg-slate-800 dark:hover:bg-white transition font-medium text-sm'
                      : 'flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 transition font-medium text-sm border border-slate-200 dark:border-slate-700'
                  }
                >
                  <RefreshCw size={16} />
                  Reload Page
                </button>
                {!isSection && (
                  <button
                    onClick={this.handleGoHome}
                    className="flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 transition font-medium text-sm border border-slate-200 dark:border-slate-700"
                  >
                    <Home size={16} />
                    Go to Home
                  </button>
                )}
                <button
                  onClick={this.handleCopyBugReport}
                  className="flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 transition font-medium text-sm border border-slate-200 dark:border-slate-700"
                >
                  {this.state.copied ? <Check size={16} className="text-emerald-600" /> : <Copy size={16} />}
                  {this.state.copied ? 'Bug Report Copied' : 'Copy Bug Report'}
                </button>
                <button
                  type="button"
                  onClick={() => this.setState((s) => ({ showReportForm: !s.showReportForm }))}
                  className="sm:col-span-2 flex items-center justify-center gap-2 px-4 py-2.5 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-950/70 transition font-medium text-sm border border-indigo-200 dark:border-indigo-900"
                >
                  <Bug size={16} />
                  {this.state.showReportForm ? 'Hide Bug Report Form' : 'Report Bug with Notes'}
                </button>
              </div>

              {/* Inline Bug Report Form + Formatted Message Preview */}
              {this.state.showReportForm && (
                <form
                  onSubmit={this.handleSubmitBugReport}
                  className="bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl p-4 space-y-3"
                >
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                      What were you doing when this error occurred? (optional)
                    </label>
                    <textarea
                      rows={3}
                      value={this.state.userNotes}
                      onChange={(e) => this.setState({ userNotes: e.target.value })}
                      placeholder="Example: Clicked 'Save Reservation' after changing the check-out date..."
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div>
                    <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
                      Formatted Bug Report Message
                    </div>
                    <pre className="text-[11px] font-mono text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 overflow-x-auto max-h-36 overflow-y-auto whitespace-pre-wrap">
                      {this.buildBugReportMessage()}
                    </pre>
                  </div>

                  {this.state.reportStatus && (
                    <div
                      className={
                        this.state.reportStatus.type === 'success'
                          ? 'text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 px-3 py-2 rounded-lg'
                          : 'text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-3 py-2 rounded-lg'
                      }
                    >
                      {this.state.reportStatus.message}
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={this.handleCopyBugReport}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      {this.state.copied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                      {this.state.copied ? 'Copied' : 'Copy Message'}
                    </button>
                    <button
                      type="submit"
                      disabled={this.state.reportSubmitting}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
                    >
                      <Send size={14} />
                      {this.state.reportSubmitting ? 'Sending...' : 'Send Bug Report'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
