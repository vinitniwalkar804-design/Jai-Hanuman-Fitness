import type { RequestHandler } from 'express';
import { ZodError, type ZodType } from 'zod';
import { HttpError } from './errorHandler.js';

function validationError(error: ZodError, message: string): HttpError {
  return new HttpError(400, message, 'VALIDATION_ERROR', {
    issues: error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    })),
  });
}

/** Validates and replaces `req.body` with the parsed value. Unknown keys are rejected by strict schemas. */
export function validateBody<T>(schema: ZodType<T>): RequestHandler {
  return (req, _res, next) => {
    try {
      req.body = schema.parse(req.body ?? {});
      next();
    } catch (error) {
      next(
        error instanceof ZodError ? validationError(error, 'The request body is invalid.') : error,
      );
    }
  };
}

/** Validates query parameters and exposes the parsed result without mutating Express 5's read-only query. */
export function validateQuery<T>(schema: ZodType<T>): RequestHandler {
  return (req, _res, next) => {
    try {
      req.validatedQuery = schema.parse(req.query);
      next();
    } catch (error) {
      next(
        error instanceof ZodError
          ? validationError(error, 'The query parameters are invalid.')
          : error,
      );
    }
  };
}

/** Validates route parameters and exposes the parsed result on the request. */
export function validateParams<T>(schema: ZodType<T>): RequestHandler {
  return (req, _res, next) => {
    try {
      req.validatedParams = schema.parse(req.params);
      next();
    } catch (error) {
      next(
        error instanceof ZodError
          ? validationError(error, 'The route parameters are invalid.')
          : error,
      );
    }
  };
}
