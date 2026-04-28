import { env } from "$env/dynamic/public";
import type {
  ApiError,
  ApiResult,
  ApiSuccess,
  HttpMethod,
  MessageLevel,
  RetryPolicy,
  ResponseMeta,
} from "./types";

export interface ApiClientConfig {
  baseUrl?: string;
  getAccessToken?: () => string | null | undefined;
  defaultHeaders?: HeadersInit;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  retryPolicy?: RetryPolicy;
}

export interface RequestOptions {
  method?: HttpMethod;
  query?: Record<
    string,
    string | number | boolean | Array<string | number | boolean> | null | undefined
  >;
  body?: unknown;
  headers?: HeadersInit;
  signal?: AbortSignal;
  responseType?: "json" | "text" | "blob" | "void";
  expectedStatuses?: number[];
  successLevelByStatus?: Partial<Record<number, Exclude<MessageLevel, "error">>>;
  timeoutMs?: number;
  retryPolicy?: RetryPolicy;
}

export class ApiClient {
  private baseUrl: string;
  private getAccessToken?: ApiClientConfig["getAccessToken"];
  private fetchImpl: typeof fetch;
  private defaultHeaders?: HeadersInit;
  private timeoutMs?: number;
  private retryPolicy?: RetryPolicy;

  constructor(config: ApiClientConfig = {}) {
    let base = (config.baseUrl ?? "/api/v1").replace(/\/$/, "");
    const publicApiBaseUrl = (env.PUBLIC_API_BASE_URL ?? "").replace(/\/$/, "");
    if (base.startsWith("/")) {
      base = publicApiBaseUrl ? `${publicApiBaseUrl}${base}` : base;
    } else if (!base.startsWith("http")) {
      base = publicApiBaseUrl ? `${publicApiBaseUrl}/${base}` : `/${base}`;
    }
    this.baseUrl = base;
    this.getAccessToken = config.getAccessToken;
    this.defaultHeaders = config.defaultHeaders;
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.timeoutMs = config.timeoutMs;
    this.retryPolicy = config.retryPolicy;
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  async requestRaw(path: string, options: RequestOptions = {}): Promise<Response> {
    const { url, headers } = this.buildRequest(path, options);
    return this.fetchWithPolicy(
      url,
      {
        method: options.method ?? "GET",
        headers,
        body: this.serializeBody(options.body),
        signal: options.signal,
        credentials: "include",
      },
      options
    );
  }

  async request<T>(path: string, options: RequestOptions = {}): Promise<ApiResult<T>> {
    const { url, headers } = this.buildRequest(path, options);

    let response: Response;
    try {
      response = await this.fetchWithPolicy(
        url,
        {
          method: options.method ?? "GET",
          headers,
          body: this.serializeBody(options.body),
          signal: options.signal,
          credentials: "include",
        },
        options
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "Transport failed";
      const isAbort =
        options.signal?.aborted ||
        (error instanceof DOMException && error.name === "AbortError") ||
        /abort/i.test(message);
      return {
        ok: false,
        level: "error",
        error: {
          error: message,
          code: isAbort ? "ABORTED" : "TRANSPORT_ERROR",
          detail: { cause: isAbort ? "aborted" : "network_or_timeout" },
        },
        meta: {
          status: 0,
          contentType: null,
          headers: new Headers(),
        },
      };
    }

    const meta: ResponseMeta = {
      status: response.status,
      requestId: response.headers.get("X-Request-ID") ?? undefined,
      processTimeMs: response.headers.get("X-Process-Time") ?? undefined,
      contentType: response.headers.get("content-type"),
      headers: response.headers,
    };

    const statusOk = options.expectedStatuses
      ? options.expectedStatuses.includes(response.status)
      : response.ok;

    if (statusOk) {
      if (options.responseType === "void" || response.status === 204) {
        return {
          ok: true,
          level: this.resolveSuccessLevel(response.status, options),
          data: undefined as T,
          meta,
        };
      }

      if (options.responseType === "text") {
        return {
          ok: true,
          level: this.resolveSuccessLevel(response.status, options),
          data: (await response.text()) as T,
          meta,
        };
      }

      if (options.responseType === "blob") {
        return {
          ok: true,
          level: this.resolveSuccessLevel(response.status, options),
          data: (await response.blob()) as T,
          meta,
        };
      }

      let data: T;
      try {
        data = await this.parseSuccessBody<T>(response, options.responseType ?? "json");
      } catch {
        return {
          ok: false,
          level: "error",
          error: {
            error: "Response body was not valid JSON.",
            code: "HTTP_ERROR",
          },
          meta,
        };
      }
      return { ok: true, level: this.resolveSuccessLevel(response.status, options), data, meta };
    }

    let error: ApiError;
    try {
      error = (await response.json()) as ApiError;
    } catch {
      error = { error: response.statusText || "Request failed", code: "HTTP_ERROR" };
    }

    return { ok: false, level: "error", error, meta };
  }

  private resolveSuccessLevel(
    status: number,
    options: RequestOptions
  ): ApiSuccess<unknown>["level"] {
    const mapped = options.successLevelByStatus?.[status];
    if (mapped) return mapped;
    if (status === 202) return "info";
    if (status === 206 || status === 207) return "warning";
    return "success";
  }

  private serializeBody(body: unknown): BodyInit | undefined {
    if (body == null) return undefined;
    if (body instanceof FormData) return body;
    if (body instanceof Blob) return body;
    if (typeof body === "string") return body;
    return JSON.stringify(body);
  }

  private async parseSuccessBody<T>(
    response: Response,
    responseType: NonNullable<RequestOptions["responseType"]>
  ): Promise<T> {
    if (responseType !== "json") {
      return undefined as T;
    }
    const text = await response.text();
    if (!text.trim()) return undefined as T;
    return JSON.parse(text) as T;
  }

  private async fetchWithPolicy(
    url: string,
    init: RequestInit,
    options: RequestOptions
  ): Promise<Response> {
    const policy = { ...this.retryPolicy, ...options.retryPolicy };
    const attempts = Math.max(policy.attempts ?? 1, 1);
    const retryOnStatuses = policy.retryOnStatuses ?? [408, 425, 429, 500, 502, 503, 504];
    const retryOnMethods = policy.retryOnMethods ?? ["GET", "HEAD", "OPTIONS", "DELETE"];
    const baseDelayMs = Math.max(policy.baseDelayMs ?? 250, 0);
    const maxDelayMs = Math.max(policy.maxDelayMs ?? 3000, baseDelayMs);
    const requestMethod = (init.method ?? "GET").toUpperCase();
    const methodAllowsRetry = retryOnMethods.includes(
      requestMethod as (typeof retryOnMethods)[number]
    );

    let lastError: unknown;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const controller = new AbortController();
      const timeoutMs = options.timeoutMs ?? this.timeoutMs;
      const timeoutId =
        timeoutMs && timeoutMs > 0
          ? setTimeout(
              () => controller.abort(new DOMException("Request timeout", "AbortError")),
              timeoutMs
            )
          : null;
      const linkedAbort = () => controller.abort();
      options.signal?.addEventListener("abort", linkedAbort, { once: true });

      try {
        const response = await this.fetchImpl(url, { ...init, signal: controller.signal });
        if (timeoutId) clearTimeout(timeoutId);
        options.signal?.removeEventListener("abort", linkedAbort);
        const retryable =
          methodAllowsRetry && retryOnStatuses.includes(response.status) && attempt < attempts - 1;
        if (!retryable) return response;
      } catch (error) {
        if (timeoutId) clearTimeout(timeoutId);
        options.signal?.removeEventListener("abort", linkedAbort);
        lastError = error;
        if (!methodAllowsRetry || attempt >= attempts - 1) throw error;
      }

      const expDelay = Math.min(baseDelayMs * 2 ** attempt, maxDelayMs);
      const jitter = Math.floor(Math.random() * Math.max(50, expDelay * 0.2));
      const delay = Math.min(expDelay + jitter, maxDelayMs);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }

    throw lastError instanceof Error ? lastError : new Error("Transport failed");
  }

  private buildRequest(path: string, options: RequestOptions): { url: string; headers: Headers } {
    const url = this.withQuery(path, options.query);
    const headers = new Headers(this.defaultHeaders);

    if (
      !(options.body instanceof FormData) &&
      !headers.has("Content-Type") &&
      options.body != null
    ) {
      headers.set("Content-Type", "application/json");
    }

    if (!headers.has("Accept")) {
      headers.set("Accept", options.responseType === "text" ? "text/plain" : "*/*");
    }

    if (options.headers) {
      new Headers(options.headers).forEach((value, key) => headers.set(key, value));
    }

    let token = this.getAccessToken?.();
    if (!token && typeof document !== "undefined") {
      const match = document.cookie.match(/(?:^|;)\s*caly_access=([^;]*)/);
      if (match) {
        token = decodeURIComponent(match[1]);
      }
    }

    if (token && !headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${token}`);
    }

    return { url, headers };
  }

  private withQuery(path: string, query?: RequestOptions["query"]): string {
    const normalized = path.startsWith("/") ? path : `/${path}`;
    const url = new URL(`${this.baseUrl}${normalized}`);
    if (!query) return url.toString();

    Object.entries(query).forEach(([key, value]) => {
      if (value === undefined || value === null) return;
      if (Array.isArray(value)) {
        url.searchParams.delete(key);
        value.forEach((entry) => url.searchParams.append(key, String(entry)));
        return;
      }
      url.searchParams.set(key, String(value));
    });

    return url.toString();
  }
}
