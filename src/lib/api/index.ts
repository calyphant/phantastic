import { AuthApi } from "./iam/auth";
import { UsersApi } from "./iam/users";
import { ApiClient, type ApiClientOptions } from "./client";

export interface CalyphantApi {
  iam: {
    auth: AuthApi;
    users: UsersApi;
  };
}

export function createCalyphantApi(options: ApiClientOptions = {}): CalyphantApi {
  const client = new ApiClient(options);
  return {
    iam: {
      auth: new AuthApi(client),
      users: new UsersApi(client),
    },
  };
}

export { ApiClient, AuthApi, UsersApi };
export type { ApiClientOptions };
export * from "./types";
