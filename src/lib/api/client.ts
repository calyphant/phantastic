import type { ApiError, ApiResult, ApiSuccess, HttpMethod, ResponseMeta } from './types';

export interface ApiClientConfig {
  baseUrl: string;
  getAccessToken?: () => string | null | undefined;
  defaultHeaders?: HeadersInit;
  fetchImpl?: typeof fetch;
}

export interface RequestOptions {
  method?: HttpMethod;
  query?: Record<string, string | number | boolean | null | undefined>;
  body?: unknown;
  headers?: HeadersInit;
  signal?: AbortSignal;
  responseType?: 'json' | 'text' | 'blob' | 'void';
}

export class ApiClient {
  private baseUrl: string;
  private getAccessToken?: ApiClientConfig['getAccessToken'];
  private fetchImpl: typeof fetch;
  private defaultHeaders?: HeadersInit;

  constructor(config: ApiClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/$/, '');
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
      method: options.method ?? 'GET',
      headers,
      body: this.serializeBody(options.body),
      signal: options.signal
    });
  }

  async request<T>(path: string, options: RequestOptions = {}): Promise<ApiResult<T>> {
    const { url, headers } = this.buildRequest(path, options);

    const response = await this.fetchImpl(url, {
      method: options.method ?? 'GET',
      headers,
      body: this.serializeBody(options.body),
      signal: options.signal
    });

    const meta: ResponseMeta = {
      status: response.status,
      requestId: response.headers.get('X-Request-ID') ?? undefined,
      processTimeMs: response.headers.get('X-Process-Time') ?? undefined,
      contentType: response.headers.get('content-type'),
      headers: response.headers
    };

    if (response.ok) {
      if (options.responseType === 'void' || response.status === 204) {
        return { ok: true, level: 'success', data: undefined as T, meta };
      }

      if (options.responseType === 'text') {
        return { ok: true, level: 'success', data: (await response.text()) as T, meta };
      }

      if (options.responseType === 'blob') {
        return { ok: true, level: 'success', data: (await response.blob()) as T, meta };
      }

      const data = await response.json();
      const level: ApiSuccess<T>['level'] = response.status === 202 ? 'info' : 'success';
      return { ok: true, level, data, meta };
    }

    let error: ApiError;
    try {
      error = (await response.json()) as ApiError;
    } catch {
      error = { error: response.statusText || 'Request failed', code: 'HTTP_ERROR' };
    }

    return { ok: false, level: 'error', error, meta };
  }

  private serializeBody(body: unknown): BodyInit | undefined {
    if (body == null) return undefined;
    if (body instanceof FormData) return body;
    if (body instanceof Blob) return body;
    if (typeof body === 'string') return body;
    return JSON.stringify(body);
  }

  private buildRequest(path: string, options: RequestOptions): { url: string; headers: Headers } {
    const url = this.withQuery(path, options.query);
    const headers = new Headers(this.defaultHeaders);

    if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    if (options.headers) {
      new Headers(options.headers).forEach((value, key) => headers.set(key, value));
    }

    const token = this.getAccessToken?.();
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    return { url, headers };
  }

  private withQuery(path: string, query?: RequestOptions['query']): string {
    const normalized = path.startsWith('/') ? path : `/${path}`;
    const url = new URL(`${this.baseUrl}${normalized}`);
    if (!query) return url.toString();

    Object.entries(query).forEach(([key, value]) => {
      if (value === undefined || value === null) return;
      url.searchParams.set(key, String(value));
    });

    return url.toString();
  }
}
