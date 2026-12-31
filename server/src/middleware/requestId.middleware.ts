import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

/**
 * Ensures every request has a bounded, log-safe correlation ID.
 *
 * A caller-supplied X-Request-Id is accepted only when it matches the expected character set and
 * length. Otherwise a server-side ID is generated. The value is echoed to the client for support
 * correlation and attached to the request for audit records.
 */
export const requestId: RequestHandler = (req, res, next) => {
  const supplied = req.get('x-request-id');
  const id = supplied && REQUEST_ID_PATTERN.test(supplied) ? supplied : randomUUID();

  req.requestId = id;
  res.setHeader('X-Request-Id', id);
  next();
};
