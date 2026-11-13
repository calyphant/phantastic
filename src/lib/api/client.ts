import { PUBLIC_API_BASE_URL } from "$app/env/public";
import { normalizeApiError } from "./errors";
import { isAuthFailureStatus } from "../utils/auth-failure";
import type { ApiResult, RequestOptions, ResponseMeta } from "./types";
import type { Client as GeneratedClient } from "./generated/client";
import { createGeneratedClient } from "./transport";

const API_VERSION_PREFIX = "/api/v1";

export interface ApiClientOptions {
  baseUrl?: string;
  fetch?: typeof fetch;
  fetchImpl?: typeof fetch;
  getAccessToken?: () => string | null | undefined;
  /**
   * Called when a response is a recoverable auth/session failure (401, or the
   * account-scope 403). Should refresh the appropriate token and return the new
   * access token, or `null` if recovery is impossible. Tried once, before the
   * request is surfaced as a failure. Falls back to `onUnauthorized` for 401
   * when not provided, for backwards compatibility.
   */
  onAuthFailure?: () => Promise<string | null>;
  /** @deprecated prefer `onAuthFailure` (also covers account-scope 403). */
  onUnauthorized?: () => Promise<string | null>;
}

export class ApiClient {
  readonly baseUrl: string;
  private readonly fetcher: typeof fetch;
  private readonly getAccessToken?: () => string | null | undefined;
  private readonly onAuthFailure?: () => Promise<string | null>;
  private readonly onUnauthorized?: () => Promise<string | null>;

  constructor(options: ApiClientOptions = {}) {
    this.baseUrl = normalizeVersionedBaseUrl(options.baseUrl ?? PUBLIC_API_BASE_URL);
    this.fetcher = options.fetch ?? options.fetchImpl ?? fetch;
    this.getAccessToken = options.getAccessToken;
    this.onAuthFailure = options.onAuthFailure;
    this.onUnauthorized = options.onUnauthorized;
  }

  accessToken(): string | null | undefined {
    return this.getAccessToken?.();
  }

  private generatedClient?: GeneratedClient;

  /**
   * The generated SDK client. It shares this client's fetch, base URL and single token-refresh
   * retry, so a generated call and a hand-written one behave the same on a 401.
   */
  get generated(): GeneratedClient {
    return (this.generatedClient ??= createGeneratedClient(this));
  }

  /** The base URL without `/api/v1`: generated paths already start with it. */
  get rootUrl(): string {
    return this.baseUrl.endsWith(API_VERSION_PREFIX)
      ? this.baseUrl.slice(0, -API_VERSION_PREFIX.length)
      : this.baseUrl;
  }

  rawFetch(request: Request): Promise<Response> {
    return this.fetcher(request);
  }

  /**
   * Refreshes the token that failed and returns the new access token, or null when recovery is
   * not possible. Null also when no handler is wired, so a retry is never attempted blind.
   */
  recoverAuth(): Promise<string | null> {
    const handler = this.onAuthFailure ?? this.onUnauthorized;
    return handler ? handler() : Promise.resolve(null);
  }

  async request<T>(path: string, options: RequestOptions = {}): Promise<ApiResult<T>> {
    const response = await this.fetcher(this.url(path), {
      method: options.method ?? "GET",
      headers: this.headers(options),
      body: serializeRequestBody(options.body),
      signal: options.signal,
    });

    const meta = responseMeta(response);
    const expectedStatuses = options.expectedStatuses ?? [200];

    if (expectedStatuses.includes(response.status)) {
      if (response.status === 204) {
        return { ok: true, data: undefined as T, meta };
      }

      return { ok: true, data: (await readJson(response)) as T, meta };
    }

    const apiError = normalizeApiError(response.status, await readJson(response));

    const authHandler = this.onAuthFailure ?? this.onUnauthorized;
    if (
      authHandler &&
      !(options as RequestOptions & { _retried?: boolean })._retried &&
      this.isAuthenticatedRequest(options) &&
      isAuthFailureStatus(response.status, apiError.error)
    ) {
      const newToken = await authHandler();
      if (newToken) {
        // Retry with the freshly minted token explicitly. Re-reading via
        // `getAccessToken()` is scope-fragile: the default handler may refresh
        // the account cookie while this request needs the workspace cookie
        // (or vice versa), so the retry would resend the same stale token and
        // surface a persistent 401. Passing `token` pins the retry to the
        // token the handler actually refreshed.
        return this.request<T>(path, {
          ...options,
          token: newToken,
          auth: false,
          _retried: true,
        } as RequestOptions);
      }
    }

    return { ok: false, error: apiError, meta };
  }

  private isAuthenticatedRequest(options: RequestOptions): boolean {
    if ((options as RequestOptions & { _retried?: boolean })._retried) return false;
    return !!(options.token || options.auth || this.getAccessToken);
  }

  url(path: string): string {
    const normalizedPath = path.startsWith("/") ? path : `/${path}`;
    return `${this.baseUrl}${normalizedPath}`;
  }

  private headers(options: RequestOptions): Headers {
    const headers = new Headers(options.headers);
    // ngrok's free tier serves an HTML interstitial (200 text/html) on browser
    // requests unless this header is present, which breaks JSON parsing.
    if (!headers.has("ngrok-skip-browser-warning")) {
      headers.set("ngrok-skip-browser-warning", "true");
    }
    if (shouldSerializeAsJson(options.body) && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    const token = options.token ?? (options.auth ? this.getAccessToken?.() : undefined);
    if (token && !headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${token}`);
    }
    return headers;
  }
}

export function normalizeVersionedBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  if (!trimmed) return API_VERSION_PREFIX;
  if (trimmed.endsWith(API_VERSION_PREFIX)) return trimmed;
  return `${trimmed}${API_VERSION_PREFIX}`;
}

async function readJson(response: Response): Promise<unknown> {
  if (response.status === 204) return undefined;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return undefined;
  return response.json() as Promise<unknown>;
}

function responseMeta(response: Response): ResponseMeta {
  return {
    status: response.status,
    headers: response.headers,
    contentType: response.headers.get("content-type") ?? "",
  };
}

function serializeRequestBody(body: unknown): BodyInit | undefined {
  if (body === undefined) return undefined;
  if (isRawRequestBody(body)) return body;
  return JSON.stringify(body);
}

function shouldSerializeAsJson(body: unknown): boolean {
  return body !== undefined && !isRawRequestBody(body);
}

function isRawRequestBody(body: unknown): body is BodyInit {
  return (
    typeof body === "string" ||
    (typeof FormData !== "undefined" && body instanceof FormData) ||
    (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) ||
    (typeof Blob !== "undefined" && body instanceof Blob) ||
    body instanceof ArrayBuffer ||
    ArrayBuffer.isView(body) ||
    (typeof ReadableStream !== "undefined" && body instanceof ReadableStream)
  );
}
