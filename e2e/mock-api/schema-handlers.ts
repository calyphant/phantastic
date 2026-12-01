import { HttpResponse, type HttpHandler } from "msw";
import type { WorkspaceRole } from "#lib/api/index.ts";
import { ROLE_RANK } from "#lib/domain/access/actions.ts";
import { epochsOf, projectedOf, tableListOf } from "#lib/testing/api/fixtures/schema.ts";
import { schemaNames } from "#lib/testing/api/fixtures/tables.ts";
import { handle, op, type ResolverInfo } from "#lib/testing/api/handlers.ts";
import { dataOf, state } from "./state.ts";

// Phase 5 task 17, the list's reads: `GET /tables`, `/projected` and `/schema-epochs` over the
// schema fixtures, behind the same role and connection checks as the table routes. The writes,
// the diff jobs and the extensions catalogue are added with the slices that call them.

interface Helpers {
  claimsOf(request: { headers: Headers }): { sub?: string; workspace_id?: string | null } | null;
  unauthorized(): Response;
}

const coded = (status: number, code: string, extra: object = {}) =>
  HttpResponse.json(
    { code, error: code, detail: { code, message: code, ...extra }, request_id: "mock" } as never,
    { status }
  );

export function schemaHandlers(h: Helpers): HttpHandler[] {
  /** A schema read: viewer and guest (schema-editor.md), a listed schema, the connection found. */
  function readFor(info: ResolverInfo): { schema: string } | Response {
    const claims = h.claimsOf(info.request);
    const workspaceId = claims?.workspace_id;
    if (!claims?.sub || !workspaceId) return h.unauthorized();
    if (!claims.sub.startsWith("guest:")) {
      const role = dataOf(workspaceId).members.find((m) => m.user_id === claims.sub)?.role;
      if (!role || ROLE_RANK[role] < ROLE_RANK["viewer" satisfies WorkspaceRole]) {
        return h.unauthorized();
      }
    }
    const connection = state.connections.find(
      (c) => c.id === info.params.connection_id && c.workspace_id === workspaceId
    );
    if (!connection) return coded(404, "CONNECTION_NOT_FOUND");
    const url = new URL(info.request.url);
    if (state.failing.has(url.pathname)) return coded(503, "DATABASE_UNAVAILABLE");
    const schema = url.searchParams.get("schema_name") ?? "public";
    if (!(schemaNames as readonly string[]).includes(schema)) return coded(404, "SCHEMA_NOT_FOUND");
    return { schema };
  }

  return [
    handle(op.listTablesApiV1SchemaConnectionIdTablesGet, (info) => {
      const t = readFor(info);
      return t instanceof Response ? t : tableListOf(t.schema);
    }),
    handle(op.getProjectedSchemaApiV1SchemaConnectionIdProjectedGet, (info) => {
      const t = readFor(info);
      return t instanceof Response ? t : projectedOf(t.schema);
    }),
    handle(op.getSchemaEpochsApiV1SchemaConnectionIdSchemaEpochsGet, (info) => {
      const t = readFor(info);
      return t instanceof Response ? t : epochsOf(t.schema);
    }),
  ];
}
