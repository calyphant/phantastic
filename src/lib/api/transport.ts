/**
 * src/lib/api/transport.ts
 *
 * Low-level HTTP engine. Everything is built on top of this.
 *
 * - Attaches Authorization, Content-Type, X-Request-ID headers automatically.
 * - Parses the global error shape { error, code, detail, request_id } from every non-2xx.
 * - Returns ApiResult<T> — never throws on HTTP errors.
 * - Handles 201/202/204 and blob responses distinctly.
 * - 202 = async job started. Caller should start polling.
 *
 * ── Env import ────────────────────────────────────────────────────────────────
 * Uses $env/static/public (SvelteKit canonical) — NOT import.meta.env.
 * These are equivalent at runtime but $env/static/public is tree-shaken by
 * SvelteKit's Vite plugin and validated at build time. Always prefer it.
 */

import { PUBLIC_API_BASE_URL } from "$env/static/public";
import type {
  ApiResult,
  ApiOk,
  ApiErr,
  ApiError,
  ApiErrorCode,
  ValidationDetail,
} from "./types.js";

export type { ApiResult, ApiOk, ApiErr, ApiError, ApiErrorCode, ValidationDetail };

// ─── Request Options ─────────────────────────────────────────────────────────

type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type RequestOptions<B = unknown> = {
  method?: HttpMethod;
  token?: string | null;
  body?: B;
  formData?: FormData;
  fetchImpl?: typeof fetch;
  headers?: Record<string, string>;
  responseType?: "json" | "blob" | "none";
  requestId?: string;
};

// ─── Core ─────────────────────────────────────────────────────────────────────

const BASE = (PUBLIC_API_BASE_URL ?? "").replace(/\/$/, "") + "/api/v1";

function generateRequestId(): string {
  return crypto.randomUUID();
}

/**
 * Header is sent as e.g. "42.5ms" or "42.5" — strip trailing non-numeric chars.
 */
function parseProcessingTime(headers: Headers): number | null {
  const raw = headers.get("x-process-time");
  if (!raw) return null;
  const num = parseFloat(raw);
  return isNaN(num) ? null : num;
}

const VALID_CODES: ApiErrorCode[] = [
  "NOT_FOUND", "CONFLICT", "SCHEMA_CONFLICT", "FORBIDDEN", "UNAUTHENTICATED",
  "VALIDATION_ERROR", "DATABASE_UNREACHABLE", "MIGRATION_FAILED", "TIER_LIMIT_EXCEEDED",
  "BACKUP_FAILED", "AI_PROVIDER_ERROR", "RATE_LIMITED", "INSUFFICIENT_PRIVILEGES",
  "READ_ONLY_CONNECTION", "HTTP_ERROR", "INTERNAL_ERROR",
];

function isApiErrorCode(value: unknown): value is ApiErrorCode {
  return typeof value === "string" && VALID_CODES.includes(value as ApiErrorCode);
}

function parseErrorBody(
  body: Record<string, unknown>,
  status: number,
  requestId: string | null,
): ApiError {
  return {
    error: typeof body.error === "string" ? body.error : `HTTP ${status} error`,
    code: isApiErrorCode(body.code) ? body.code : "HTTP_ERROR",
    detail: Array.isArray(body.detail) ? (body.detail as ValidationDetail[]) : null,
    requestId: typeof body.request_id === "string" ? body.request_id : requestId,
    status,
  };
}

export async function apiCall<T>(
  path: string,
  options: RequestOptions = {},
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

  if (token) headers["Authorization"] = `Bearer ${token}`;

  let bodyPayload: BodyInit | undefined;
  if (formData) {
    bodyPayload = formData;
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    bodyPayload = JSON.stringify(body);
  }

  const url = `${BASE}${path.startsWith("/") ? path : `/${path}`}`;

  try {
    const response = await fetchImpl(url, { method, headers, body: bodyPayload });

    const returnedRequestId = response.headers.get("x-request-id") ?? requestId;
    const processingMs = parseProcessingTime(response.headers);
    const status = response.status;

    // ── 204 No Content ────────────────────────────────────────────────────
    if (status === 204) {
      return { ok: true, data: undefined as T, requestId: returnedRequestId, processingMs, status };
    }

    // ── Blob ──────────────────────────────────────────────────────────────
    if (responseType === "blob") {
      if (!response.ok) {
        const errBody = await response.json().catch(() => ({}));
        return { ok: false, error: parseErrorBody(errBody, status, returnedRequestId) };
      }
      const blob = await response.blob();
      return { ok: true, data: blob as T, requestId: returnedRequestId, processingMs, status };
    }

    // ── JSON ──────────────────────────────────────────────────────────────
    const json = await response.json().catch(() => ({}));

    if (!response.ok) {
      return { ok: false, error: parseErrorBody(json, status, returnedRequestId) };
    }

    return { ok: true, data: json as T, requestId: returnedRequestId, processingMs, status };

  } catch (err) {
    return {
      ok: false,
      error: {
        error: err instanceof Error ? err.message : "Network request failed. Check your connection.",
        code: "NETWORK_ERROR",
        detail: null,
        requestId: null,
        status: 0,
      },
    };
  }
}

// ─── Legacy shim ─────────────────────────────────────────────────────────────

type LegacyOptions = {
  method?: HttpMethod;
  token?: string | null;
  body?: unknown;
  fetchImpl?: typeof fetch;
};

export async function apiRequest<T>(
  path: string,
  options: LegacyOptions = {},
): Promise<{ data: T }> {
  const result = await apiCall<T>(path, options);
  if (!result.ok) throw new Error(result.error.error);
  return { data: result.data };
}