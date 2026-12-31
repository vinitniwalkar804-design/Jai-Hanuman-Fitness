import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { HttpError } from './errorHandler.js';
import { UserModel, type UserRole } from '../models/user.model.js';
import { AccessTokenVerificationError, verifyAccessToken } from '../utils/tokens.js';

const BEARER_PATTERN = /^Bearer\s+(.+)$/i;

function extractBearerToken(req: Request): string | undefined {
  const header = req.get('authorization');

  if (!header) {
    return undefined;
  }

  return BEARER_PATTERN.exec(header)?.[1]?.trim() || undefined;
}

/**
 * Validates the access token and reloads the user from the database on every request.
 *
 * Authorization decisions always use the stored role and `isActive` flag, never a role supplied
 * by the client or trusted blindly from a token body.
 */
export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  const token = extractBearerToken(req);

  if (!token) {
    next(new HttpError(401, 'Authentication is required.', 'AUTH_REQUIRED'));
    return;
  }

  let payload;

  try {
    payload = verifyAccessToken(token);
  } catch (error) {
    if (error instanceof AccessTokenVerificationError) {
      next(new HttpError(401, error.message, error.code));
      return;
    }
    next(error);
    return;
  }

  const user = await UserModel.findById(payload.sub);

  if (!user) {
    next(new HttpError(401, 'The access token is invalid.', 'TOKEN_INVALID'));
    return;
  }

  if (!user.isActive) {
    next(new HttpError(403, 'This account is disabled.', 'ACCOUNT_DISABLED'));
    return;
  }

  if (user.passwordChangedAt && payload.iat * 1_000 + 1_000 < user.passwordChangedAt.getTime()) {
    next(new HttpError(401, 'The access token is no longer valid.', 'TOKEN_INVALID'));
    return;
  }

  req.authUser = user;
  req.auth = { userId: user._id.toString(), role: user.role };
  next();
}

/**
 * Deny-by-default role gate. Must be used after `authenticate`.
 *
 * Branch-level trainer scoping is intentionally not implemented here yet: the trainer's
 * `TrainerProfile.branches` assignment will be enforced by a dedicated branch-scope middleware
 * when branch-scoped resources are introduced.
 */
export function authorize(...allowedRoles: UserRole[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.authUser) {
      next(new HttpError(401, 'Authentication is required.', 'AUTH_REQUIRED'));
      return;
    }

    if (allowedRoles.length === 0 || !allowedRoles.includes(req.authUser.role)) {
      next(new HttpError(403, 'You do not have permission to access this resource.', 'FORBIDDEN'));
      return;
    }

    next();
  };
}
