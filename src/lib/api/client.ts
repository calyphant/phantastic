import type {
  ApiError,
  ApiResult,
  ApiSuccess,
  HttpMethod,
  MessageLevel,
  ResponseMeta,
} from "./types";

export interface ApiClientConfig {
  baseUrl: string;
  getAccessToken?: () => string | null | undefined;
  defaultHeaders?: HeadersInit;
  fetchImpl?: typeof fetch;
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
}

export class ApiClient {
  private baseUrl: string;
  private getAccessToken?: ApiClientConfig["getAccessToken"];
  private fetchImpl: typeof fetch;
  private defaultHeaders?: HeadersInit;

  constructor(config: ApiClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/$/, "");
    this.getAccessToken = config.getAccessToken;
    this.defaultHeaders = config.defaultHeaders;
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  async requestRaw(path: string, options: RequestOptions = {}): Promise<Response> {
    const { url, headers } = this.buildRequest(path, options);
    return this.fetchImpl(url, {
      method: options.method ?? "GET",
      headers,
      body: this.serializeBody(options.body),
      signal: options.signal,
    });
  }

  async request<T>(path: string, options: RequestOptions = {}): Promise<ApiResult<T>> {
    const { url, headers } = this.buildRequest(path, options);

    const response = await this.fetchImpl(url, {
      method: options.method ?? "GET",
      headers,
      body: this.serializeBody(options.body),
      signal: options.signal,
    });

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

      const data = await response.json();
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

    const token = this.getAccessToken?.();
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
