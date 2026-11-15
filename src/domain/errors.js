// Error codes shared by every layer (ARCHITECTURE 5). Data only, no I/O.
export const ERROR_CODES = Object.freeze({
  INVALID_INPUT: "INVALID_INPUT",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  POLICY_BLOCKED: "POLICY_BLOCKED",
  CONFLICT: "CONFLICT",
  PENDING_WRITE: "PENDING_WRITE",
  RATE_LIMITED: "RATE_LIMITED",
  UPSTREAM_UNAVAILABLE: "UPSTREAM_UNAVAILABLE",
  STORAGE_NOT_READY: "STORAGE_NOT_READY",
  INTERNAL: "INTERNAL",
});

const STATUS = Object.freeze({
  INVALID_INPUT: 400,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  POLICY_BLOCKED: 422,
  CONFLICT: 409,
  PENDING_WRITE: 502,
  RATE_LIMITED: 429,
  UPSTREAM_UNAVAILABLE: 503,
  STORAGE_NOT_READY: 503,
  INTERNAL: 500,
});

export class AppError extends Error {
  /** @param {string} code one of ERROR_CODES @param {object} [details] safe, non-personal */
  constructor(code, details = {}) {
    super(code);
    this.name = "AppError";
    this.code = ERROR_CODES[code] ? code : ERROR_CODES.INTERNAL;
    this.status = STATUS[this.code];
    this.details = details;
  }
}

export const isAppError = (e) => e instanceof AppError;
