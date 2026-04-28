export * from "./types";
export * from "./client";

export * from "./iam/auth";
export * from "./iam/users";
export * from "./iam/teams";

export * from "./engine/connection";
export * from "./engine/schema";
export * from "./engine/migrations";
export * from "./engine/query";
export * from "./engine/tables";
export * from "./engine/extension";
export * from "./engine/backups";
export * from "./engine/pubsub";
export * from "./engine/export";

export * from "./platform/system";
export * from "./platform/monitoring";
export * from "./platform/billing";
export * from "./platform/notifications";
export * from "./platform/admin";

export * from "./ai/ai";
export * from "./ai/stream";

import { ApiClient, type ApiClientConfig } from "./client";
import { AiApi } from "./ai/ai";
import { AuthApi } from "./iam/auth";
import { UsersApi } from "./iam/users";
import { TeamsApi } from "./iam/teams";
import { ConnectionApi } from "./engine/connection";
import { SchemaApi } from "./engine/schema";
import { MigrationsApi } from "./engine/migrations";
import { QueryApi } from "./engine/query";
import { TablesApi } from "./engine/tables";
import { ExtensionApi } from "./engine/extension";
import { BackupsApi } from "./engine/backups";
import { WorkspacePubSub } from "./engine/pubsub";
import { SystemApi } from "./platform/system";
import { MonitoringApi } from "./platform/monitoring";
import { BillingApi } from "./platform/billing";
import { NotificationsApi } from "./platform/notifications";
import { AdminApi } from "./platform/admin";
import { analyzeBlobDownload, downloadBlob } from "./engine/export";

export function createCalyphantApi(config: ApiClientConfig) {
  const client = new ApiClient(config);

  return {
    client,
    iam: {
      auth: new AuthApi(client),
      users: new UsersApi(client),
      teams: new TeamsApi(client),
    },
    engine: {
      connections: new ConnectionApi(client),
      schema: new SchemaApi(client),
      migrations: new MigrationsApi(client),
      query: new QueryApi(client),
      tables: new TablesApi(client),
      extensions: new ExtensionApi(client),
      backups: new BackupsApi(client),
      pubsub: new WorkspacePubSub(),
      export: {
        analyzeBlobDownload,
        downloadBlob,
      },
    },
    platform: {
      system: new SystemApi(new ApiClient({ ...config, baseUrl: "/" })),
      monitoring: new MonitoringApi(client),
      billing: new BillingApi(client),
      notifications: new NotificationsApi(client),
      admin: new AdminApi(client),
    },
    ai: new AiApi(client),
  };
}
