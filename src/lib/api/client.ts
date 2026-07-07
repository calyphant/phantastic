import { env } from "$env/dynamic/public";
import { normalizeApiError } from "./errors";
import type { ApiResult, RequestOptions, ResponseMeta } from "./types";

const API_VERSION_PREFIX = "/api/v1";

export interface ApiClientOptions {
  baseUrl?: string;
  fetch?: typeof fetch;
  fetchImpl?: typeof fetch;
  getAccessToken?: () => string | null | undefined;
  onUnauthorized?: () => Promise<string | null>;
}

export class ApiClient {
  readonly baseUrl: string;
  private readonly fetcher: typeof fetch;
  private readonly getAccessToken?: () => string | null | undefined;
  private readonly onUnauthorized?: () => Promise<string | null>;

  constructor(options: ApiClientOptions = {}) {
    this.baseUrl = normalizeVersionedBaseUrl(options.baseUrl ?? env.PUBLIC_API_BASE_URL ?? "");
    this.fetcher = options.fetch ?? options.fetchImpl ?? fetch;
    this.getAccessToken = options.getAccessToken;
    this.onUnauthorized = options.onUnauthorized;
  }

  accessToken(): string | null | undefined {
    return this.getAccessToken?.();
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

    if (response.status === 401 && this.isAuthenticatedRequest(options) && this.onUnauthorized) {
      const newToken = await this.onUnauthorized();
      if (newToken) {
        return this.request<T>(path, { ...options, token: newToken, _retried: true } as RequestOptions);
      }
    }

    return { ok: false, error: normalizeApiError(response.status, await readJson(response)), meta };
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
