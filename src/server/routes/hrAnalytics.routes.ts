/**
 * HR Reports & Analytics API (property-scoped)
 * ──────────────────────────────────────────────────────────────────────────
 * DB-backed catalog for HR, Attendance, Payroll, Performance, and Executive
 * reports. Mounted at /api/hr-portal/analytics.
 */

import { Router } from 'express';
import { authenticate, requirePermission } from '../middleware/auth';
import { hasSupabaseAdminConfig, supabaseAdmin } from '../supabaseAdmin';
import { cacheService } from '../services/cacheService';

const router = Router();

function dbNotConfigured(res: any) {
  return res.status(503).json({ error: 'Database not configured' });
}

const CACHE_PREFIX = 'hr-analytics:';

// ── Statistics ─────────────────────────────────────────────────────────────
router.get('/statistics/:propertyId', authenticate, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return dbNotConfigured(res);
  const { propertyId } = req.params;

  const cacheKey = `${CACHE_PREFIX}stats:${propertyId}`;
  const cached = cacheService.get(cacheKey);
  if (cached) return res.json(cached);

  const { data, error } = await supabaseAdmin.from('hr_reports').select('*').eq('property_id', propertyId);
  if (error) return res.status(500).json({ error: error.message });

  const reports = data || [];
  const today = new Date().toISOString().slice(0, 10);
  const totalReports = reports.length;
  const generatedToday = reports.filter((r) => r.last_generated === today).length;
  const scheduledReports = reports.filter((r) => r.is_scheduled).length;
  const dashboards = reports.filter((r) => (r.format || '').toLowerCase().includes('dashboard')).length;

  const stats = { totalReports, generatedToday, scheduledReports, dashboards };
  cacheService.set(cacheKey, stats, 60 * 1000);
  return res.json(stats);
});

// ── All reports ────────────────────────────────────────────────────────────
router.get('/all/:propertyId', authenticate, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return dbNotConfigured(res);
  const { propertyId } = req.params;
  const { data, error } = await supabaseAdmin.from('hr_reports')
    .select('*').eq('property_id', propertyId).order('report_type', { ascending: true }).order('name', { ascending: true });
  if (error) return res.status(500).json({ error: error.message });
  return res.json({ reports: data || [] });
});

// ── Generate live report data ──────────────────────────────────────────────
router.get('/data/:id', authenticate, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return dbNotConfigured(res);
  const { data: report, error } = await supabaseAdmin.from('hr_reports').select('*').eq('id', req.params.id).maybeSingle();
  if (error) return res.status(500).json({ error: error.message });
  if (!report) return res.status(404).json({ error: 'Report not found' });

  const propertyId = report.property_id;
  const type = String(report.report_type || 'hr');
  try {
    if (type === 'attendance') {
      const [{ data: att }, { data: leaves }] = await Promise.all([
        supabaseAdmin.from('staff_attendance').select('employee_name, department, attendance_date, status, hours_worked, overtime_hours').eq('property_id', propertyId).order('attendance_date', { ascending: false }).limit(100),
        supabaseAdmin.from('hr_leave_requests').select('employee_name, leave_type, start_date, end_date, days, status').eq('property_id', propertyId).order('start_date', { ascending: false }).limit(100),
      ]);
      return res.json({
        sections: [
          {
            title: 'Attendance Records',
            columns: ['Employee', 'Department', 'Date', 'Status', 'Hours', 'Overtime'],
            rows: (att || []).map((a: any) => ({
              Employee: a.employee_name || '—', Department: a.department || '—', Date: a.attendance_date || '—',
              Status: a.status || '—', Hours: a.hours_worked ?? 0, Overtime: a.overtime_hours ?? 0,
            })),
          },
          {
            title: 'Leave Requests',
            columns: ['Employee', 'Type', 'From', 'To', 'Days', 'Status'],
            rows: (leaves || []).map((l: any) => ({
              Employee: l.employee_name || '—', Type: l.leave_type || '—', From: l.start_date || '—',
              To: l.end_date || '—', Days: l.days ?? 0, Status: l.status || '—',
            })),
          },
        ],
        summary: { attendanceRecords: (att || []).length, leaveRequests: (leaves || []).length },
      });
    }

    if (type === 'payroll') {
      const [{ data: runs }, { data: slips }] = await Promise.all([
        supabaseAdmin.from('payroll_runs').select('period, run_date, status, employee_count, total_gross, total_net').eq('property_id', propertyId).order('run_date', { ascending: false }).limit(50),
        supabaseAdmin.from('payslips').select('employee_name, department, period, gross_pay, deductions, net_pay, status').eq('property_id', propertyId).order('period', { ascending: false }).limit(100),
      ]);
      return res.json({
        sections: [
          {
            title: 'Payroll Runs',
            columns: ['Period', 'Run Date', 'Status', 'Employees', 'Total Gross', 'Total Net'],
            rows: (runs || []).map((r: any) => ({
              Period: r.period || '—', 'Run Date': r.run_date || '—', Status: r.status || '—',
              Employees: r.employee_count ?? 0, 'Total Gross': r.total_gross ?? 0, 'Total Net': r.total_net ?? 0,
            })),
          },
          {
            title: 'Payslips',
            columns: ['Employee', 'Department', 'Period', 'Gross', 'Deductions', 'Net Pay', 'Status'],
            rows: (slips || []).map((s: any) => ({
              Employee: s.employee_name || '—', Department: s.department || '—', Period: s.period || '—',
              Gross: s.gross_pay ?? 0, Deductions: s.deductions ?? 0, 'Net Pay': s.net_pay ?? 0, Status: s.status || '—',
            })),
          },
        ],
        summary: { payrollRuns: (runs || []).length, payslips: (slips || []).length },
      });
    }

    if (type === 'performance') {
      const [{ data: reviews }, { data: trainings }] = await Promise.all([
        supabaseAdmin.from('hr_performance_reviews').select('employee_name, department, review_period, overall_rating, status').eq('property_id', propertyId).order('created_at', { ascending: false }).limit(100),
        supabaseAdmin.from('hr_training_sessions').select('title, category, session_date, trainer, status, enrolled_count').eq('property_id', propertyId).order('session_date', { ascending: false }).limit(100),
      ]);
      return res.json({
        sections: [
          {
            title: 'Performance Reviews',
            columns: ['Employee', 'Department', 'Period', 'Rating', 'Status'],
            rows: (reviews || []).map((r: any) => ({
              Employee: r.employee_name || '—', Department: r.department || '—', Period: r.review_period || '—',
              Rating: r.overall_rating ?? '—', Status: r.status || '—',
            })),
          },
          {
            title: 'Training Sessions',
            columns: ['Title', 'Category', 'Date', 'Trainer', 'Enrolled', 'Status'],
            rows: (trainings || []).map((t: any) => ({
              Title: t.title || '—', Category: t.category || '—', Date: t.session_date || '—',
              Trainer: t.trainer || '—', Enrolled: t.enrolled_count ?? 0, Status: t.status || '—',
            })),
          },
        ],
        summary: { reviews: (reviews || []).length, trainings: (trainings || []).length },
      });
    }

    // Default ('hr' | 'executive'): Employee Directory & Department Summary
    const { data: emps } = await supabaseAdmin.from('employees')
      .select('employee_id, name, department, position, employment_type, status, hire_date')
      .eq('property_id', propertyId).order('name').limit(200);
    const byDept = new Map<string, number>();
    for (const e of emps || []) byDept.set(e.department || 'Unassigned', (byDept.get(e.department || 'Unassigned') || 0) + 1);
    return res.json({
      sections: [
        {
          title: 'Headcount by Department',
          columns: ['Department', 'Employees'],
          rows: [...byDept.entries()].map(([Department, Employees]) => ({ Department, Employees })),
        },
        {
          title: 'Employee Roster',
          columns: ['ID', 'Name', 'Department', 'Position', 'Type', 'Status', 'Hire Date'],
          rows: (emps || []).map((e: any) => ({
            ID: e.employee_id || '—', Name: e.name || '—', Department: e.department || '—',
            Position: e.position || '—', Type: e.employment_type || '—', Status: e.status || '—',
            'Hire Date': e.hire_date || '—',
          })),
        },
      ],
      summary: { totalEmployees: (emps || []).length, departments: byDept.size },
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to generate HR report data' });
  }
});

// ── Reports by type ────────────────────────────────────────────────────────
router.get('/:reportType/:propertyId', authenticate, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return dbNotConfigured(res);
  const { reportType, propertyId } = req.params;
  const { data, error } = await supabaseAdmin.from('hr_reports')
    .select('*').eq('property_id', propertyId).eq('report_type', reportType).order('name', { ascending: true });
  if (error) return res.status(500).json({ error: error.message });
  return res.json({ reports: data || [] });
});

// ── Run a single report (stamps last_generated) ────────────────────────────
router.post('/:id/run', authenticate, async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return dbNotConfigured(res);
  const today = new Date().toISOString().slice(0, 10);
  const { data, error } = await supabaseAdmin.from('hr_reports')
    .update({ last_generated: today, updated_at: new Date().toISOString() })
    .eq('id', req.params.id).select().maybeSingle();
  if (error) return res.status(500).json({ error: error.message });
  if (!data) return res.status(404).json({ error: 'Report not found' });
  cacheService.invalidatePattern(`^${CACHE_PREFIX.replace(':', '\\:')}`);
  return res.json(data);
});

router.post('/', authenticate, requirePermission('hr:write'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return dbNotConfigured(res);
  const { propertyId, reportType, reportId, name, description, category, lastGenerated, generatedBy, format, fileUrl, isScheduled } = req.body || {};
  if (!propertyId || !reportType || !reportId || !name) return res.status(400).json({ error: 'propertyId, reportType, reportId and name are required' });

  const { data, error } = await supabaseAdmin.from('hr_reports').insert({
    property_id: propertyId, report_type: reportType, report_id: reportId, name,
    description: description || null, category: category || null,
    last_generated: lastGenerated || null, generated_by: generatedBy || null,
    format: format || null, file_url: fileUrl || null,
    is_scheduled: isScheduled !== undefined ? !!isScheduled : false,
  }).select().single();
  if (error) return res.status(500).json({ error: error.message });
  cacheService.invalidatePattern(`^${CACHE_PREFIX.replace(':', '\\:')}`);
  return res.status(201).json(data);
});

router.put('/:id', authenticate, requirePermission('hr:write'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return dbNotConfigured(res);
  const { reportId, name, description, category, lastGenerated, generatedBy, format, fileUrl, isScheduled } = req.body || {};
  const patch: any = { updated_at: new Date().toISOString() };
  if (reportId !== undefined) patch.report_id = reportId;
  if (name !== undefined) patch.name = name;
  if (description !== undefined) patch.description = description;
  if (category !== undefined) patch.category = category;
  if (lastGenerated !== undefined) patch.last_generated = lastGenerated;
  if (generatedBy !== undefined) patch.generated_by = generatedBy;
  if (format !== undefined) patch.format = format;
  if (fileUrl !== undefined) patch.file_url = fileUrl;
  if (isScheduled !== undefined) patch.is_scheduled = !!isScheduled;

  const { data, error } = await supabaseAdmin.from('hr_reports').update(patch).eq('id', req.params.id).select().single();
  if (error) return res.status(500).json({ error: error.message });
  cacheService.invalidatePattern(`^${CACHE_PREFIX.replace(':', '\\:')}`);
  return res.json(data);
});

router.delete('/:id', authenticate, requirePermission('hr:write'), async (req, res) => {
  if (!hasSupabaseAdminConfig || !supabaseAdmin) return dbNotConfigured(res);
  const { error } = await supabaseAdmin.from('hr_reports').delete().eq('id', req.params.id);
  if (error) return res.status(500).json({ error: error.message });
  cacheService.invalidatePattern(`^${CACHE_PREFIX.replace(':', '\\:')}`);
  return res.json({ success: true });
});

export default router;
