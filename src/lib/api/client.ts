import { env } from "$env/dynamic/public";
import { normalizeApiError } from "./errors";
import type { ApiResult, RequestOptions, ResponseMeta } from "./types";

const API_VERSION_PREFIX = "/api/v1";

export interface ApiClientOptions {
  baseUrl?: string;
  fetch?: typeof fetch;
  fetchImpl?: typeof fetch;
  getAccessToken?: () => string | null | undefined;
}

export class ApiClient {
  readonly baseUrl: string;
  private readonly fetcher: typeof fetch;
  private readonly getAccessToken?: () => string | null | undefined;

  constructor(options: ApiClientOptions = {}) {
    this.baseUrl = normalizeVersionedBaseUrl(options.baseUrl ?? env.PUBLIC_API_BASE_URL ?? "");
    this.fetcher = options.fetch ?? options.fetchImpl ?? fetch;
    this.getAccessToken = options.getAccessToken;
  }

  async request<T>(path: string, options: RequestOptions = {}): Promise<ApiResult<T>> {
    const response = await this.fetcher(this.url(path), {
      method: options.method ?? "GET",
      headers: this.headers(options),
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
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

    return { ok: false, error: normalizeApiError(response.status, await readJson(response)), meta };
  }

  url(path: string): string {
    const normalizedPath = path.startsWith("/") ? path : `/${path}`;
    return `${this.baseUrl}${normalizedPath}`;
  }

  private headers(options: RequestOptions): Headers {
    const headers = new Headers(options.headers);
    if (options.body !== undefined && !headers.has("Content-Type")) {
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
