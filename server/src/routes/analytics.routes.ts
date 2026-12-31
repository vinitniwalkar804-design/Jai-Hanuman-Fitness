import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validateQuery } from '../middleware/validate.middleware.js';
import { recordAuditEvent } from '../services/audit.service.js';
import {
  buildReportCsv,
  getAnalyticsOverview,
  getAttendanceAnalytics,
  getBranchComparison,
  getMembersAnalytics,
  getRevenueAnalytics,
  getSubscriptionsAnalytics,
  getTrainersAnalytics,
} from '../services/analytics.service.js';
import { getRequestMeta } from '../utils/request.js';
import {
  analyticsQuerySchema,
  type AnalyticsExportKind,
  type AnalyticsQuery,
} from '../validators/analytics.validator.js';

export const analyticsRouter = Router();

analyticsRouter.use(authenticate, authorize('admin'));

analyticsRouter.get('/overview', validateQuery(analyticsQuerySchema), async (req, res) => {
  const query = req.validatedQuery as AnalyticsQuery;
  res.json({ success: true, data: await getAnalyticsOverview(query) });
});

analyticsRouter.get('/members', validateQuery(analyticsQuerySchema), async (req, res) => {
  const query = req.validatedQuery as AnalyticsQuery;
  res.json({ success: true, data: await getMembersAnalytics(query) });
});

analyticsRouter.get('/subscriptions', validateQuery(analyticsQuerySchema), async (req, res) => {
  const query = req.validatedQuery as AnalyticsQuery;
  res.json({ success: true, data: await getSubscriptionsAnalytics(query) });
});

analyticsRouter.get('/revenue', validateQuery(analyticsQuerySchema), async (req, res) => {
  const query = req.validatedQuery as AnalyticsQuery;
  res.json({ success: true, data: await getRevenueAnalytics(query) });
});

analyticsRouter.get('/attendance', validateQuery(analyticsQuerySchema), async (req, res) => {
  const query = req.validatedQuery as AnalyticsQuery;
  res.json({ success: true, data: await getAttendanceAnalytics(query) });
});

analyticsRouter.get('/trainers', validateQuery(analyticsQuerySchema), async (req, res) => {
  const query = req.validatedQuery as AnalyticsQuery;
  res.json({ success: true, data: await getTrainersAnalytics(query) });
});

analyticsRouter.get('/branches', validateQuery(analyticsQuerySchema), async (req, res) => {
  const query = req.validatedQuery as AnalyticsQuery;
  res.json({ success: true, data: await getBranchComparison(query) });
});

type CsvHandlerOptions = {
  kind: AnalyticsExportKind;
  filename: string;
};

function registerCsvExport(path: string, options: CsvHandlerOptions) {
  analyticsRouter.get(path, validateQuery(analyticsQuerySchema), async (req, res) => {
    const query = req.validatedQuery as AnalyticsQuery;
    const report = await buildReportCsv(options.kind, query);

    await recordAuditEvent({
      action: 'report.exported',
      outcome: 'success',
      actorId: req.auth!.userId,
      actorRole: req.auth!.role,
      entityType: 'Report',
      meta: getRequestMeta(req),
      metadata: {
        kind: options.kind,
        preset: query.preset,
        from: query.from ?? null,
        to: query.to ?? null,
        branchId: query.branchId ?? null,
        rows: report.rowCount,
      },
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${options.filename}.csv"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(report.content);
  });
}

registerCsvExport('/reports/members.csv', {
  kind: 'members',
  filename: 'members-report',
});
registerCsvExport('/reports/subscriptions.csv', {
  kind: 'subscriptions',
  filename: 'subscriptions-report',
});
registerCsvExport('/reports/payments.csv', {
  kind: 'payments',
  filename: 'payments-report',
});
registerCsvExport('/reports/attendance.csv', {
  kind: 'attendance',
  filename: 'attendance-report',
});
registerCsvExport('/reports/trainers.csv', {
  kind: 'trainers',
  filename: 'trainers-report',
});
registerCsvExport('/reports/branches.csv', {
  kind: 'branches',
  filename: 'branches-report',
});
