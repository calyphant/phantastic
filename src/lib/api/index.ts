import { AuthApi } from "./iam/auth";
import { TeamsApi } from "./iam/teams";
import { UsersApi } from "./iam/users";
import { AiApi } from "./ai/ai";
import { ExtensionApi } from "./engine/extension";
import { BackupsApi } from "./engine/backups";
import { ApiClient, type ApiClientOptions } from "./client";
import { MigrationsApi } from "./engine/migrations";
import { ConnectionApi } from "./engine/connection";
import { TablesApi } from "./engine/tables";
import { BillingApi } from "./platform/billing";
import { NotificationsApi } from "./platform/notifications";
import { MonitoringApi } from "./platform/monitoring";
import { QueryApi } from "./engine/query";
import { AdminApi } from "./platform/admin";
import { PubSubApi } from "./engine/pubsub";
import { SchemaApi } from "./engine/schema";
import { SystemApi } from "./platform/system";
import { createDefaultOnAuthFailure } from "../utils/api-auth-failure";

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
    query: QueryApi;
    pubsub: PubSubApi;
    schema: SchemaApi;
    tables: TablesApi;
  };
  platform: {
    billing: BillingApi;
    notifications: NotificationsApi;
    monitoring: MonitoringApi;
    admin: AdminApi;
    system: SystemApi;
  };
}

export function createCalyphantApi(options: ApiClientOptions = {}): CalyphantApi {
  const clientOptions: ApiClientOptions = { ...options };
  // Pages that don't wire their own handler get in-place 401/account-403
  // recovery for free, so they no longer go numb waiting for a navigation.
  if (!clientOptions.onAuthFailure && !clientOptions.onUnauthorized) {
    clientOptions.onAuthFailure = createDefaultOnAuthFailure();
  }
  const client = new ApiClient(clientOptions);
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
      query: new QueryApi(client),
      pubsub: new PubSubApi(client),
      schema: new SchemaApi(client),
      tables: new TablesApi(client),
    },
    platform: {
      billing: new BillingApi(client),
      notifications: new NotificationsApi(client),
      monitoring: new MonitoringApi(client),
      admin: new AdminApi(client),
      system: new SystemApi(client),
    },
  };
}

export {
  ApiClient,
  AuthApi,
  AiApi,
  AdminApi,
  BillingApi,
  BackupsApi,
  ConnectionApi,
  ExtensionApi,
  MigrationsApi,
  MonitoringApi,
  NotificationsApi,
  QueryApi,
  PubSubApi,
  SchemaApi,
  SystemApi,
  TablesApi,
  TeamsApi,
  UsersApi,
};
export type { ApiClientOptions };
export * from "./types";
export type { PlanResponse, ProductResponse } from "./generated";
export { numericPlanLimits } from "./platform/billing";
