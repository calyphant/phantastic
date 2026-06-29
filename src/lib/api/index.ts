import { AuthApi } from "./iam/auth";
import { TeamsApi } from "./iam/teams";
import { UsersApi } from "./iam/users";
import { BackupsApi } from "./engine/backups";
import { ApiClient, type ApiClientOptions } from "./client";

export interface CalyphantApi {
  iam: {
    auth: AuthApi;
    teams: TeamsApi;
    users: UsersApi;
  };
  engine: {
    backups: BackupsApi;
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
      backups: new BackupsApi(client),
    },
  };
}

export { ApiClient, AuthApi, TeamsApi, UsersApi, BackupsApi };
export type { ApiClientOptions };
export * from "./types";
