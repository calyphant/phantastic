import { AuthApi } from "./iam/auth";
import { TeamsApi } from "./iam/teams";
import { UsersApi } from "./iam/users";
import { AiApi } from "./ai/ai";
import { ExtensionApi } from "./engine/extension";
import { BackupsApi } from "./engine/backups";
import { ApiClient, type ApiClientOptions } from "./client";
import { MigrationsApi } from "./engine/migrations";
import { ConnectionApi } from "./engine/connection";
import { BillingApi } from "./platform/billing";
import { NotificationsApi } from "./platform/notifications";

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
    migrations: MigrationsApi;
    extensions: ExtensionApi;
    connections: ConnectionApi;
    backups: BackupsApi;
  };
  platform: {
    billing: BillingApi;
    notifications: NotificationsApi;
  };
}

export function createCalyphantApi(options: ApiClientOptions = {}): CalyphantApi {
  const client = new ApiClient(options);
  return {
    ai: {
      ai: new AiApi(client),
    },
    iam: {
      auth: new AuthApi(client),
      teams: new TeamsApi(client),
      users: new UsersApi(client),
    },
    engine: {
      migrations: new MigrationsApi(client),
      extensions: new ExtensionApi(client),
      connections: new ConnectionApi(client),
      backups: new BackupsApi(client),
    },
    platform: {
      billing: new BillingApi(client),
      notifications: new NotificationsApi(client),
    },
  };
}

export { ApiClient, AuthApi, AiApi, BillingApi, NotificationsApi, BackupsApi, ConnectionApi, ExtensionApi, MigrationsApi, TeamsApi, UsersApi };
export type { ApiClientOptions };
export * from "./types";
