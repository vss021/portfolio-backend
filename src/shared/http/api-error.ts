/**
 * Stable, machine-readable error codes. Clients branch on `code`, never on
 * `message` (messages are for humans and may change).
 */
export const ERROR_CODES = {
  VALIDATION_FAILED: 400,
  BAD_REQUEST: 400,
  UNAUTHENTICATED: 401,
  INVALID_PORTFOLIO_KEY: 401,
  FORBIDDEN: 403,
  ORIGIN_NOT_ALLOWED: 403,
  TENANT_READ_ONLY: 403,
  NOT_FOUND: 404,
  INVITATION_INVALID: 404,
  CONFLICT: 409,
  INVITATION_EXPIRED: 410,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  METHOD_NOT_ALLOWED: 405,
  ACCOUNT_LOCKED: 423,
  RATE_LIMITED: 429,
  INTERNAL: 500,
  STORAGE_UNAVAILABLE: 502,
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;

export interface FieldError {
  field: string;
  message: string;
}

/**
 * An expected ("operational") failure. Anything thrown that is NOT an ApiError
 * is treated as a bug: logged with its stack and returned as a generic 500.
 */
export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: ErrorCode;
  readonly isOperational: boolean;
  readonly errors: FieldError[] | undefined;

  constructor(
    code: ErrorCode,
    message: string,
    options: { errors?: FieldError[]; isOperational?: boolean } = {},
  ) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.statusCode = ERROR_CODES[code];
    this.errors = options.errors;
    this.isOperational = options.isOperational ?? true;
  }

  static validation(message: string, errors?: FieldError[]): ApiError {
    return new ApiError("VALIDATION_FAILED", message, errors ? { errors } : {});
  }
  static badRequest(message = "Bad request."): ApiError {
    return new ApiError("BAD_REQUEST", message);
  }
  static unauthenticated(message = "Authentication required. Please log in."): ApiError {
    return new ApiError("UNAUTHENTICATED", message);
  }
  static forbidden(message = "You do not have permission to perform this action."): ApiError {
    return new ApiError("FORBIDDEN", message);
  }
  /** Also used for records owned by another tenant: never confirm existence. */
  static notFound(resource = "Resource"): ApiError {
    return new ApiError("NOT_FOUND", `${resource} not found.`);
  }
  static conflict(message: string): ApiError {
    return new ApiError("CONFLICT", message);
  }
  static internal(message: string): ApiError {
    return new ApiError("INTERNAL", message, { isOperational: false });
  }
}
