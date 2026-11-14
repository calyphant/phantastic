import { createClient, createConfig, type Client } from "./generated/client";
import { toApiError } from "./errors";

/**
 * Every client in the app comes from here, so a failed call always throws an `ApiError`
 * (`throwOnError`) and callers never handle a raw response.
 */
export function createApiClient(config: { baseUrl: string; fetch?: typeof fetch }): Client {
  const client = createClient(createConfig({ ...config, throwOnError: true }));
  client.interceptors.error.use((body, response) => toApiError(body, response));
  return client;
}

export type { Client };
