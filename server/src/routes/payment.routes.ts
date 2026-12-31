import type { Response } from 'express';
import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validateBody, validateParams } from '../middleware/validate.middleware.js';
import {
  adminListPayments,
  createPaymentOrder,
  getMyPayment,
  getPaymentConfig,
  getReconciliationReport,
  listMyPayments,
  runReconciliation,
  verifyPayment,
} from '../services/payment.service.js';
import { serializePayment, serializePayments } from '../serializers/payment.serializer.js';
import {
  createOrderSchema,
  paymentIdParamSchema,
  verifyPaymentSchema,
} from '../validators/payment.validator.js';
import { getRequestMeta } from '../utils/request.js';

export const paymentRouter = Router();

function fail(res: Response, status: number, code: string, message: string) {
  return res.status(status).json({ success: false, error: { code, message } });
}

function messageOf(err: unknown) {
  return err instanceof Error ? err.message : '';
}

paymentRouter.post(
  '/orders',
  authenticate,
  validateBody(createOrderSchema),
  async (req, res, next) => {
    try {
      const header = req.headers['idempotency-key'];
      const idempotencyKey = Array.isArray(header) ? header[0] : header;
      if (!idempotencyKey) {
        return fail(res, 400, 'IDEMPOTENCY_KEY_REQUIRED', 'Idempotency-Key header required');
      }
      const body = req.body as { subscriptionId: string };
      const payment = await createPaymentOrder(
        req.auth!.userId,
        req.auth!.role,
        body.subscriptionId,
        idempotencyKey,
        getRequestMeta(req),
      );
      res.status(201).json({ success: true, data: serializePayment(payment) });
    } catch (err) {
      const message = messageOf(err);
      if (message === 'PAYMENT_NOT_CONFIGURED') {
        return fail(res, 503, message, 'Payment provider not configured');
      }
      if (message === 'PAYMENT_PROVIDER_ERROR' || message === 'PAYMENT_PROVIDER_INVALID_RESPONSE') {
        return fail(res, 502, 'PAYMENT_PROVIDER_ERROR', 'Payment provider error');
      }
      if (message === 'SUBSCRIPTION_NOT_PAYABLE') {
        return fail(res, 400, message, 'Subscription not payable');
      }
      if (message === 'MEMBER_NOT_ACTIVE') {
        return fail(res, 403, message, 'Member account is not active');
      }
      if (message === 'PAYMENT_ALREADY_OPEN') {
        return fail(res, 409, message, 'Payment already in progress for this subscription');
      }
      if (message === 'PAYMENT_IDEMPOTENT_REPLAY') {
        return fail(res, 409, message, 'This idempotency key was already used');
      }
      if (message === 'SUBSCRIPTION_PENDING') {
        return fail(res, 409, message, 'Subscription already pending payment');
      }
      if (message === 'SUBSCRIPTION_NOT_FOUND' || message === 'MEMBER_PROFILE_NOT_FOUND') {
        return fail(res, 404, message, 'Subscription or member profile not found');
      }
      if (message === 'FORBIDDEN') {
        return fail(res, 403, 'FORBIDDEN', 'You cannot pay for this subscription');
      }
      if (message === 'INVALID_INPUT') {
        return fail(res, 400, 'INVALID_INPUT', 'Invalid request');
      }
      next(err);
    }
  },
);

paymentRouter.post(
  '/verify',
  authenticate,
  validateBody(verifyPaymentSchema),
  async (req, res, next) => {
    try {
      const body = req.body as {
        razorpay_order_id: string;
        razorpay_payment_id: string;
        razorpay_signature: string;
      };
      const payment = await verifyPayment(
        req.auth!.userId,
        req.auth!.role,
        body,
        getRequestMeta(req),
      );
      res.json({ success: true, data: serializePayment(payment) });
    } catch (err) {
      const message = messageOf(err);
      if (message === 'PAYMENT_SIGNATURE_INVALID') {
        return fail(res, 400, message, 'Invalid payment signature');
      }
      if (message === 'PAYMENT_NOT_CONFIGURED') {
        return fail(res, 503, message, 'Payment provider not configured');
      }
      if (message === 'PAYMENT_MISMATCH' || message === 'PAYMENT_NOT_CAPTURED') {
        return fail(res, 400, 'PAYMENT_MISMATCH', 'Payment does not match this order');
      }
      if (message === 'PAYMENT_ALREADY_USED') {
        return fail(res, 409, message, 'This payment is already linked to another order');
      }
      if (message === 'PAYMENT_ALREADY_PROCESSED') {
        return fail(res, 409, message, 'Payment already processed');
      }
      if (message === 'PAYMENT_NOT_FOUND' || message === 'MEMBER_PROFILE_NOT_FOUND') {
        return fail(res, 404, message, 'Payment or member profile not found');
      }
      if (message === 'FORBIDDEN') {
        return fail(res, 403, 'FORBIDDEN', 'You cannot verify this payment');
      }
      next(err);
    }
  },
);

paymentRouter.get('/config', authenticate, (_req, res) => {
  res.json({ success: true, data: getPaymentConfig() });
});

paymentRouter.get('/me', authenticate, async (req, res, next) => {
  try {
    const items = await listMyPayments(req.auth!.userId);
    res.json({ success: true, data: { items: serializePayments(items) } });
  } catch (err) {
    next(err);
  }
});

paymentRouter.get('/reconciliation', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const rawLimit = req.query.limit ? Number(req.query.limit) : undefined;
    const report = await getReconciliationReport(
      typeof rawLimit === 'number' && Number.isFinite(rawLimit) ? rawLimit : undefined,
    );
    res.json({
      success: true,
      data: {
        ...report,
        flagged: serializePayments(report.flagged),
        driftedCaptured: serializePayments(report.driftedCaptured),
      },
    });
  } catch (err) {
    next(err);
  }
});

paymentRouter.post(
  '/reconciliation/run',
  authenticate,
  authorize('admin'),
  async (req, res, next) => {
    try {
      const summary = await runReconciliation(
        req.auth!.userId,
        req.auth!.role,
        getRequestMeta(req),
      );
      res.json({ success: true, data: summary });
    } catch (err) {
      next(err);
    }
  },
);

paymentRouter.get(
  '/:id',
  authenticate,
  validateParams(paymentIdParamSchema),
  async (req, res, next) => {
    try {
      const params = req.validatedParams as { id: string };
      const p = await getMyPayment(req.auth!.userId, params.id);
      res.json({ success: true, data: serializePayment(p) });
    } catch (err) {
      const message = messageOf(err);
      if (message === 'PAYMENT_NOT_FOUND') {
        return fail(res, 404, message, 'Payment not found');
      }
      next(err);
    }
  },
);

paymentRouter.get('/', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const result = await adminListPayments({
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      memberId: typeof req.query.memberId === 'string' ? req.query.memberId : undefined,
      page: req.query.page ? Number(req.query.page) : undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
    });
    res.json({
      success: true,
      data: { items: serializePayments(result.items), pagination: result.pagination },
    });
  } catch (err) {
    next(err);
  }
});
