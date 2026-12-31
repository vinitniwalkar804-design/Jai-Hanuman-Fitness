import type { Response } from 'express';
import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validateBody, validateParams } from '../middleware/validate.middleware.js';
import {
  adminActivateSubscription,
  adminCancelSubscription,
  adminGetSubscription,
  adminListExpiring,
  adminListSubscriptions,
  adminUpdateSubscription,
  cancelMySubscription,
  createSubscriptionRequest,
  getMyCurrentSubscription,
  listMySubscriptions,
  renewMySubscription,
} from '../services/subscription.service.js';
import {
  serializeSubscription,
  serializeSubscriptions,
} from '../serializers/subscription.serializer.js';
import {
  adminUpdateSubscriptionSchema,
  cancelSubscriptionSchema,
  createSubscriptionSchema,
  renewSubscriptionSchema,
  subscriptionIdParamSchema,
} from '../validators/subscription.validator.js';
import { getRequestMeta } from '../utils/request.js';

export const subscriptionRouter = Router();

function fail(res: Response, status: number, code: string, message: string) {
  return res.status(status).json({ success: false, error: { code, message } });
}

function messageOf(err: unknown) {
  return err instanceof Error ? err.message : '';
}

function memberError(res: Response, message: string) {
  if (message === 'SUBSCRIPTION_ALREADY_ACTIVE') {
    return fail(res, 409, message, 'You already have an active subscription');
  }
  if (message === 'SUBSCRIPTION_PENDING') {
    return fail(res, 409, message, 'You already have a pending payment subscription');
  }
  if (message === 'PLAN_NOT_AVAILABLE' || message === 'PLAN_NOT_FOUND') {
    return fail(res, 400, 'PLAN_NOT_AVAILABLE', 'Plan not available');
  }
  if (message === 'PLAN_NOT_FOR_BRANCH') {
    return fail(res, 400, message, 'Plan is not available at this branch');
  }
  if (message === 'BRANCH_NOT_AVAILABLE') {
    return fail(res, 400, message, 'Branch is not available');
  }
  if (message === 'MEMBER_NOT_ACTIVE') {
    return fail(res, 403, message, 'Member account is not active');
  }
  if (message === 'RENEWAL_NOT_ALLOWED') {
    return fail(res, 400, message, 'Renewal allowed only for expired subscriptions');
  }
  if (message === 'SUBSCRIPTION_NOT_CANCELLABLE') {
    return fail(res, 400, message, 'Subscription cannot be cancelled in current state');
  }
  if (message === 'MEMBER_PROFILE_NOT_FOUND' || message === 'SUBSCRIPTION_NOT_FOUND') {
    return fail(res, 404, message, 'Member or subscription not found');
  }
  if (message === 'INVALID_INPUT') {
    return fail(res, 400, 'INVALID_INPUT', 'Invalid request');
  }
  return null;
}

subscriptionRouter.get('/me', authenticate, async (req, res, next) => {
  try {
    const items = await listMySubscriptions(req.auth!.userId);
    res.json({ success: true, data: { items: serializeSubscriptions(items) } });
  } catch (err) {
    next(err);
  }
});

subscriptionRouter.get('/me/current', authenticate, async (req, res, next) => {
  try {
    const sub = await getMyCurrentSubscription(req.auth!.userId);
    res.json({ success: true, data: sub ? serializeSubscription(sub) : null });
  } catch (err) {
    next(err);
  }
});

subscriptionRouter.post(
  '/',
  authenticate,
  validateBody(createSubscriptionSchema),
  async (req, res, next) => {
    try {
      const body = req.body as {
        planId: string;
        branchId: string;
        idempotencyKey?: string;
      };
      const sub = await createSubscriptionRequest(
        req.auth!.userId,
        req.auth!.role,
        body,
        getRequestMeta(req),
      );
      res.status(201).json({ success: true, data: serializeSubscription(sub) });
    } catch (err) {
      const handled = memberError(res, messageOf(err));
      if (handled) return handled;
      next(err);
    }
  },
);

subscriptionRouter.post(
  '/:id/renew',
  authenticate,
  validateParams(subscriptionIdParamSchema),
  validateBody(renewSubscriptionSchema),
  async (req, res, next) => {
    try {
      const params = req.validatedParams as { id: string };
      const body = req.body as { idempotencyKey?: string };
      const sub = await renewMySubscription(
        req.auth!.userId,
        req.auth!.role,
        params.id,
        body.idempotencyKey,
        getRequestMeta(req),
      );
      res.status(201).json({ success: true, data: serializeSubscription(sub) });
    } catch (err) {
      const handled = memberError(res, messageOf(err));
      if (handled) return handled;
      next(err);
    }
  },
);

subscriptionRouter.post(
  '/:id/cancel',
  authenticate,
  validateParams(subscriptionIdParamSchema),
  validateBody(cancelSubscriptionSchema),
  async (req, res, next) => {
    try {
      const params = req.validatedParams as { id: string };
      const body = req.body as { reason?: string };
      const sub =
        req.auth!.role === 'admin'
          ? await adminCancelSubscription(
              params.id,
              req.auth!.userId,
              req.auth!.role,
              body.reason,
              getRequestMeta(req),
            )
          : await cancelMySubscription(
              req.auth!.userId,
              req.auth!.role,
              params.id,
              body.reason,
              getRequestMeta(req),
            );
      res.json({ success: true, data: serializeSubscription(sub) });
    } catch (err) {
      const handled = memberError(res, messageOf(err));
      if (handled) return handled;
      next(err);
    }
  },
);

subscriptionRouter.get('/', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const result = await adminListSubscriptions({
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      memberId: typeof req.query.memberId === 'string' ? req.query.memberId : undefined,
      branchId: typeof req.query.branchId === 'string' ? req.query.branchId : undefined,
      page: req.query.page ? Number(req.query.page) : undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
    });
    res.json({
      success: true,
      data: { items: serializeSubscriptions(result.items), pagination: result.pagination },
    });
  } catch (err) {
    next(err);
  }
});

subscriptionRouter.get('/expiring', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const days = req.query.days ? Number(req.query.days) : 7;
    const items = await adminListExpiring(days);
    res.json({ success: true, data: { items: serializeSubscriptions(items) } });
  } catch (err) {
    next(err);
  }
});

subscriptionRouter.get(
  '/:id',
  authenticate,
  authorize('admin'),
  validateParams(subscriptionIdParamSchema),
  async (req, res, next) => {
    try {
      const params = req.validatedParams as { id: string };
      const sub = await adminGetSubscription(params.id);
      res.json({ success: true, data: serializeSubscription(sub) });
    } catch (err) {
      const handled = memberError(res, messageOf(err));
      if (handled) return handled;
      next(err);
    }
  },
);

subscriptionRouter.patch(
  '/:id',
  authenticate,
  authorize('admin'),
  validateParams(subscriptionIdParamSchema),
  validateBody(adminUpdateSubscriptionSchema),
  async (req, res, next) => {
    try {
      const params = req.validatedParams as { id: string };
      const body = req.body as { status?: string; notes?: string; autoRenew?: boolean };
      const sub = await adminUpdateSubscription(
        params.id,
        req.auth!.userId,
        req.auth!.role,
        body,
        getRequestMeta(req),
      );
      res.json({ success: true, data: serializeSubscription(sub) });
    } catch (err) {
      const message = messageOf(err);
      if (message === 'STATUS_CHANGE_NOT_ALLOWED') {
        return fail(res, 400, message, 'Use the activate, cancel or pause endpoints');
      }
      const handled = memberError(res, message);
      if (handled) return handled;
      next(err);
    }
  },
);

subscriptionRouter.post(
  '/:id/activate',
  authenticate,
  authorize('admin'),
  validateParams(subscriptionIdParamSchema),
  async (req, res, next) => {
    try {
      const params = req.validatedParams as { id: string };
      const sub = await adminActivateSubscription(
        params.id,
        req.auth!.userId,
        req.auth!.role,
        getRequestMeta(req),
      );
      res.json({ success: true, data: serializeSubscription(sub) });
    } catch (err) {
      const message = messageOf(err);
      if (message === 'SUBSCRIPTION_NOT_ACTIVATABLE') {
        return fail(res, 400, message, 'Only pending payment subscriptions can be activated');
      }
      const handled = memberError(res, message);
      if (handled) return handled;
      next(err);
    }
  },
);
