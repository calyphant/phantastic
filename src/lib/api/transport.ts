/**
 * src/lib/api/transport.ts
 *
 * The low-level HTTP engine. Everything else is built on top of this.
 *
 * - Attaches Authorization, Content-Type, X-Request-ID headers automatically.
 * - Parses the global error shape { error, code, detail, request_id } from every
 *   non-2xx response.
 * - Returns a typed ApiResult<T> — never throws on HTTP errors, so callers always
 *   get a discriminated union they can switch on.
 * - Handles 204 No Content and streaming (blob) responses cleanly.
 */

import { PUBLIC_API_BASE_URL } from "$env/static/public";

// ─── Global Error Shape ──────────────────────────────────────────────────────
// Every non-2xx response from the backend follows this shape.
// See API ref §19 "Global Error Shape".

export type ApiErrorCode =
  | "NOT_FOUND"
  | "CONFLICT"
  | "SCHEMA_CONFLICT"
  | "FORBIDDEN"
  | "UNAUTHENTICATED"
  | "VALIDATION_ERROR"
  | "DATABASE_UNREACHABLE"
  | "MIGRATION_FAILED"
  | "TIER_LIMIT_EXCEEDED"
  | "BACKUP_FAILED"
  | "AI_PROVIDER_ERROR"
  | "RATE_LIMITED"
  | "INSUFFICIENT_PRIVILEGES"
  | "READ_ONLY_CONNECTION"
  | "HTTP_ERROR"
  | "INTERNAL_ERROR"
  | "NETWORK_ERROR"; // client-side: fetch itself failed

export type ValidationDetail = {
  field: string; // e.g. "body → columns → 0 → name"
  message: string;
  type: string;
};

export type ApiError = {
  /** Human-readable explanation from the server (or a client-generated fallback). */
  error: string;
  /** Machine-readable discriminator. */
  code: ApiErrorCode;
  /** Populated for VALIDATION_ERROR responses — field-level errors. */
  detail: ValidationDetail[] | null;
  /** Correlation ID from X-Request-ID. Include in bug reports. */
  requestId: string | null;
  /** HTTP status code (0 for network failures). */
  status: number;
};

// ─── Result Type ─────────────────────────────────────────────────────────────
// Every API call returns one of these. Never throws.

export type ApiOk<T> = { ok: true; data: T; requestId: string | null; processingMs: number | null };
export type ApiErr = { ok: false; error: ApiError };
export type ApiResult<T> = ApiOk<T> | ApiErr;

// ─── Request Options ─────────────────────────────────────────────────────────

type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type RequestOptions<B = unknown> = {
  method?: HttpMethod;
  token?: string | null;
  body?: B;
  /** For file uploads. If set, Content-Type is NOT set (browser handles boundary). */
  formData?: FormData;
  /** Override fetch (e.g. SvelteKit's server-side fetch). */
  fetchImpl?: typeof fetch;
  /** Extra headers to merge in. */
  headers?: Record<string, string>;
  /** For streaming/blob responses (e.g. schema SQL export). */
  responseType?: "json" | "blob" | "none";
  /** Optional client-provided request ID (will appear in X-Request-ID). */
  requestId?: string;
};

// ─── Core Transport ──────────────────────────────────────────────────────────

const BASE = (PUBLIC_API_BASE_URL ?? "").replace(/\/$/, "") + "/api/v1";

function generateRequestId(): string {
  return crypto.randomUUID();
}

function parseProcessingTime(headers: Headers): number | null {
  const raw = headers.get("x-process-time");
  if (!raw) return null;
  const num = parseFloat(raw);
  return isNaN(num) ? null : num;
}

export async function apiCall<T>(
  path: string,
  options: RequestOptions = {}
): Promise<ApiResult<T>> {
  const {
    method = "GET",
    token,
    body,
    formData,
    fetchImpl = fetch,
    headers: extraHeaders = {},
    responseType = "json",
    requestId = generateRequestId(),
  } = options;

  const headers: Record<string, string> = {
    "X-Request-ID": requestId,
    ...extraHeaders,
  };

  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  let bodyPayload: BodyInit | undefined;
  if (formData) {
    // Let browser set Content-Type with the correct multipart boundary.
    bodyPayload = formData;
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    bodyPayload = JSON.stringify(body);
  }

  const url = `${BASE}${path.startsWith("/") ? path : `/${path}`}`;

  try {
    const response = await fetchImpl(url, {
      method,
      headers,
      body: bodyPayload,
    });

    const returnedRequestId =
      response.headers.get("x-request-id") ?? requestId;
    const processingMs = parseProcessingTime(response.headers);

    // ── 204 No Content ────────────────────────────────────────────────────
    if (response.status === 204) {
      return {
        ok: true,
        data: undefined as T,
        requestId: returnedRequestId,
        processingMs,
      };
    }

    // ── Blob / streaming ─────────────────────────────────────────────────
    if (responseType === "blob") {
      if (!response.ok) {
        // Even streaming endpoints return JSON errors.
        const errBody = await response.json().catch(() => ({}));
        return {
          ok: false,
          error: parseErrorBody(errBody, response.status, returnedRequestId),
        };
      }
      const blob = await response.blob();
      return {
        ok: true,
        data: blob as T,
        requestId: returnedRequestId,
        processingMs,
      };
    }

    // ── JSON ──────────────────────────────────────────────────────────────
    const json = await response.json().catch(() => ({}));

    if (!response.ok) {
      return {
        ok: false,
        error: parseErrorBody(json, response.status, returnedRequestId),
      };
    }

    return {
      ok: true,
      data: json as T,
      requestId: returnedRequestId,
      processingMs,
    };
  } catch (err) {
    // Network-level failure (offline, DNS, CORS, etc.)
    return {
      ok: false,
      error: {
        error:
          err instanceof Error
            ? err.message
            : "Network request failed. Check your connection.",
        code: "NETWORK_ERROR",
        detail: null,
        requestId: null,
        status: 0,
      },
    };
  }
}

function parseErrorBody(
  body: Record<string, unknown>,
  status: number,
  requestId: string | null
): ApiError {
  return {
    error:
      typeof body.error === "string"
        ? body.error
        : `HTTP ${status} error`,
    code: isApiErrorCode(body.code) ? body.code : "HTTP_ERROR",
    detail: Array.isArray(body.detail)
      ? (body.detail as ValidationDetail[])
      : null,
    requestId:
      typeof body.request_id === "string" ? body.request_id : requestId,
    status,
  };
}

function isApiErrorCode(value: unknown): value is ApiErrorCode {
  const codes: ApiErrorCode[] = [
    "NOT_FOUND",
    "CONFLICT",
    "SCHEMA_CONFLICT",
    "FORBIDDEN",
    "UNAUTHENTICATED",
    "VALIDATION_ERROR",
    "DATABASE_UNREACHABLE",
    "MIGRATION_FAILED",
    "TIER_LIMIT_EXCEEDED",
    "BACKUP_FAILED",
    "AI_PROVIDER_ERROR",
    "RATE_LIMITED",
    "INSUFFICIENT_PRIVILEGES",
    "READ_ONLY_CONNECTION",
    "HTTP_ERROR",
    "INTERNAL_ERROR",
  ];
  return typeof value === "string" && codes.includes(value as ApiErrorCode);
}

// ─── Legacy Compat Shim ───────────────────────────────────────────────────────
// The existing codebase uses `apiRequest()` from $lib/utils/api. This adapter
// wraps `apiCall` so the old callers keep working while we migrate incrementally.
// New code should use `apiCall` directly via the domain modules below.

type LegacyOptions = {
  method?: HttpMethod;
  token?: string | null;
  body?: unknown;
  fetchImpl?: typeof fetch;
};

export async function apiRequest<T>(
  path: string,
  options: LegacyOptions = {}
): Promise<{ data: T }> {
  const result = await apiCall<T>(path, options);
  if (!result.ok) {
    throw new Error(result.error.error);
  }
  return { data: result.data };
}
