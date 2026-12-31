import type { RequestHandler } from 'express';
import { HttpError } from './errorHandler.js';

const MAX_DEPTH = 20;
const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function assertSafe(value: unknown, depth: number): void {
  if (value === null || typeof value !== 'object') {
    return;
  }

  if (depth >= MAX_DEPTH) {
    throw new HttpError(400, 'The request contains unsupported nested data.', 'INVALID_REQUEST');
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      assertSafe(item, depth + 1);
    }
    return;
  }

  for (const key of Object.keys(value)) {
    if (BLOCKED_KEYS.has(key) || key.includes('$') || key.includes('.')) {
      throw new HttpError(400, 'The request contains unsupported fields.', 'INVALID_REQUEST');
    }

    assertSafe((value as Record<string, unknown>)[key], depth + 1);
  }
}

/**
 * Rejects Mongo-operator and prototype-pollution keys without mutating request data.
 *
 * Express 5 exposes query data through a getter, and blind sanitisation can change legitimate
 * payloads. Rejecting unsafe keys with a 400 keeps the accepted JSON and query contract explicit.
 */
export const sanitizeRequest: RequestHandler = (req, _res, next) => {
  try {
    assertSafe(req.body, 0);
    assertSafe(req.query, 0);
    assertSafe(req.params, 0);
    next();
  } catch (error) {
    next(error);
  }
};
