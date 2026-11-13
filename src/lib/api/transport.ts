import { createClient, createConfig, type Client } from "./generated/client";
import type { ClientOptions } from "./generated/types.gen";
import type { ApiClient } from "./client";
import { normalizeApiError } from "./errors";
import { isAuthFailureStatus } from "#lib/utils/auth-failure.ts";
import type { ApiResult, ResponseMeta } from "./types";

/**
 * Builds the generated SDK client on top of an `ApiClient`.
 *
 * The one behaviour added here is the documented single refresh-and-retry (C6). The retry is
 * pinned to the token the refresh minted, never re-read from a cookie, because the failing
 * request may need the workspace token while the handler refreshed the account one (C5).
 */
export function createGeneratedClient(api: ApiClient): Client {
  return createClient(
    createConfig<ClientOptions>({
      baseUrl: api.rootUrl,
      fetch: (input, init) => fetchWithAuthRetry(api, new Request(input, init)),
    })
  );
}

export async function fetchWithAuthRetry(api: ApiClient, request: Request): Promise<Response> {
  // Only a request that carried a token can be fixed by a new one. Cloning keeps the body for
  // the retry; public calls skip the cost.
  const carriesToken = request.headers.has("Authorization");
  const retry = carriesToken ? request.clone() : null;
  const response = await api.rawFetch(request);
  if (!retry || response.ok) return response;

  const body = await readJson(response.clone());
  const failure = normalizeApiError(response.status, body);
  if (!isAuthFailureStatus(response.status, failure.error)) return response;

  const token = await api.recoverAuth();
  if (!token) return response;
  retry.headers.set("Authorization", `Bearer ${token}`);
  return api.rawFetch(retry);
}

/** The `Authorization` header for one call. An explicit token wins over the client's default. */
export function bearer(
  api: ApiClient,
  options: { token?: string | null; auth?: boolean } = {}
): Record<string, string> {
  const token = options.token ?? (options.auth ? api.accessToken() : undefined);
  return token ? { Authorization: `Bearer ${token}` } : {};
}

interface SdkResult<T> {
  data?: T;
  error?: unknown;
  response?: Response;
}

/**
 * Turns a generated SDK result into the `ApiResult` every caller already handles, so a route can
 * move to the generated client without touching its call sites.
 *
 * `acceptStatuses` lists non-2xx statuses whose body is a normal answer (readiness returns 503
 * with a body); they come back as success with that body.
 */
export async function toApiResult<T>(
  call: Promise<SdkResult<T>>,
  options: { acceptStatuses?: readonly number[] } = {}
): Promise<ApiResult<T>> {
  const { data, error, response } = await call;
  if (!response) throw new Error("The API call returned no response.");
  const meta = responseMeta(response);
  if (response.ok) return { ok: true, data: data as T, meta };
  if (options.acceptStatuses?.includes(response.status)) {
    return { ok: true, data: error as T, meta };
  }
  return { ok: false, error: normalizeApiError(response.status, error), meta };
}

async function readJson(response: Response): Promise<unknown> {
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return undefined;
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

function responseMeta(response: Response): ResponseMeta {
  return {
    status: response.status,
    headers: response.headers,
    contentType: response.headers.get("content-type") ?? "",
  };
}
