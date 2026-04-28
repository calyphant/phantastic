// src/lib/types/network.ts
// ── Network / API Error Contracts ─────────────────────────────────────────────

export type HttpMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

/**
 * Machine-readable error codes from the API.
 * Always check `code` when handling errors for precise branching.
 */
export type ApiErrorCode =
  | "NOT_FOUND"
  | "CONFLICT"
  | "FORBIDDEN"
  | "UNAUTHENTICATED"
  | "VALIDATION_ERROR"
  | "DATABASE_UNREACHABLE"
  | "SCHEMA_CONFLICT"
  | "MIGRATION_FAILED"
  | "TIER_LIMIT_EXCEEDED" // 402 — show upgrade modal
  | "BACKUP_FAILED"
  | "AI_PROVIDER_ERROR"
  | "RATE_LIMITED"
  | "INSUFFICIENT_PRIVILEGES"
  | "READ_ONLY_CONNECTION"
  | "HTTP_ERROR"
  | "INTERNAL_ERROR";

export interface ValidationErrorDetail {
  field: string; // e.g. "body → columns → 0 → name"
  message: string;
  type: string; // e.g. "missing"
}

/** Global error shape — ALL API errors follow this structure */
export interface ApiErrorShape {
  error: string; // human-readable
  code: ApiErrorCode;
  detail: ValidationErrorDetail[] | unknown;
  request_id: string; // include in bug reports
}

export interface ApiEnvelope<T> {
  data: T;
  requestId?: string;
  processTime?: string;
}

export class ApiError extends Error {
  status: number;
  code: ApiErrorCode;
  detail: ValidationErrorDetail[] | unknown;
  requestId?: string;

  constructor(
    status: number,
    payload: Partial<ApiErrorShape> & { error?: string },
  ) {
    super(payload.error ?? "Request failed");
    this.status = status;
    this.code = (payload.code as ApiErrorCode) ?? "HTTP_ERROR";
    this.detail = payload.detail ?? null;
    this.requestId = payload.request_id;
  }

  /** Returns true when the error is a validation failure with field-level details */
  get isValidation(): boolean {
    return this.code === "VALIDATION_ERROR" && Array.isArray(this.detail);
  }

  /** Returns true when the user must upgrade to access this feature */
  get isTierLimit(): boolean {
    return this.status === 402 || this.code === "TIER_LIMIT_EXCEEDED";
  }

  get validationDetails(): ValidationErrorDetail[] {
    if (this.isValidation) return this.detail as ValidationErrorDetail[];
    return [];
  }
}

type RequestOptions = {
  method?: HttpMethod;
  headers?: HeadersInit;
  body?: unknown;
  fetchImpl?: typeof fetch;
  token?: string | null;
  signal?: AbortSignal;
};

const API_BASE = "/api/v1";

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<ApiEnvelope<T>> {
  const fetcher = options.fetchImpl ?? fetch;
  const headers = new Headers(options.headers);
  headers.set("content-type", "application/json");

  if (options.token) {
    headers.set("authorization", `Bearer ${options.token}`);
  }

  const response = await fetcher(`${API_BASE}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  });

  const requestId = response.headers.get("x-request-id") ?? undefined;
  const processTime = response.headers.get("x-process-time") ?? undefined;

  if (!response.ok) {
    const err = (await response
      .json()
      .catch(() => ({ error: response.statusText }))) as Partial<ApiErrorShape>;
    throw new ApiError(response.status, err);
  }

  if (response.status === 204) {
    return { data: undefined as T, requestId, processTime };
  }

  const data = (await response.json()) as T;
  return { data, requestId, processTime };
}

/**
 * Fetch a file download (schema export, CSV/JSON export).
 * Returns a Blob — call URL.createObjectURL(blob) for download.
 * Never call .json() on these responses.
 */
export async function apiDownload(
  path: string,
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ blob: Blob; filename: string }> {
  const response = await fetchImpl(`${API_BASE}${path}`, {
    headers: { authorization: `Bearer ${token}` },
  });

  if (!response.ok) {
    const err = (await response
      .json()
      .catch(() => ({ error: response.statusText }))) as Partial<ApiErrorShape>;
    throw new ApiError(response.status, err);
  }

  const disposition = response.headers.get("content-disposition") ?? "";
  const match = disposition.match(/filename="([^"]+)"/);
  const filename = match?.[1] ?? "download";
  const blob = await response.blob();

  return { blob, filename };
}

/**
 * Connect to a Server-Sent Events stream.
 * Handles the Connection, Cache-Control and X-Accel-Buffering headers automatically.
 * Returns an EventSource-like async generator.
 *
 * Usage:
 *   for await (const line of streamApiRequest('/query/id/stream', payload, token)) {
 *     const event = JSON.parse(line);
 *   }
 */
export async function* streamApiRequest(
  path: string,
  body: unknown,
  token: string,
  fetchImpl: typeof fetch = fetch,
): AsyncGenerator<string> {
  const response = await fetchImpl(`${API_BASE}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const err = (await response
      .json()
      .catch(() => ({ error: response.statusText }))) as Partial<ApiErrorShape>;
    throw new ApiError(response.status, err);
  }

  const reader = response.body?.getReader();
  if (!reader) return;

  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      // SSE lines are delimited by \n\n; extract complete "data: ..." lines
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        if (line.startsWith("data: ")) {
          yield line.slice(6);
        }
        // heartbeat lines (`: heartbeat`) are silently skipped
      }
    }
  } finally {
    reader.releaseLock();
  }
}
