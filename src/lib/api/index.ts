import { AuthApi } from "./iam/auth";
import { TeamsApi } from "./iam/teams";
import { UsersApi } from "./iam/users";
import { ApiClient, type ApiClientOptions } from "./client";

export interface CalyphantApi {
  iam: {
    auth: AuthApi;
    teams: TeamsApi;
    users: UsersApi;
  };
}

export function createCalyphantApi(options: ApiClientOptions = {}): CalyphantApi {
  const client = new ApiClient(options);
  return {
    iam: {
      auth: new AuthApi(client),
      teams: new TeamsApi(client),
      users: new UsersApi(client),
    },
  };
}

export { ApiClient, AuthApi, TeamsApi, UsersApi };
export type { ApiClientOptions };
export * from "./types";
