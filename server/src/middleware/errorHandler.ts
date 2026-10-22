import type { NextFunction, Request, Response } from 'express';

/**
 * Error type for expected, client-facing failures.
 * Unexpected errors are converted to a generic 500 by the error handler.
 */
export class HttpError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly code: string = 'INTERNAL_ERROR',
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export function notFound(req: Request, res: Response): void {
  res.status(404).json({
    success: false,
    error: {
      code: 'NOT_FOUND',
      message: `Route ${req.method} ${req.originalUrl} was not found`,
    },
  });
}

export function errorHandler(
  error: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const isHttpError = error instanceof HttpError;
  const statusCode = isHttpError ? error.statusCode : 500;
  const code = isHttpError ? error.code : 'INTERNAL_ERROR';
  const message = isHttpError ? error.message : 'An unexpected error occurred';

  if (!isHttpError) {
    console.error('[error] unhandled exception', error);
  }

  res.status(statusCode).json({
    success: false,
    error: { code, message },
  });
}
