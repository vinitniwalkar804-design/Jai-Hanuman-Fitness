import type { Request } from 'express';
import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { checkinRateLimiter, qrRateLimiter } from '../middleware/rateLimit.middleware.js';
import { validateBody, validateParams, validateQuery } from '../middleware/validate.middleware.js';
import {
  adminCheckOut,
  checkInByScan,
  checkInSelf,
  checkOutSelf,
  correctAttendance,
  getAttendanceDetail,
  getAttendanceStats,
  getMyCurrentAttendance,
  getMyStats,
  listAttendanceAdmin,
  listBranchToday,
  listMyAttendance,
  manualCheckIn,
} from '../services/attendance.service.js';
import { issueQrToken, revokeQrTokens, rotateQrToken } from '../services/qr.service.js';
import type { IssuedQrToken } from '../services/qr.service.js';
import { getRequestMeta } from '../utils/request.js';
import {
  adminAttendanceQuerySchema,
  attendanceAdminCheckOutSchema,
  attendanceCheckOutSchema,
  attendanceCorrectionSchema,
  attendanceIdParamsSchema,
  attendanceManualSchema,
  attendanceStatsQuerySchema,
  attendanceTokenSchema,
  branchTodayQuerySchema,
  myAttendanceQuerySchema,
  type AdminAttendanceQuery,
  type AttendanceAdminCheckOutInput,
  type AttendanceCheckOutInput,
  type AttendanceCorrectionInput,
  type AttendanceManualInput,
  type AttendanceStatsQuery,
  type AttendanceTokenInput,
  type BranchTodayQuery,
  type MyAttendanceQuery,
} from '../validators/attendance.validator.js';

export const attendanceRouter = Router();

function deviceInfo(req: Request): string | undefined {
  const agent = req.get('user-agent')?.trim();
  return agent ? agent.slice(0, 200) : undefined;
}

function serializeQr(qr: IssuedQrToken) {
  return {
    token: qr.token,
    expiresAt: qr.expiresAt.toISOString(),
    ttlSeconds: qr.ttlSeconds,
  };
}

// ---------------------------------------------------------------------------------------------
// Member QR + self-service attendance
// ---------------------------------------------------------------------------------------------

attendanceRouter.get('/qr', authenticate, authorize('member'), qrRateLimiter, async (req, res) => {
  const qr = await issueQrToken(req.auth!.userId, req.auth!.role, getRequestMeta(req));
  res.json({ success: true, data: { qr: serializeQr(qr) } });
});

attendanceRouter.post(
  '/qr/regenerate',
  authenticate,
  authorize('member'),
  qrRateLimiter,
  async (req, res) => {
    const qr = await rotateQrToken(req.auth!.userId, req.auth!.role, getRequestMeta(req));
    res.json({ success: true, data: { qr: serializeQr(qr) } });
  },
);

attendanceRouter.post(
  '/qr/revoke',
  authenticate,
  authorize('member'),
  qrRateLimiter,
  async (req, res) => {
    const result = await revokeQrTokens(req.auth!.userId, req.auth!.role, getRequestMeta(req));
    res.json({ success: true, data: result });
  },
);

attendanceRouter.get('/me/current', authenticate, authorize('member'), async (req, res) => {
  const current = await getMyCurrentAttendance(req.auth!.userId);
  res.json({ success: true, data: current });
});

attendanceRouter.get('/me/stats', authenticate, authorize('member'), async (req, res) => {
  const stats = await getMyStats(req.auth!.userId);
  res.json({ success: true, data: stats });
});

attendanceRouter.get(
  '/me',
  authenticate,
  authorize('member'),
  validateQuery(myAttendanceQuerySchema),
  async (req, res) => {
    const result = await listMyAttendance(
      req.auth!.userId,
      req.validatedQuery as MyAttendanceQuery,
    );
    res.json({ success: true, data: result });
  },
);

attendanceRouter.post(
  '/check-in',
  authenticate,
  authorize('member'),
  checkinRateLimiter,
  validateBody(attendanceTokenSchema),
  async (req, res) => {
    const attendance = await checkInSelf(
      req.auth!,
      (req.body as AttendanceTokenInput).token,
      getRequestMeta(req),
      deviceInfo(req),
    );
    res.status(201).json({ success: true, data: { attendance } });
  },
);

attendanceRouter.post(
  '/check-out',
  authenticate,
  authorize('member'),
  checkinRateLimiter,
  validateBody(attendanceCheckOutSchema),
  async (req, res) => {
    const attendance = await checkOutSelf(
      req.auth!,
      getRequestMeta(req),
      (req.body as AttendanceCheckOutInput).attendanceId,
    );
    res.json({ success: true, data: { attendance } });
  },
);

// ---------------------------------------------------------------------------------------------
// Staff scan, manual marking and administration
// ---------------------------------------------------------------------------------------------

attendanceRouter.post(
  '/scan',
  authenticate,
  authorize('admin', 'trainer'),
  checkinRateLimiter,
  validateBody(attendanceTokenSchema),
  async (req, res) => {
    const attendance = await checkInByScan(
      req.auth!,
      (req.body as AttendanceTokenInput).token,
      getRequestMeta(req),
      deviceInfo(req),
    );
    res.status(201).json({ success: true, data: { attendance } });
  },
);

attendanceRouter.post(
  '/manual',
  authenticate,
  authorize('admin', 'trainer'),
  checkinRateLimiter,
  validateBody(attendanceManualSchema),
  async (req, res) => {
    const attendance = await manualCheckIn(
      req.auth!,
      req.body as AttendanceManualInput,
      getRequestMeta(req),
    );
    res.status(201).json({ success: true, data: { attendance } });
  },
);

attendanceRouter.get(
  '/branch/today',
  authenticate,
  authorize('admin', 'trainer'),
  validateQuery(branchTodayQuerySchema),
  async (req, res) => {
    const result = await listBranchToday(req.auth!, req.validatedQuery as BranchTodayQuery);
    res.json({ success: true, data: result });
  },
);

attendanceRouter.get(
  '/stats',
  authenticate,
  authorize('admin', 'trainer'),
  validateQuery(attendanceStatsQuerySchema),
  async (req, res) => {
    const result = await getAttendanceStats(req.auth!, req.validatedQuery as AttendanceStatsQuery);
    res.json({ success: true, data: result });
  },
);

attendanceRouter.get(
  '/',
  authenticate,
  authorize('admin', 'trainer'),
  validateQuery(adminAttendanceQuerySchema),
  async (req, res) => {
    const result = await listAttendanceAdmin(req.auth!, req.validatedQuery as AdminAttendanceQuery);
    res.json({ success: true, data: result });
  },
);

attendanceRouter.get(
  '/:id',
  authenticate,
  authorize('admin', 'trainer'),
  validateParams(attendanceIdParamsSchema),
  async (req, res) => {
    const attendance = await getAttendanceDetail(
      req.auth!,
      (req.validatedParams as { id: string }).id,
    );
    res.json({ success: true, data: { attendance } });
  },
);

attendanceRouter.patch(
  '/:id/checkout',
  authenticate,
  authorize('admin', 'trainer'),
  validateParams(attendanceIdParamsSchema),
  validateBody(attendanceAdminCheckOutSchema),
  async (req, res) => {
    const attendance = await adminCheckOut(
      req.auth!,
      (req.validatedParams as { id: string }).id,
      (req.body as AttendanceAdminCheckOutInput).checkOutAt,
      getRequestMeta(req),
    );
    res.json({ success: true, data: { attendance } });
  },
);

attendanceRouter.patch(
  '/:id',
  authenticate,
  authorize('admin'),
  validateParams(attendanceIdParamsSchema),
  validateBody(attendanceCorrectionSchema),
  async (req, res) => {
    const attendance = await correctAttendance(
      req.auth!,
      (req.validatedParams as { id: string }).id,
      req.body as AttendanceCorrectionInput,
      getRequestMeta(req),
    );
    res.json({ success: true, data: { attendance } });
  },
);
