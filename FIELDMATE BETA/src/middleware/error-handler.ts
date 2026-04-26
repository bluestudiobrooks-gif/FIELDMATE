// ============================================================
// FIELDMATE BETA 1 — Global Error Handler Middleware
// Catches Prisma, Zod, and operational errors uniformly
// ============================================================

import { Request, Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';

// ============================================================
// APPLICATION ERROR CLASS
// ============================================================

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly isOperational: boolean;
  public readonly code: string;

  constructor(
    message: string,
    statusCode: number = 500,
    code: string = 'INTERNAL_ERROR',
    isOperational: boolean = true
  ) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = isOperational;
    Object.setPrototypeOf(this, AppError.prototype);
  }

  // Factory methods for common errors
  static badRequest(message: string, code = 'BAD_REQUEST') {
    return new AppError(message, 400, code);
  }

  static unauthorized(message = 'Authentication required.') {
    return new AppError(message, 401, 'UNAUTHORIZED');
  }

  static forbidden(message = 'Access denied.') {
    return new AppError(message, 403, 'FORBIDDEN');
  }

  static notFound(entity: string) {
    return new AppError(`${entity} not found.`, 404, 'NOT_FOUND');
  }

  static conflict(message: string) {
    return new AppError(message, 409, 'CONFLICT');
  }

  static limitReached(message: string) {
    return new AppError(message, 422, 'LIMIT_REACHED');
  }

  static internal(message = 'An unexpected error occurred.') {
    return new AppError(message, 500, 'INTERNAL_ERROR', false);
  }
}

// ============================================================
// ERROR RESPONSE INTERFACE
// ============================================================

interface ErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: Record<string, string[]> | string;
    timestamp: string;
  };
}

// ============================================================
// PRISMA ERROR MAPPER
// ============================================================

function handlePrismaError(error: Prisma.PrismaClientKnownRequestError): ErrorResponse {
  const timestamp = new Date().toISOString();

  switch (error.code) {
    case 'P2002': {
      // Unique constraint violation
      const target = (error.meta?.target as string[])?.join(', ') || 'field';
      return {
        success: false,
        error: {
          code: 'DUPLICATE_ENTRY',
          message: `A record with this ${target} already exists.`,
          timestamp,
        },
      };
    }
    case 'P2003':
      // Foreign key constraint
      return {
        success: false,
        error: {
          code: 'REFERENCE_ERROR',
          message: 'Referenced record does not exist.',
          details: String(error.meta?.field_name || ''),
          timestamp,
        },
      };
    case 'P2025':
      // Record not found
      return {
        success: false,
        error: {
          code: 'NOT_FOUND',
          message: 'The requested record was not found.',
          timestamp,
        },
      };
    default:
      return {
        success: false,
        error: {
          code: `PRISMA_${error.code}`,
          message: 'A database error occurred.',
          timestamp,
        },
      };
  }
}

// ============================================================
// ZOD VALIDATION ERROR MAPPER
// ============================================================

function handleZodError(error: ZodError): ErrorResponse {
  const fieldErrors: Record<string, string[]> = {};

  for (const issue of error.issues) {
    const path = issue.path.join('.') || '_root';
    if (!fieldErrors[path]) fieldErrors[path] = [];
    fieldErrors[path].push(issue.message);
  }

  return {
    success: false,
    error: {
      code: 'VALIDATION_ERROR',
      message: 'Request validation failed.',
      details: fieldErrors,
      timestamp: new Date().toISOString(),
    },
  };
}

// ============================================================
// GLOBAL ERROR HANDLER
// Must be registered LAST in Express middleware chain
// ============================================================

export function globalErrorHandler(
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  // Log all errors
  if (process.env.NODE_ENV !== 'test') {
    console.error(
      `[Error] ${new Date().toISOString()} | ${err.constructor.name}: ${err.message}`
    );
    if (!(err instanceof AppError) && !(err instanceof ZodError)) {
      console.error(err.stack);
    }
  }

  // --- AppError (our own) ---
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        timestamp: new Date().toISOString(),
      },
    } as ErrorResponse);
    return;
  }

  // --- Zod validation error ---
  if (err instanceof ZodError) {
    res.status(400).json(handleZodError(err));
    return;
  }

  // --- Prisma known request error ---
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    const mapped = handlePrismaError(err);
    const statusCode =
      err.code === 'P2002' ? 409 :
      err.code === 'P2025' ? 404 :
      err.code === 'P2003' ? 400 : 500;
    res.status(statusCode).json(mapped);
    return;
  }

  // --- Prisma validation error ---
  if (err instanceof Prisma.PrismaClientValidationError) {
    res.status(400).json({
      success: false,
      error: {
        code: 'PRISMA_VALIDATION',
        message: 'Invalid data provided to database operation.',
        timestamp: new Date().toISOString(),
      },
    } as ErrorResponse);
    return;
  }

  // --- Unknown / unhandled errors ---
  const isProd = process.env.NODE_ENV === 'production';
  res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_ERROR',
      message: isProd ? 'An unexpected error occurred.' : err.message,
      timestamp: new Date().toISOString(),
    },
  } as ErrorResponse);
}

// ============================================================
// ASYNC ROUTE WRAPPER
// Catches async errors and forwards to globalErrorHandler
// ============================================================

type AsyncHandler = (req: Request, res: Response, next: NextFunction) => Promise<any>;

export function asyncHandler(fn: AsyncHandler) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
