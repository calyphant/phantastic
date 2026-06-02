import { AuthApi } from "./iam/auth";
import { ApiClient, type ApiClientOptions } from "./client";

export interface CalyphantApi {
  iam: {
    auth: AuthApi;
  };
}

export function createCalyphantApi(options: ApiClientOptions = {}): CalyphantApi {
  const client = new ApiClient(options);
  return {
    iam: {
      auth: new AuthApi(client),
    },
  };
}

export { ApiClient, AuthApi };
export type { ApiClientOptions };
export * from "./types";
