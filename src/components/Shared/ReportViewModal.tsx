/**
 * Shared ReportViewModal
 *
 * Canonical, uniform "View Report" modal used across all 16 ERP portals.
 * Renders:
 *  - Header: report name + subtitle (`TAG-id · Category`)
 *  - 5-card metadata strip (Status, Format, Frequency, Category, Period)
 *  - Description & Last Updated timestamp
 *  - Report Content: loading/error states, optional Summary KPI grid, and
 *    scrollable section tables (or custom interactive children when provided)
 *  - Footer: Last Run timestamp + Run Now, Print, Download, Close actions
 */

import React from 'react';
import { Eye, Loader2, RefreshCw, Printer, Download } from 'lucide-react';
import { ModalSystem } from './ModalSystem';
import { Badge } from '../FrontOffice/ui';
import type { ReportSection } from '../FrontDesk/reportExportUtils';

export type ReportBadgeTone = 'success' | 'warning' | 'info' | 'danger' | 'accent' | 'neutral';

export interface ReportViewModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  description?: string;
  status?: string;
  statusTone?: ReportBadgeTone;
  format?: string;
  formatTone?: ReportBadgeTone;
  frequency?: string;
  category?: string;
  periodLabel?: string;
  lastRunLabel?: string;
  updatedAtLabel?: string;
  loading?: boolean;
  error?: string | null;
  summary?: Record<string, any> | Array<{ label: string; value: string | number }> | null;
  sections?: ReportSection[] | null;
  emptyMessage?: string;
  /** Optional custom content (e.g. interactive FinancialStatements / TrialBalance). */
  customContent?: React.ReactNode;
  onRunNow?: () => void;
  running?: boolean;
  onPrint?: () => void;
  onDownload?: () => void;
  downloading?: boolean;
  downloadLabel?: string;
}

function normalizeSummaryEntries(
  summary: ReportViewModalProps['summary'],
): Array<{ label: string; value: string }> {
  if (!summary) return [];
  if (Array.isArray(summary)) {
    return summary.map(item => ({
      label: String(item.label ?? ''),
      value: item.value == null ? '—' : String(item.value),
    }));
  }
  if (typeof summary === 'object') {
    return Object.entries(summary).map(([k, v]) => ({
      label: k.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()),
      value: v == null ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v),
    }));
  }
  return [];
}

export const ReportViewModal: React.FC<ReportViewModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle = '',
  description,
  status,
  statusTone = 'info',
  format,
  formatTone = 'info',
  frequency,
  category,
  periodLabel,
  lastRunLabel,
  updatedAtLabel,
  loading = false,
  error = null,
  summary = null,
  sections = null,
  emptyMessage = 'No report data available for this period.',
  customContent,
  onRunNow,
  running = false,
  onPrint,
  onDownload,
  downloading = false,
  downloadLabel,
}) => {
  const summaryEntries = normalizeSummaryEntries(summary);
  const effectiveDownloadLabel = downloadLabel || (format ? `Download ${format}` : 'Download');

  return (
    <ModalSystem
      isOpen={isOpen}
      onClose={onClose}
      title={title || 'Report'}
      subtitle={subtitle}
      variant="info"
      size="xl"
      showFooter={true}
      cancelLabel="Close"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-500">
            {lastRunLabel ? `Last run: ${lastRunLabel}` : periodLabel ? `Period: ${periodLabel}` : ''}
          </div>
          <div className="flex flex-wrap gap-2">
            {onRunNow && (
              <button
                onClick={onRunNow}
                disabled={running || loading}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 rounded-xl font-bold text-xs uppercase tracking-widest hover:bg-slate-200 dark:hover:bg-slate-700 transition disabled:opacity-50 flex items-center gap-2"
              >
                {running ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                Run Now
              </button>
            )}
            {onPrint && (
              <button
                onClick={onPrint}
                disabled={downloading || loading}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 rounded-xl font-bold text-xs uppercase tracking-widest hover:bg-slate-200 dark:hover:bg-slate-700 transition disabled:opacity-50 flex items-center gap-2"
              >
                <Printer size={14} />
                Print
              </button>
            )}
            {onDownload && (
              <button
                onClick={onDownload}
                disabled={downloading}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-xs uppercase tracking-widest transition disabled:opacity-50 flex items-center gap-2"
              >
                {downloading ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                {effectiveDownloadLabel}
              </button>
            )}
            <button
              onClick={onClose}
              className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 rounded-xl font-bold text-xs uppercase tracking-widest hover:bg-slate-200 dark:hover:bg-slate-700 transition"
            >
              Close
            </button>
          </div>
        </div>
      }
    >
      {isOpen && (
        <div className="space-y-5">
          {/* Standard 5-card metadata strip */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="bg-slate-50 dark:bg-slate-800/60 rounded-lg p-3">
              <div className="text-xs text-slate-500 mb-1">Status</div>
              {status ? <Badge tone={statusTone}>{status}</Badge> : <div className="text-sm font-medium text-slate-700 dark:text-slate-200">Ready</div>}
            </div>
            <div className="bg-slate-50 dark:bg-slate-800/60 rounded-lg p-3">
              <div className="text-xs text-slate-500 mb-1">Format</div>
              {format ? <Badge tone={formatTone}>{format}</Badge> : <div className="text-sm font-medium text-slate-700 dark:text-slate-200">—</div>}
            </div>
            <div className="bg-slate-50 dark:bg-slate-800/60 rounded-lg p-3">
              <div className="text-xs text-slate-500 mb-1">Frequency</div>
              <div className="text-sm font-medium text-slate-700 dark:text-slate-200">{frequency || '—'}</div>
            </div>
            <div className="bg-slate-50 dark:bg-slate-800/60 rounded-lg p-3">
              <div className="text-xs text-slate-500 mb-1">Category</div>
              <div className="text-sm font-medium text-slate-700 dark:text-slate-200">{category || '—'}</div>
            </div>
            <div className="bg-slate-50 dark:bg-slate-800/60 rounded-lg p-3">
              <div className="text-xs text-slate-500 mb-1">Period</div>
              <div className="text-sm font-medium text-slate-700 dark:text-slate-200">{periodLabel || '—'}</div>
            </div>
          </div>

          {description && (
            <div>
              <div className="text-xs text-slate-500 mb-1">Description</div>
              <p className="text-sm text-slate-700 dark:text-slate-300">{description}</p>
            </div>
          )}

          {updatedAtLabel && (
            <div className="text-xs text-slate-400">
              Last updated: {updatedAtLabel}
            </div>
          )}

          {/* Standard Report Content section */}
          <div className="border-t border-slate-100 dark:border-slate-800 pt-4">
            <h4 className="text-sm font-semibold text-slate-700 dark:text-slate-200 mb-3 flex items-center gap-2">
              <Eye size={16} /> Report Content
            </h4>

            {customContent ? (
              customContent
            ) : loading ? (
              <div className="bg-slate-50 dark:bg-slate-800/60 rounded-lg p-6 text-center text-slate-500">
                <Loader2 size={18} className="animate-spin inline-block mr-2" />
                Loading report content…
              </div>
            ) : error ? (
              <div className="rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-900/20 p-4 text-rose-700 dark:text-rose-300 text-xs">
                {error}
              </div>
            ) : (
              <div className="space-y-4">
                {summaryEntries.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {summaryEntries.map((item, idx) => (
                      <div key={idx} className="bg-slate-50 dark:bg-slate-800/60 rounded-lg p-3">
                        <div className="text-xs text-slate-500 dark:text-slate-400">{item.label}</div>
                        <div className="text-sm font-semibold text-slate-900 dark:text-white break-words">{item.value}</div>
                      </div>
                    ))}
                  </div>
                )}

                {sections && sections.length > 0 ? (
                  <div className="space-y-4 max-h-[420px] overflow-y-auto pr-1">
                    {sections.map((sec, i) => (
                      <div key={i} className="bg-slate-50 dark:bg-slate-800/60 rounded-lg p-3">
                        <h5 className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2 uppercase tracking-wider">
                          {sec.title}
                        </h5>
                        {sec.rows.length === 0 ? (
                          <p className="text-xs text-slate-400 py-2">No data for this period.</p>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full text-xs">
                              <thead className="text-left text-slate-400">
                                <tr>
                                  {sec.columns.map(c => (
                                    <th key={c} className="px-2 py-1 font-medium whitespace-nowrap">{c}</th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                {sec.rows.slice(0, 50).map((row, ri) => (
                                  <tr key={ri} className="hover:bg-slate-100 dark:hover:bg-slate-700/30">
                                    {sec.columns.map(c => {
                                      const v = row?.[c];
                                      const display = v == null
                                        ? '—'
                                        : typeof v === 'number'
                                        ? v.toLocaleString()
                                        : typeof v === 'object'
                                        ? JSON.stringify(v)
                                        : String(v);
                                      return (
                                        <td key={c} className="px-2 py-1.5 text-slate-700 dark:text-slate-200 whitespace-nowrap">
                                          {display}
                                        </td>
                                      );
                                    })}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                            {sec.rows.length > 50 && (
                              <p className="text-[10px] text-slate-400 mt-1">
                                Showing 50 of {sec.rows.length} rows. Download for full data.
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : summaryEntries.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4 text-center">{emptyMessage}</p>
                ) : null}
              </div>
            )}
          </div>
        </div>
      )}
    </ModalSystem>
  );
};

export default ReportViewModal;
