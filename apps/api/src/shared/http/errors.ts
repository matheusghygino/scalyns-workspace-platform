export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message = code,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export function badRequest(message = "bad_request") {
  return new ApiError(400, "bad_request", message);
}

export function unauthorized(message = "unauthorized") {
  return new ApiError(401, "unauthorized", message);
}

export function forbidden(message = "forbidden") {
  return new ApiError(403, "forbidden", message);
}

export function notFound(message = "not_found") {
  return new ApiError(404, "not_found", message);
}

export function conflict(message = "conflict") {
  return new ApiError(409, "conflict", message);
}

export function payloadTooLarge(message = "payload_too_large") {
  return new ApiError(413, "payload_too_large", message);
}

export function tooManyRequests(message = "too_many_requests") {
  return new ApiError(429, "too_many_requests", message);
}
