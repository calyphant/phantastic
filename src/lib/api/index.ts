import { AuthApi } from "./iam/auth";
import { TeamsApi } from "./iam/teams";
import { UsersApi } from "./iam/users";
import { AiApi } from "./ai/ai";
import { ExtensionApi } from "./engine/extension";
import { BackupsApi } from "./engine/backups";
import { ApiClient, type ApiClientOptions } from "./client";
import { ConnectionApi } from "./engine/connection";
import { BillingApi } from "./platform/billing";

export interface CalyphantApi {
  ai: {
    ai: AiApi;
  };
  iam: {
    auth: AuthApi;
    teams: TeamsApi;
    users: UsersApi;
  };
  engine: {
    extensions: ExtensionApi;
    connections: ConnectionApi;
    backups: BackupsApi;
  };
  platform: {
    billing: BillingApi;
  };
}

export function createCalyphantApi(options: ApiClientOptions = {}): CalyphantApi {
  const client = new ApiClient(options);
  return {
    ai: new AiApi(client),
    iam: {
      auth: new AuthApi(client),
      teams: new TeamsApi(client),
      users: new UsersApi(client),
    },
    engine: {
      extensions: new ExtensionApi(client),
      connections: new ConnectionApi(client),
      backups: new BackupsApi(client),
    },
    platform: {
      billing: new BillingApi(client),
    },
  };
}

export { ApiClient, AuthApi, AiApi, BillingApi, BackupsApi, ConnectionApi, ExtensionApi, TeamsApi, UsersApi };
export type { ApiClientOptions };
export * from "./types";
