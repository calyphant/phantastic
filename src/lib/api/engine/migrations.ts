import type { ApiClient } from "../client";
import type { ApiResult, Migration, MigrationConflictReport } from "../types";

export class MigrationsApi {
  constructor(private client: ApiClient) {}

  list(
    connectionId: string,
    query?: { applied?: boolean; limit?: number; offset?: number }
  ): Promise<ApiResult<Migration[]>> {
    return this.client.request(`/migrations/${connectionId}`, { query });
  }

  conflicts(connectionId: string): Promise<ApiResult<MigrationConflictReport>> {
    return this.client.request(`/migrations/${connectionId}/conflicts`);
  }

  create(
    connectionId: string,
    body: {
      label: string;
      up_sql: string;
      down_sql?: string;
      generated_by?: "manual" | "diff" | "ai" | "auto" | "restore";
      skip_validation?: boolean;
      skip_conflict_check?: boolean;
    }
  ): Promise<ApiResult<Migration>> {
    return this.client.request(`/migrations/${connectionId}`, { method: "POST", body });
  }

  get(connectionId: string, migrationId: string): Promise<ApiResult<Migration>> {
    return this.client.request(`/migrations/${connectionId}/${migrationId}`);
  }

  delete(connectionId: string, migrationId: string): Promise<ApiResult<void>> {
    return this.client.request(`/migrations/${connectionId}/${migrationId}`, {
      method: "DELETE",
      responseType: "void",
    });
  }

  apply(
    connectionId: string,
    migrationId: string,
    force_apply = false
  ): Promise<ApiResult<Migration>> {
    return this.client.request(`/migrations/${connectionId}/${migrationId}/apply`, {
      method: "POST",
      body: { force_apply },
    });
  }

  rollback(connectionId: string, migrationId: string): Promise<ApiResult<Migration>> {
    return this.client.request(`/migrations/${connectionId}/${migrationId}/rollback`, {
      method: "POST",
    });
  }

  resolve(
    connectionId: string,
    migrationId: string,
    body: { strategy: "accept" | "rebase" | "skip" | "squash"; target_migration_id?: string | null }
  ): Promise<ApiResult<Migration>> {
    return this.client.request(`/migrations/${connectionId}/${migrationId}/resolve`, {
      method: "POST",
      body,
    });
  }

  applyAll(connectionId: string, force_apply = false): Promise<ApiResult<Migration[]>> {
    return this.client.request(`/migrations/${connectionId}/apply-all`, {
      method: "POST",
      body: { force_apply },
    });
  }

  export(
    connectionId: string,
    migrationId: string
  ): Promise<ApiResult<{ filename: string; content: string }>> {
    return this.client.request(`/migrations/${connectionId}/${migrationId}/export`);
  }
}
