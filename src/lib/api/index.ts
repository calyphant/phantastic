import { AuthApi } from "./iam/auth";
import { TeamsApi } from "./iam/teams";
import { UsersApi } from "./iam/users";
import { ExtensionApi } from "./engine/extension";
import { ApiClient, type ApiClientOptions } from "./client";

export interface CalyphantApi {
  iam: {
    auth: AuthApi;
    teams: TeamsApi;
    users: UsersApi;
  };
  engine: {
    extensions: ExtensionApi;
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
    engine: {
      extensions: new ExtensionApi(client),
    },
  };
}

export { ApiClient, AuthApi, TeamsApi, UsersApi, ExtensionApi };
export type { ApiClientOptions };
export * from "./types";
