-- Migration 656: Procurement Reports Registry
-- Backs /erp/procurement/reports (ProcurementReportsModule.tsx).
-- Mimics hk_reports (migration 316) and ops_reports (migration 642) — a registry
-- of report definitions with run metadata and a `summary` JSONB column storing
-- headline live procurement metrics computed at each run.

CREATE TABLE IF NOT EXISTS public.proc_reports (
  id          TEXT PRIMARY KEY,
  property_id UUID,
  category    TEXT NOT NULL CHECK (category IN ('operational','spend','supplier','compliance')),
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  frequency   TEXT NOT NULL DEFAULT 'Daily',
  format      TEXT NOT NULL DEFAULT 'PDF' CHECK (format IN ('PDF','Excel','CSV')),
  status      TEXT NOT NULL DEFAULT 'Ready' CHECK (status IN ('Ready','Scheduled','Generating','Failed')),
  last_run    TIMESTAMPTZ,
  summary     JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_proc_reports_category ON public.proc_reports(category);
CREATE INDEX IF NOT EXISTS idx_proc_reports_status   ON public.proc_reports(status);

CREATE OR REPLACE FUNCTION public.proc_reports_set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_proc_reports_updated_at ON public.proc_reports;
CREATE TRIGGER trg_proc_reports_updated_at
  BEFORE UPDATE ON public.proc_reports
  FOR EACH ROW EXECUTE FUNCTION public.proc_reports_set_updated_at();

ALTER TABLE public.proc_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS proc_reports_auth ON public.proc_reports;
CREATE POLICY proc_reports_auth ON public.proc_reports
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.proc_reports TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.proc_reports TO service_role;

INSERT INTO public.proc_reports (id, category, name, description, frequency, format, status) VALUES
  -- Operational Reports (5)
  ('proc-open-pr',               'operational', 'Open PR Report',              'All open and pending purchase requisitions across properties and departments.', 'Daily 06:00',  'Excel', 'Ready'),
  ('proc-pending-approval',      'operational', 'Pending Approval Report',     'Requisitions, purchase orders, and contracts currently awaiting approval.',      'Daily 07:00',  'PDF',   'Ready'),
  ('proc-open-po',               'operational', 'Open PO Report',              'Active purchase orders approved or sent to suppliers and not yet closed.',       'Daily 08:00',  'Excel', 'Ready'),
  ('proc-late-po',               'operational', 'Late PO Report',              'Purchase orders past their required delivery date.',                             'Daily 08:30',  'PDF',   'Ready'),
  ('proc-pending-delivery',      'operational', 'Pending Delivery Report',     'Expected and in-transit deliveries awaiting goods receipt.',                     'Daily 09:00',  'Excel', 'Ready'),
  -- Spend & Budget Reports (4)
  ('proc-total-spend',           'spend',       'Procurement Spend Summary',   'Total, monthly, and annual procurement spend across all categories.',            '1st of month', 'Excel', 'Ready'),
  ('proc-budget-utilization',    'spend',       'Budget Utilization Report',   'Budgeted vs. committed and actual spend by department and category.',            'Monday 08:00', 'Excel', 'Ready'),
  ('proc-cost-savings',          'spend',       'Cost Savings & Avoidance',    'Negotiation, competitive bidding, and contract savings achieved.',               '1st of month', 'PDF',   'Ready'),
  ('proc-emergency-purchase',    'spend',       'Emergency Purchase Report',   'Urgent and emergency requisitions raised outside standard lead times.',          'Daily 17:00',  'PDF',   'Scheduled'),
  -- Supplier & Sourcing Reports (4)
  ('proc-supplier-performance',  'supplier',    'Supplier Performance Report', 'Overall supplier evaluation scores, quality, and on-time delivery rates.',       '1st of month', 'Excel', 'Ready'),
  ('proc-supplier-concentration','supplier',    'Supplier Concentration',      'Spend share per supplier and single-source dependency risk.',                    '1st of month', 'PDF',   'Ready'),
  ('proc-rfq-activity',          'supplier',    'RFQ & Sourcing Activity',     'Open, issued, and awarded RFQs and competitive bidding cycle status.',           'Monday 09:00', 'Excel', 'Ready'),
  ('proc-supplier-risk',         'supplier',    'Supplier Risk & Compliance',  'High and critical risk suppliers requiring mitigation or review.',               'Monday 10:00', 'PDF',   'Scheduled'),
  -- Contracts & Compliance Reports (3)
  ('proc-contract-expiry',       'compliance',  'Contract Expiry Report',      'Active contracts expiring within the next 90 days.',                             'Monday 08:30', 'PDF',   'Ready'),
  ('proc-three-way-match',       'compliance',  'Three-Way Match & Receiving', 'Delivery receipt vs. PO reconciliation and receiving discrepancies.',            'Daily 16:00',  'Excel', 'Ready'),
  ('proc-demand-forecast',       'compliance',  'Demand Forecast Alignment',   'Department demand forecasts vs. active requisition coverage.',                   '1st of month', 'CSV',   'Scheduled')
ON CONFLICT (id) DO NOTHING;
