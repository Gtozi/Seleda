import React from 'react';
import { 
  FileText, 
  Search, 
  Filter, 
  Plus, 
  MoreVertical, 
  CheckCircle, 
  Clock, 
  XCircle, 
  ChevronRight,
  Download,
  Eye,
  Paperclip,
  Building2,
  DollarSign
} from 'lucide-react';

import { useERP } from '../../../context/ERPContext';
import { DataTable, Column } from '../../Shared/DataTable';

// ── Null-safety helpers (context/API rows must not crash render) ──────────
const asArray = (v: any): any[] => {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') {
    for (const k of ['data', 'items', 'records', 'rows', 'results', 'expenses', 'requests']) {
      if (Array.isArray(v[k])) return v[k];
    }
  }
  return [];
};

const asObject = (v: any): Record<string, any> =>
  v && typeof v === 'object' && !Array.isArray(v) ? v : {};

const toText = (v: any): string => (v == null ? '' : typeof v === 'object' ? '' : String(v));

const num = (v: any): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};

const EXPENSE_STATUSES = ['Under Review', 'Approved', 'Paid', 'Rejected', 'Pending'] as const;

const normalizeExpense = (e: any, i: number) => {
  const o = asObject(e);
  const status = toText(o.status ?? o.Status);
  return {
    ...o,
    id: toText(o.id ?? o.expense_id ?? o.expenseId) || `expense-${i}`,
    date: toText(o.date ?? o.request_date ?? o.requestDate ?? o.created_at),
    subcategory: toText(o.subcategory ?? o.category ?? o.expense_category),
    category: toText(o.category ?? o.expense_category),
    department: toText(o.department ?? o.dept),
    description: toText(o.description ?? o.justification ?? o.notes),
    amount: num(o.amount ?? o.total ?? o.value),
    approver: toText(o.approver ?? o.approved_by ?? o.requested_by),
    status: (EXPENSE_STATUSES as readonly string[]).includes(status) ? status : 'Under Review',
    isGrn: !!(o.isGrn ?? o.is_grn ?? o.grn),
    grnId: toText(o.grnId ?? o.grn_id ?? o.grn),
    supplierName: toText(o.supplierName ?? o.supplier_name ?? o.vendor),
  };
};

const ExpenseRegistry = () => {
  const { expenseRequests: expenses, formatAmount } = useERP();
  const rows = asArray(expenses).map(normalizeExpense);

  const statusColors = {
    'Under Review': 'bg-amber-50 text-amber-600 border-amber-100',
    'Approved': 'bg-indigo-50 text-indigo-600 border-indigo-100',
    'Paid': 'bg-emerald-50 text-emerald-600 border-emerald-100',
    'Rejected': 'bg-rose-50 text-rose-600 border-rose-100',
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
         <div>
            <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-tight">Financial Expense Registry</h3>
            <p className="text-[10px] text-slate-400 font-bold uppercase mt-1">Audit log of all departmental expenditures</p>
         </div>
      </div>
      <DataTable
        columns={[
          {
            key: 'id', label: 'Expense ID / Date',
            render: (exp: any) => (
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-black text-indigo-600 font-mono tracking-tighter">{exp.id}</span>
                  {exp.isGrn && (
                    <span className="bg-emerald-55 text-emerald-600 dark:bg-emerald-950/30 dark:text-emerald-450 px-1 py-0.2 rounded text-[7px] font-black uppercase tracking-widest border border-emerald-100 dark:border-emerald-900">GRN</span>
                  )}
                </div>
                <span className="text-[9px] font-bold text-slate-400 uppercase">{exp.date}</span>
              </div>
            ),
          },
          {
            key: 'subcategory', label: 'Category / Use-case',
            render: (exp: any) => (
              <div className="flex items-center gap-3">
                <div className={`w-8 h-8 rounded-full flex items-center justify-center ${exp.isGrn ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600' : 'bg-slate-100 dark:bg-slate-800 text-slate-400'}`}>
                  {exp.isGrn ? <FileText size={14} /> : <Building2 size={14} />}
                </div>
                <div className="flex flex-col">
                  <span className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-tight">{exp.isGrn ? `${exp.subcategory} (${exp.grnId})` : exp.subcategory}</span>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-tighter block">{exp.isGrn ? `Supplier: ${exp.supplierName}` : `${exp.category} • ${exp.department}`}</span>
                  {exp.isGrn && (
                    <span className="text-[9px] font-medium text-slate-400 dark:text-slate-500 italic block mt-1 bg-slate-50 dark:bg-slate-950/25 px-2 py-0.5 rounded border border-slate-100 dark:border-slate-800 max-w">{exp.description}</span>
                  )}
                </div>
              </div>
            ),
          },
          {
            key: 'amount', label: 'Value', align: 'center' as const,
            render: (exp: any) => <span className="text-xs font-black text-slate-900 dark:text-white font-mono">{formatAmount(exp.amount)}</span>,
          },
          {
            key: 'approver', label: 'Approval Workflow', align: 'center' as const,
            render: (exp: any) => (
              <div className="flex flex-col items-center">
                <span className="text-[9px] font-black text-slate-900 dark:text-white uppercase tracking-tight">{exp.approver}</span>
                <div className="flex items-center gap-1 mt-1">
                  <div className="w-1 h-1 rounded-full bg-emerald-500" />
                  <div className="w-1 h-1 rounded-full bg-emerald-500" />
                  <div className={`w-1 h-1 rounded-full ${exp.status === 'Paid' ? 'bg-emerald-500' : 'bg-slate-200 dark:bg-slate-700'}`} />
                </div>
              </div>
            ),
          },
          {
            key: 'status', label: 'Status', align: 'center' as const,
            render: (exp: any) => (
              <span className={`px-2 py-0.5 rounded-lg border text-[8px] font-black uppercase tracking-widest ${statusColors[exp.status as keyof typeof statusColors] || 'bg-slate-50 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'}`}>{exp.status}</span>
            ),
          },
          {
            key: 'actions', label: 'Actions', align: 'right' as const, sortable: false,
            render: (exp: any) => (
              <div className="flex justify-end gap-2">
                <button className="p-1.5 text-slate-400 hover:text-indigo-600 transition"><Eye size={14} /></button>
                <button className="p-1.5 text-slate-400 hover:text-slate-900 dark:hover:text-white transition"><Download size={14} /></button>
                <button className="p-1.5 text-slate-400 hover:text-slate-900 dark:hover:text-white transition"><MoreVertical size={14} /></button>
              </div>
            ),
          },
        ] as Column<any>[]}
        data={rows}
        rowKey={(exp, i) => exp.id || `expense-row-${i}`}
        sortable
        filterable
        filterPlaceholder="Search expense ID or dept..."
        filterKeys={['id', 'subcategory', 'category', 'department', 'status', 'approver']}
        containerClassName="rounded-[32px]"
      />
    </div>
  );
};

export default ExpenseRegistry;
