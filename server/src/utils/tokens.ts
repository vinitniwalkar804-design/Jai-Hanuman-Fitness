import { createHash, randomBytes } from 'node:crypto';
import jwt, { type JwtPayload, type SignOptions } from 'jsonwebtoken';
import { env } from '../config/env.js';
import { USER_ROLES, type UserRole } from '../models/user.model.js';
import { parseDurationSeconds } from './duration.js';

export const ACCESS_TOKEN_TYPE = 'access';

export interface AccessTokenPayload extends JwtPayload {
  sub: string;
  role: UserRole;
  tokenType: typeof ACCESS_TOKEN_TYPE;
  iat: number;
  exp: number;
}

export class AccessTokenVerificationError extends Error {
  constructor(readonly code: 'TOKEN_EXPIRED' | 'TOKEN_INVALID') {
    super(
      code === 'TOKEN_EXPIRED' ? 'The access token has expired.' : 'The access token is invalid.',
    );
    this.name = 'AccessTokenVerificationError';
  }
}

/** Creates a cryptographically secure opaque token (refresh token or reset token). */
export function createOpaqueToken(byteLength = 48): string {
  return randomBytes(byteLength).toString('base64url');
}

/** SHA-256 digest used to store opaque tokens without keeping the raw value. */
export function hashOpaqueToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function getAccessTokenTtlSeconds(): number {
  return parseDurationSeconds(env.JWT_EXPIRES_IN);
}

export function getRefreshTokenTtlMs(): number {
  return parseDurationSeconds(env.JWT_REFRESH_EXPIRES_IN) * 1_000;
}

export function signAccessToken(userId: string, role: UserRole): string {
  const options: SignOptions = {
    algorithm: 'HS256',
    subject: userId,
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
    expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn'],
  };

  return jwt.sign({ role, tokenType: ACCESS_TOKEN_TYPE }, env.JWT_SECRET, options);
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  let decoded: string | JwtPayload;

  try {
    decoded = jwt.verify(token, env.JWT_SECRET, {
      algorithms: ['HS256'],
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
    });
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      throw new AccessTokenVerificationError('TOKEN_EXPIRED');
    }
    throw new AccessTokenVerificationError('TOKEN_INVALID');
  }

  if (
    typeof decoded === 'string' ||
    typeof decoded.sub !== 'string' ||
    decoded.sub.length === 0 ||
    decoded.tokenType !== ACCESS_TOKEN_TYPE ||
    typeof decoded.role !== 'string' ||
    !USER_ROLES.includes(decoded.role as UserRole) ||
    typeof decoded.iat !== 'number' ||
    typeof decoded.exp !== 'number'
  ) {
    throw new AccessTokenVerificationError('TOKEN_INVALID');
  }

  return decoded as AccessTokenPayload;
}
