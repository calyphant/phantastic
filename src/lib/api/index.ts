import { AuthApi } from "./iam/auth";
import { TeamsApi } from "./iam/teams";
import { UsersApi } from "./iam/users";
import { ApiClient, type ApiClientOptions } from "./client";
import { MigrationsApi } from "./engine/migrations";

export interface CalyphantApi {
  iam: {
    auth: AuthApi;
    teams: TeamsApi;
    users: UsersApi;
  };
  engine: {
    migrations: MigrationsApi;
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
      migrations: new MigrationsApi(client),
    },
  };
}

export { ApiClient, AuthApi, TeamsApi, UsersApi, MigrationsApi };
export type { ApiClientOptions };
export * from "./types";
