import { Router, type CookieOptions, type Request, type Response } from 'express';
import { env } from '../config/env.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { HttpError } from '../middleware/errorHandler.js';
import { authRateLimiters } from '../middleware/rateLimit.middleware.js';
import { validateBody } from '../middleware/validate.middleware.js';
import { serializeUser } from '../serializers/user.serializer.js';
import {
  login,
  logout,
  logoutAll,
  refreshSession,
  register,
  requestPasswordReset,
  resendVerification,
  resetPassword,
  updateOwnProfile,
  verifyEmail,
} from '../services/auth.service.js';
import { getRequestMeta } from '../utils/request.js';
import { getAccessTokenTtlSeconds } from '../utils/tokens.js';
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resendVerificationSchema,
  resetPasswordSchema,
  updateProfileSchema,
  verifyEmailSchema,
  type ForgotPasswordBody,
  type LoginBody,
  type RegisterBody,
  type ResendVerificationBody,
  type ResetPasswordBody,
  type UpdateProfileBody,
  type VerifyEmailBody,
} from '../validators/auth.validator.js';

export const authRouter = Router();

function cookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    path: env.REFRESH_COOKIE_PATH,
    ...(env.COOKIE_DOMAIN.length > 0 ? { domain: env.COOKIE_DOMAIN } : {}),
  };
}

function setRefreshCookie(res: Response, token: string, expiresAt: Date): void {
  res.cookie(env.REFRESH_COOKIE_NAME, token, {
    ...cookieOptions(),
    maxAge: Math.max(0, expiresAt.getTime() - Date.now()),
  });
}

function clearRefreshCookie(res: Response): void {
  res.clearCookie(env.REFRESH_COOKIE_NAME, cookieOptions());
}

function readRefreshCookie(req: Request): string | undefined {
  const value = (req.cookies as Record<string, unknown> | undefined)?.[env.REFRESH_COOKIE_NAME];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

authRouter.post(
  '/register',
  authRateLimiters.registerIp,
  authRateLimiters.registerIdentity,
  validateBody(registerSchema),
  async (req, res) => {
    const body = req.body as RegisterBody;
    const result = await register(body, getRequestMeta(req));

    res.status(201).json({
      success: true,
      data: {
        user: serializeUser(result.user),
        emailVerificationSent: result.emailVerificationSent,
        ...(result.devCode ? { devCode: result.devCode } : {}),
        message: 'Check your email for the verification code.',
      },
    });
  },
);

authRouter.post(
  '/login',
  authRateLimiters.loginIp,
  authRateLimiters.loginIdentity,
  validateBody(loginSchema),
  async (req, res) => {
    const body = req.body as LoginBody;
    const session = await login(body.email, body.password, getRequestMeta(req));
    setRefreshCookie(res, session.refreshToken, session.refreshExpiresAt);

    res.status(200).json({
      success: true,
      data: {
        accessToken: session.accessToken,
        expiresIn: getAccessTokenTtlSeconds(),
        user: serializeUser(session.user),
      },
    });
  },
);

authRouter.post('/refresh', authRateLimiters.refreshIp, async (req, res) => {
  const session = await refreshSession(readRefreshCookie(req), getRequestMeta(req));
  setRefreshCookie(res, session.refreshToken, session.refreshExpiresAt);

  res.status(200).json({
    success: true,
    data: {
      accessToken: session.accessToken,
      expiresIn: getAccessTokenTtlSeconds(),
      user: serializeUser(session.user),
    },
  });
});

authRouter.post('/logout', authRateLimiters.refreshIp, async (req, res) => {
  await logout(readRefreshCookie(req), getRequestMeta(req));
  clearRefreshCookie(res);
  res.status(200).json({ success: true, data: { loggedOut: true } });
});

authRouter.post('/logout-all', authenticate, async (req, res) => {
  await logoutAll(req.auth!.userId, getRequestMeta(req), req.auth!.role);
  clearRefreshCookie(res);
  res.status(200).json({ success: true, data: { loggedOut: true } });
});

authRouter.get('/me', authenticate, (req, res) => {
  res.status(200).json({ success: true, data: { user: serializeUser(req.authUser!) } });
});

authRouter.patch('/me', authenticate, validateBody(updateProfileSchema), async (req, res) => {
  const body = req.body as UpdateProfileBody;
  const updated = await updateOwnProfile(req.authUser!, body);
  res.status(200).json({ success: true, data: { user: serializeUser(updated) } });
});

authRouter.post(
  '/verify-email',
  authRateLimiters.emailIp,
  authRateLimiters.emailIdentity,
  validateBody(verifyEmailSchema),
  async (req, res) => {
    const body = req.body as VerifyEmailBody;
    const user = await verifyEmail(body.email, body.code, getRequestMeta(req));
    res.status(200).json({
      success: true,
      data: {
        user: serializeUser(user),
        message: 'Email verified. You can now sign in.',
      },
    });
  },
);

authRouter.post(
  '/resend-verification',
  authRateLimiters.emailIp,
  authRateLimiters.emailIdentity,
  validateBody(resendVerificationSchema),
  async (req, res) => {
    const body = req.body as ResendVerificationBody;
    await resendVerification(body.email, getRequestMeta(req));
    res.status(202).json({
      success: true,
      data: { message: 'If the account needs verification, a new code has been sent.' },
    });
  },
);

authRouter.post(
  '/forgot-password',
  authRateLimiters.emailIp,
  authRateLimiters.emailIdentity,
  validateBody(forgotPasswordSchema),
  async (req, res) => {
    const body = req.body as ForgotPasswordBody;
    await requestPasswordReset(body.email, getRequestMeta(req));
    res.status(202).json({
      success: true,
      data: { message: 'If an account exists for that email, a reset link has been sent.' },
    });
  },
);

authRouter.post(
  '/reset-password',
  authRateLimiters.passwordResetIp,
  validateBody(resetPasswordSchema),
  async (req, res) => {
    const body = req.body as ResetPasswordBody;
    await resetPassword(body.token, body.password, getRequestMeta(req));
    res.status(200).json({
      success: true,
      data: { message: 'Your password has been reset. Sign in with the new password.' },
    });
  },
);

/**
 * Minimal privileged diagnostic endpoint. It exists to verify server-side role enforcement; it
 * exposes no business data and is not a substitute for a future admin API.
 */
authRouter.get('/admin/status', authenticate, authorize('admin'), (req, res) => {
  res.status(200).json({
    success: true,
    data: { userId: req.auth!.userId, role: req.auth!.role, authorized: true },
  });
});

authRouter.use((_req, _res, next) => {
  next(new HttpError(404, 'Authentication route not found.', 'NOT_FOUND'));
});
