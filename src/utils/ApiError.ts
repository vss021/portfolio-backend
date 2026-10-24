export interface FieldError {
  field: string;
  message: string;
}

/**
 * Expected ("operational") error. Anything thrown that is NOT an ApiError is
 * treated as a bug: logged with its stack and returned to the client as a
 * generic 500 so internals never leak.
 */
export class ApiError extends Error {
  public readonly statusCode: number;
  public readonly isOperational: boolean;
  public readonly errors?: FieldError[];

  constructor(message: string, statusCode = 500, errors?: FieldError[], isOperational = true) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.isOperational = isOperational;
    if (errors) this.errors = errors;
    Error.captureStackTrace?.(this, this.constructor);
  }

  static badRequest(message = "Bad request.", errors?: FieldError[]) {
    return new ApiError(message, 400, errors);
  }
  static unauthorized(message = "Authentication required. Please log in.") {
    return new ApiError(message, 401);
  }
  static forbidden(message = "You do not have permission to perform this action.") {
    return new ApiError(message, 403);
  }
  static notFound(resource = "Resource") {
    return new ApiError(`${resource} not found.`, 404);
  }
  static conflict(message: string) {
    return new ApiError(message, 409);
  }
}
