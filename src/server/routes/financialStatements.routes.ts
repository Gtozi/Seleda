import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { hasSupabaseAdminConfig, supabaseAdmin } from '../supabaseAdmin';

const router = Router();

function dbNotConfigured(res: any) {
  return res.status(503).json({ error: 'Database not configured' });
}

function acctCode(a: any): string {
  return String(a.code || a.account_code || '');
}

function acctName(a: any): string {
  return String(a.name || a.account_name || '');
}

function acctType(a: any): string {
  return String(a.category || a.account_type || '');
}

async function loadAccountsAndBalances(opts: { periodStart?: string; periodEnd?: string; asOfDate?: string }) {
  const { data: accounts, error: accountsError } = await supabaseAdmin!
    .from('chart_of_accounts')
    .select('*')
    .order('code');
  if (accountsError) return { error: accountsError.message };

  let journalQuery = supabaseAdmin!
    .from('journal_lines')
    .select('*, journal_entries!inner(date)');

  if (opts.periodStart && opts.periodEnd) {
    journalQuery = journalQuery.gte('journal_entries.date', opts.periodStart).lte('journal_entries.date', opts.periodEnd);
  } else if (opts.asOfDate) {
    journalQuery = journalQuery.lte('journal_entries.date', opts.asOfDate);
  }

  const { data: journalLines, error: journalError } = await journalQuery;
  if (journalError) return { error: journalError.message };

  const balances: Record<string, { debit: number; credit: number }> = {};
  (journalLines || []).forEach((line: any) => {
    const key = line.account_code || line.account_id;
    if (!key) return;
    if (!balances[key]) balances[key] = { debit: 0, credit: 0 };
    balances[key].debit += Number(line.debit) || 0;
    balances[key].credit += Number(line.credit) || 0;
  });

  const getBalance = (a: any) => balances[acctCode(a)] || balances[a.id] || { debit: 0, credit: 0 };
  return { accounts: accounts || [], getBalance };
}

// ── Profit & Loss Statement ───────────────────────────────────────
router.get('/profit-loss', authenticate, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return dbNotConfigured(res);
  const { periodStart, periodEnd } = req.query as Record<string, string>;

  if (!periodStart || !periodEnd) {
    return res.status(400).json({ error: 'periodStart and periodEnd are required' });
  }

  const loaded = await loadAccountsAndBalances({ periodStart, periodEnd });
  if ('error' in loaded) return res.status(500).json({ error: loaded.error });
  const { accounts, getBalance } = loaded;

  const revenueAccounts = accounts.filter((a: any) => acctType(a) === 'Revenue');
  const expenseAccounts = accounts.filter((a: any) => acctType(a) === 'Expense');

  const totalRevenue = revenueAccounts.reduce((sum, a) => {
    const b = getBalance(a);
    return sum + (b.credit - b.debit);
  }, 0);

  const totalExpenses = expenseAccounts.reduce((sum, a) => {
    const b = getBalance(a);
    return sum + (b.debit - b.credit);
  }, 0);

  const grossProfit = totalRevenue - totalExpenses;

  return res.json({
    period: { period_start: periodStart, period_end: periodEnd },
    revenue: revenueAccounts.map((a: any) => {
      const b = getBalance(a);
      return {
        account_id: a.id || acctCode(a),
        account_code: acctCode(a),
        account_name: acctName(a),
        amount: b.credit - b.debit,
      };
    }),
    expenses: expenseAccounts.map((a: any) => {
      const b = getBalance(a);
      return {
        account_id: a.id || acctCode(a),
        account_code: acctCode(a),
        account_name: acctName(a),
        amount: b.debit - b.credit,
      };
    }),
    summary: {
      total_revenue: totalRevenue,
      total_expenses: totalExpenses,
      gross_profit: grossProfit,
      net_profit: grossProfit,
    },
  });
});

// ── Balance Sheet ─────────────────────────────────────────────────
router.get('/balance-sheet', authenticate, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return dbNotConfigured(res);
  const { asOfDate } = req.query as Record<string, string>;

  if (!asOfDate) {
    return res.status(400).json({ error: 'asOfDate is required' });
  }

  const loaded = await loadAccountsAndBalances({ asOfDate });
  if ('error' in loaded) return res.status(500).json({ error: loaded.error });
  const { accounts, getBalance } = loaded;

  const assetAccounts = accounts.filter((a: any) => acctType(a) === 'Asset');
  const liabilityAccounts = accounts.filter((a: any) => acctType(a) === 'Liability');
  const equityAccounts = accounts.filter((a: any) => acctType(a) === 'Equity');

  const totalAssets = assetAccounts.reduce((sum, a) => {
    const b = getBalance(a);
    return sum + (b.debit - b.credit);
  }, 0);

  const totalLiabilities = liabilityAccounts.reduce((sum, a) => {
    const b = getBalance(a);
    return sum + (b.credit - b.debit);
  }, 0);

  const totalEquity = equityAccounts.reduce((sum, a) => {
    const b = getBalance(a);
    return sum + (b.credit - b.debit);
  }, 0);

  const isBalanced = Math.abs(totalAssets - (totalLiabilities + totalEquity)) < 0.01;

  return res.json({
    as_of_date: asOfDate,
    assets: assetAccounts.map((a: any) => {
      const b = getBalance(a);
      return {
        account_id: a.id || acctCode(a),
        account_code: acctCode(a),
        account_name: acctName(a),
        amount: b.debit - b.credit,
      };
    }),
    liabilities: liabilityAccounts.map((a: any) => {
      const b = getBalance(a);
      return {
        account_id: a.id || acctCode(a),
        account_code: acctCode(a),
        account_name: acctName(a),
        amount: b.credit - b.debit,
      };
    }),
    equity: equityAccounts.map((a: any) => {
      const b = getBalance(a);
      return {
        account_id: a.id || acctCode(a),
        account_code: acctCode(a),
        account_name: acctName(a),
        amount: b.credit - b.debit,
      };
    }),
    summary: {
      total_assets: totalAssets,
      total_liabilities: totalLiabilities,
      total_equity: totalEquity,
      is_balanced: isBalanced,
      difference: totalAssets - (totalLiabilities + totalEquity),
    },
  });
});

// ── Cash Flow Statement (Indirect Method) ──────────────────────────
router.get('/cash-flow', authenticate, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return dbNotConfigured(res);
  const { periodStart, periodEnd } = req.query as Record<string, string>;

  if (!periodStart || !periodEnd) {
    return res.status(400).json({ error: 'periodStart and periodEnd are required' });
  }

  const loaded = await loadAccountsAndBalances({ periodStart, periodEnd });
  if ('error' in loaded) return res.status(500).json({ error: loaded.error });
  const { accounts, getBalance } = loaded;

  const getNetBalance = (a: any, normalDebit: boolean) => {
    const b = getBalance(a);
    return normalDebit ? b.debit - b.credit : b.credit - b.debit;
  };

  const revenueAccounts = accounts.filter((a: any) => acctType(a) === 'Revenue');
  const expenseAccounts = accounts.filter((a: any) => acctType(a) === 'Expense');
  const assetAccounts = accounts.filter((a: any) => acctType(a) === 'Asset');
  const liabilityAccounts = accounts.filter((a: any) => acctType(a) === 'Liability');
  const equityAccounts = accounts.filter((a: any) => acctType(a) === 'Equity');

  const netProfit = revenueAccounts.reduce((s, a) => s + getNetBalance(a, false), 0)
    - expenseAccounts.reduce((s, a) => s + getNetBalance(a, true), 0);

  const currentAssetChanges = assetAccounts
    .filter((a: any) => {
      const code = acctCode(a).toLowerCase();
      const name = acctName(a).toLowerCase();
      return !code.includes('cash') && !code.includes('bank') && !name.includes('cash') && !name.includes('bank');
    })
    .map((a: any) => ({
      account_id: a.id || acctCode(a),
      account_code: acctCode(a),
      account_name: acctName(a),
      amount: -getNetBalance(a, true),
    }));

  const currentLiabilityChanges = liabilityAccounts.map((a: any) => ({
    account_id: a.id || acctCode(a),
    account_code: acctCode(a),
    account_name: acctName(a),
    amount: getNetBalance(a, false),
  }));

  const operatingTotal = netProfit
    + currentAssetChanges.reduce((s, a) => s + a.amount, 0)
    + currentLiabilityChanges.reduce((s, a) => s + a.amount, 0);

  const investingActivities = assetAccounts
    .filter((a: any) => {
      const text = `${acctCode(a)} ${acctName(a)}`.toLowerCase();
      return text.includes('fixed') || text.includes('asset') || text.includes('equipment');
    })
    .map((a: any) => ({
      account_id: a.id || acctCode(a),
      account_code: acctCode(a),
      account_name: acctName(a),
      amount: -getNetBalance(a, true),
    }));

  const investingTotal = investingActivities.reduce((s, a) => s + a.amount, 0);

  const financingActivities = [
    ...equityAccounts.map((a: any) => ({
      account_id: a.id || acctCode(a),
      account_code: acctCode(a),
      account_name: acctName(a),
      amount: getNetBalance(a, false),
    })),
    ...liabilityAccounts
      .filter((a: any) => {
        const text = `${acctCode(a)} ${acctName(a)}`.toLowerCase();
        return text.includes('long') || text.includes('loan') || text.includes('note');
      })
      .map((a: any) => ({
        account_id: a.id || acctCode(a),
        account_code: acctCode(a),
        account_name: acctName(a),
        amount: getNetBalance(a, false),
      })),
  ];

  const financingTotal = financingActivities.reduce((s, a) => s + a.amount, 0);

  const cashAccounts = assetAccounts.filter((a: any) => {
    const text = `${acctCode(a)} ${acctName(a)}`.toLowerCase();
    return text.includes('cash') || text.includes('bank');
  });
  const netCashChange = cashAccounts.reduce((s, a) => s + getNetBalance(a, true), 0);

  return res.json({
    period: { period_start: periodStart, period_end: periodEnd },
    operating_activities: {
      net_profit: netProfit,
      working_capital_changes: [...currentAssetChanges, ...currentLiabilityChanges],
      total: operatingTotal,
    },
    investing_activities: {
      items: investingActivities,
      total: investingTotal,
    },
    financing_activities: {
      items: financingActivities,
      total: financingTotal,
    },
    summary: {
      net_cash_change: netCashChange,
      operating_total: operatingTotal,
      investing_total: investingTotal,
      financing_total: financingTotal,
    },
  });
});

export default router;
