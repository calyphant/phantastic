import { normalizeApiError } from "../errors";
import type { ApiClient } from "../client";
import type {
  ApiFailure,
  ApiResult,
  ResponseMeta,
  SystemHealthResponse,
  SystemMetricsResponse,
  SystemReadinessResponse,
} from "../types";

const API_VERSION_PREFIX = "/api/v1";

export class SystemApi {
  constructor(private readonly client: ApiClient) {}

  getHealth(signal?: AbortSignal): Promise<ApiResult<SystemHealthResponse>> {
    return this.requestJson<SystemHealthResponse>("/health", [200], signal);
  }

  getReadiness(signal?: AbortSignal): Promise<ApiResult<SystemReadinessResponse>> {
    return this.requestJson<SystemReadinessResponse>("/health/ready", [200, 503], signal);
  }

  async getMetrics(signal?: AbortSignal): Promise<ApiResult<SystemMetricsResponse>> {
    const response = await fetch(this.url("/metrics"), {
      method: "GET",
      headers: { Accept: "text/plain" },
      signal,
    });
    const meta = responseMeta(response);

    if (response.status === 200) {
      return {
        ok: true,
        data: {
          body: await response.text(),
          content_type: meta.contentType,
        },
        meta,
      };
    }

    return this.failure(response, meta);
  }

  private async requestJson<T>(
    path: string,
    expectedStatuses: readonly number[],
    signal?: AbortSignal
  ): Promise<ApiResult<T>> {
    const response = await fetch(this.url(path), {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    });
    const meta = responseMeta(response);

    if (expectedStatuses.includes(response.status)) {
      return { ok: true, data: (await response.json()) as T, meta };
    }

    return this.failure(response, meta);
  }

  private async failure(response: Response, meta: ResponseMeta): Promise<ApiFailure> {
    return { ok: false, error: normalizeApiError(response.status, await readJson(response)), meta };
  }

  private url(path: string): string {
    const normalizedPath = path.startsWith("/") ? path : `/${path}`;
    return `${rootBaseUrl(this.client.baseUrl)}${normalizedPath}`;
  }
}

function rootBaseUrl(versionedBaseUrl: string): string {
  return versionedBaseUrl.endsWith(API_VERSION_PREFIX)
    ? versionedBaseUrl.slice(0, -API_VERSION_PREFIX.length)
    : versionedBaseUrl.replace(/\/+$/, "");
}

function responseMeta(response: Response): ResponseMeta {
  return {
    status: response.status,
    headers: response.headers,
    contentType: response.headers.get("content-type") ?? "",
  };
}

async function readJson(response: Response): Promise<unknown> {
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return undefined;
  return response.json() as Promise<unknown>;
}
