import {
  ApiError,
  type ApiEnvelope,
  type HttpMethod,
} from "$lib/types/network";

const API_BASE = "/api/v1";

type RequestOptions = {
  method?: HttpMethod;
  headers?: HeadersInit;
  body?: unknown;
  fetchImpl?: typeof fetch;
  token?: string | null;
  signal?: AbortSignal;
};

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
      .catch(() => ({ error: response.statusText }))) as {
      error?: string;
      code?: string;
      detail?: unknown;
      request_id?: string;
    };
    throw new ApiError(response.status, err);
  }

  if (response.status === 204) {
    return { data: undefined as T, requestId, processTime };
  }

  const data = (await response.json()) as T;
  return { data, requestId, processTime };
}
