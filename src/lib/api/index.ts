import { AuthApi } from "./iam/auth";
import { TeamsApi } from "./iam/teams";
import { UsersApi } from "./iam/users";
import { BackupsApi } from "./engine/backups";
import { ApiClient, type ApiClientOptions } from "./client";
import { BillingApi } from "./platform/billing";

export interface CalyphantApi {
  iam: {
    auth: AuthApi;
    teams: TeamsApi;
    users: UsersApi;
  };
  engine: {
    backups: BackupsApi;
  platform: {
    billing: BillingApi;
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
    platform: {
      billing: new BillingApi(client),
    },
  };
}

export { ApiClient, AuthApi, TeamsApi, UsersApi, BillingApi, BackupsApi };
export type { ApiClientOptions };
export * from "./types";
