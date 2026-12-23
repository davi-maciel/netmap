/**
 * An error that is safe to show to API callers
 */
export class ApiError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export const invalid = (message) => new ApiError(400, "INVALID_INPUT", message);
