import { createHash } from 'node:crypto';
import type { Request } from 'express';

export interface RequestMeta {
  ipHash?: string;
  userAgent?: string;
  requestId?: string;
}

/** Hashes the client IP so security metadata does not store raw PII. */
export function hashIp(ip: string | undefined): string | undefined {
  if (!ip || ip.length === 0) {
    return undefined;
  }

  return createHash('sha256').update(ip).digest('hex');
}

export function getRequestMeta(req: Request): RequestMeta {
  const userAgent =
    typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined;

  return {
    ipHash: hashIp(req.ip),
    userAgent: userAgent?.slice(0, 512),
    requestId: req.requestId?.slice(0, 128),
  };
}
