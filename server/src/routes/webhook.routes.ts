import express, { Router } from 'express';
import { env } from '../config/env.js';
import { webhookRateLimiter } from '../middleware/rateLimit.middleware.js';
import { handleRazorpayWebhook } from '../services/payment.service.js';
import { getRequestMeta } from '../utils/request.js';

export const webhookRouter = Router();

function headerValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

// Webhook deliveries are unauthenticated (HMAC is the authenticity check), so a per-IP rate limit
// bounds forged/replayed floods and `limit` bounds the body before it is ever buffered. Oversized
// bodies are rejected with 413 by the central error handler.
webhookRouter.post(
  '/razorpay',
  webhookRateLimiter,
  express.raw({ type: '*/*', limit: env.WEBHOOK_MAX_BODY_BYTES }),
  async (req, res, next) => {
    try {
      const signature = headerValue(req.headers['x-razorpay-signature']);
      const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from(String(req.body ?? ''));
      const result = await handleRazorpayWebhook(raw, signature, getRequestMeta(req));

      if (result.ok) {
        return res.status(200).json({ success: true });
      }
      if (result.reason === 'SIGNATURE_INVALID') {
        return res.status(400).json({
          success: false,
          error: { code: 'PAYMENT_SIGNATURE_INVALID', message: 'Invalid webhook signature' },
        });
      }
      if (result.reason === 'INVALID_PAYLOAD' || result.reason === 'ASSOCIATION_MISMATCH') {
        return res.status(400).json({
          success: false,
          error: { code: 'INVALID_WEBHOOK', message: 'Invalid webhook payload' },
        });
      }
      if (result.reason === 'EVENT_ID_REUSED') {
        return res.status(400).json({
          success: false,
          error: { code: 'INVALID_WEBHOOK', message: 'Webhook event ID was reused' },
        });
      }
      return res.status(500).json({
        success: false,
        error: { code: 'WEBHOOK_PROCESSING_ERROR', message: 'Webhook processing failed' },
      });
    } catch (err) {
      next(err);
    }
  },
);
