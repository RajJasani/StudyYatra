import type { ApiErrorCode, ApiErrorResponse } from "@studyyatra/shared";
import { hasZodFastifySchemaValidationErrors } from "fastify-type-provider-zod";
import { ZodError } from "zod";

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ApiErrorCode;
  public readonly details?: unknown;

  constructor(statusCode: number, code: ApiErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Resource not found", details?: unknown) {
    super(404, "NOT_FOUND", message, details);
    this.name = "NotFoundError";
  }
}

export class ValidationError extends AppError {
  constructor(message = "Request validation failed", details?: unknown) {
    super(400, "VALIDATION_ERROR", message, details);
    this.name = "ValidationError";
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(message = "Service dependency unavailable", details?: unknown) {
    super(503, "SERVICE_UNAVAILABLE", message, details);
    this.name = "ServiceUnavailableError";
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Authentication required", details?: unknown) {
    super(401, "UNAUTHORIZED", message, details);
    this.name = "UnauthorizedError";
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "Access denied", code: ApiErrorCode = "FORBIDDEN", details?: unknown) {
    super(403, code, message, details);
    this.name = "ForbiddenError";
  }
}

export class ConflictError extends AppError {
  constructor(message = "Resource already exists", details?: unknown) {
    super(409, "CONFLICT", message, details);
    this.name = "ConflictError";
  }
}

export class RateLimitedError extends AppError {
  public readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number, message = "Too many requests. Please try again later.") {
    super(429, "RATE_LIMITED", message, { retryAfterSeconds });
    this.name = "RateLimitedError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class AccountLockedError extends AppError {
  public readonly retryAfterSeconds: number;

  constructor(
    retryAfterSeconds: number,
    message = "Account temporarily locked due to failed login attempts.",
  ) {
    super(423, "ACCOUNT_LOCKED", message, { retryAfterSeconds });
    this.name = "AccountLockedError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function buildErrorBody(
  code: ApiErrorCode,
  message: string,
  requestId: string,
  details?: unknown,
): ApiErrorResponse {
  return {
    error: {
      code,
      message,
      requestId,
      ...(details !== undefined ? { details } : {}),
    },
  };
}

export function mapErrorToResponse(
  error: unknown,
  requestId: string,
  isProduction: boolean,
): { statusCode: number; body: ApiErrorResponse } {
  if (error instanceof AppError) {
    return {
      statusCode: error.statusCode,
      body: buildErrorBody(error.code, error.message, requestId, error.details),
    };
  }

  if (hasZodFastifySchemaValidationErrors(error)) {
    const details = error.validation.map((issue) => ({
      path: issue.instancePath,
      message: issue.message ?? "Invalid value",
    }));
    return {
      statusCode: 400,
      body: buildErrorBody("VALIDATION_ERROR", "Request validation failed", requestId, details),
    };
  }

  if (error instanceof ZodError) {
    const details = error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    }));
    return {
      statusCode: 400,
      body: buildErrorBody("VALIDATION_ERROR", "Request validation failed", requestId, details),
    };
  }

  if (
    typeof error === "object" &&
    error !== null &&
    "validation" in error &&
    Array.isArray((error as { validation?: unknown }).validation)
  ) {
    return {
      statusCode: 400,
      body: buildErrorBody(
        "VALIDATION_ERROR",
        "Request validation failed",
        requestId,
        (error as { validation: unknown[] }).validation,
      ),
    };
  }

  const message =
    !isProduction && error instanceof Error
      ? error.message
      : "An unexpected internal error occurred";

  return {
    statusCode: 500,
    body: buildErrorBody("INTERNAL_SERVER_ERROR", message, requestId),
  };
}
