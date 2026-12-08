import { http, HttpResponse, type HttpHandler } from "msw";
import type { ApplyStatusResponse, MigrationResponse } from "#lib/api/index.ts";
import {
  conflictReport,
  leaseFree,
  leaseHeld,
  timeline,
} from "#lib/testing/api/fixtures/migrations.ts";
import { handle, op, type ResolverInfo } from "#lib/testing/api/handlers.ts";
import { state } from "./state.ts";

// Phase 6 task 19: the migrations routes the Timeline reads and writes, over the 230-row fixture
// timeline on every connection the caller's workspace holds. Deletes stay until the next reset.

interface Helpers {
  claimsOf(request: { headers: Headers }): { sub?: string; workspace_id?: string | null } | null;
  unauthorized(): Response;
}

const coded = (status: number, code: string, message = code) =>
  HttpResponse.json(
    { code, error: message, detail: { code, message }, request_id: "mock" } as never,
    { status }
  );

let rows: MigrationResponse[] = structuredClone(timeline);
let lease: ApplyStatusResponse = leaseFree;

export function resetMigrations(): void {
  rows = structuredClone(timeline);
  lease = leaseFree;
}

const affects = (row: MigrationResponse, table: string) =>
  (row.affected_objects ?? []).some((object) => object.table_name === table);

export function migrationHandlers(h: Helpers): HttpHandler[] {
  /** The caller's connection, or the refusal: any member reads, as the read routes do. */
  function connectionOf(info: ResolverInfo): string | Response {
    const claims = h.claimsOf(info.request);
    if (!claims?.sub || !claims.workspace_id) return h.unauthorized();
    const connection = state.connections.find(
      (c) => c.id === info.params.connection_id && c.workspace_id === claims.workspace_id
    );
    if (!connection) return coded(404, "CONNECTION_NOT_FOUND");
    return connection.id;
  }

  return [
    handle(op.listMigrationsApiV1MigrationsConnectionIdGet, (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      const url = new URL(info.request.url);
      const limit = Number(url.searchParams.get("limit") ?? 100);
      const offset = Number(url.searchParams.get("offset") ?? 0);
      const table = url.searchParams.get("table_name");
      // `limit` and `offset` apply after the table filter, as the server pages (migrations.md).
      const matching = table ? rows.filter((row) => affects(row, table)) : rows;
      return structuredClone(matching.slice(offset, offset + limit));
    }),
    handle(op.getPendingConflictsApiV1MigrationsConnectionIdConflictsGet, (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      return structuredClone(conflictReport);
    }),
    handle(op.getApplyStatusApiV1MigrationsConnectionIdApplyStatusGet, (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      return structuredClone(lease);
    }),
    // After the fixed paths, so `conflicts` and `apply-status` are not read as an id.
    handle(op.getMigrationApiV1MigrationsConnectionIdMigrationIdGet, (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      const row = rows.find((r) => r.id === info.params.migration_id);
      return row ? structuredClone(row) : coded(404, "MIGRATION_NOT_FOUND");
    }),
    handle(op.deleteMigrationApiV1MigrationsConnectionIdMigrationIdDelete, (info) => {
      const connection = connectionOf(info);
      if (typeof connection !== "string") return connection;
      const row = rows.find((r) => r.id === info.params.migration_id);
      if (!row) return coded(404, "MIGRATION_NOT_FOUND");
      if (row.rolled_back_at) {
        return coded(
          400,
          "ROLLED_BACK_HISTORY_IMMUTABLE",
          "Rolled-back history cannot be deleted."
        );
      }
      if (row.execution_status === "applied") {
        return coded(400, "MIGRATION_ALREADY_APPLIED", "An applied migration cannot be deleted.");
      }
      rows = rows.filter((r) => r !== row);
      return new HttpResponse(null, { status: 204 });
    }),
    // Test control: hold or free the apply lease, as another person's apply would.
    http.post("*/__mock/migrations/lease", async ({ request }) => {
      const { held } = (await request.json()) as { held: boolean };
      lease = held ? leaseHeld : leaseFree;
      return new HttpResponse(null, { status: 204 });
    }),
  ];
}
