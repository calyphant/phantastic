import { createHash } from "node:crypto";
import { HttpResponse } from "msw";
import type { SqlPreviewResponse, TableDetailResponse, WorkspaceRole } from "#lib/api/index.ts";
import { ROLE_RANK } from "#lib/domain/access/actions.ts";
import { SCHEMA_EPOCH, tableDetails } from "#lib/testing/api/fixtures/tables.ts";
import type { ResolverInfo } from "#lib/testing/api/handlers.ts";
import { emit } from "./socket-hub.ts";
import { dataOf, state } from "./state.ts";

// The schema-change registry as e2e sees it (Phase 5 task 17): every write previews with
// `dry_run`, a destructive change asks for confirmation (`blocked`, `CONFIRMATION_REQUIRED` and
// the challenge in `warnings`), a spent or wrong token answers `CONFIRMATION_INVALID` with a fresh
// one, an old `base_schema_epoch` answers a blocked `STALE_SCHEMA`, and an applied change moves
// the per-connection copy of the table and sends a `schema_changed` frame.

type Risk = SqlPreviewResponse["risk_level"];
type ChangeKind = string;

interface Store {
  epoch: number;
  details: Map<string, TableDetailResponse>;
  tokens: Map<string, string>;
  serial: number;
}

let stores = new Map<string, Store>();

export function resetSchemaWrites(): void {
  stores = new Map();
}

function storeOf(connectionId: string): Store {
  let store = stores.get(connectionId);
  if (!store) {
    store = { epoch: SCHEMA_EPOCH, details: new Map(), tokens: new Map(), serial: 0 };
    stores.set(connectionId, store);
  }
  return store;
}

const keyOf = (schema: string, table: string) => `${schema}.${table}`;

/** The table as this connection now holds it: its edited copy, else the fixture. */
export function liveDetail(
  connectionId: string,
  schema: string,
  table: string
): TableDetailResponse | undefined {
  const store = storeOf(connectionId);
  const edited = store.details.get(keyOf(schema, table));
  if (edited) return structuredClone({ ...edited, schema_epoch: store.epoch });
  const fixture = tableDetails[table];
  if (!fixture || fixture.schema !== schema) return undefined;
  return structuredClone({ ...fixture, schema_epoch: store.epoch });
}

const coded = (status: number, code: string, extra: object = {}) =>
  HttpResponse.json(
    { code, error: code, detail: { code, message: code, ...extra }, request_id: "mock" } as never,
    { status }
  );

export interface Caller {
  workspaceId: string;
  connectionId: string;
}

/** An editor on a connection of their workspace: the Permission Guard (schema-editor.md). */
export function writerFor(
  info: ResolverInfo,
  claimsOf: (r: { headers: Headers }) => { sub?: string; workspace_id?: string | null } | null,
  unauthorized: () => Response
): Caller | Response {
  const claims = claimsOf(info.request);
  const workspaceId = claims?.workspace_id;
  if (!claims?.sub || !workspaceId) return unauthorized();
  if (claims.sub.startsWith("guest:")) return coded(403, "INSUFFICIENT_ROLE");
  const role = dataOf(workspaceId).members.find((m) => m.user_id === claims.sub)?.role;
  if (!role) return unauthorized();
  if (ROLE_RANK[role] < ROLE_RANK["editor" satisfies WorkspaceRole]) {
    return coded(403, "INSUFFICIENT_ROLE", { current_role: role, required_role: "editor" });
  }
  const connection = state.connections.find(
    (c) => c.id === info.params.connection_id && c.workspace_id === workspaceId
  );
  if (!connection) return coded(404, "CONNECTION_NOT_FOUND");
  return { workspaceId, connectionId: connection.id };
}

interface Change {
  schema: string;
  table: string;
  sql: string[];
  risk: Risk;
  reasons: string[];
  kind: ChangeKind;
  /** The table after the change, or `null` when it is dropped. */
  apply: (detail: TableDetailResponse) => TableDetailResponse | null;
}

const preview = (change: Change, epoch: number): SqlPreviewResponse => ({
  dry_run: true,
  sql: change.sql,
  risk_level: change.risk,
  risk_reasons: change.reasons,
  status: null,
  current_schema_epoch: epoch,
  requires_confirmation: change.risk === "destructive",
  affected_objects: [],
});

/** Run one change the way the registry answers it. */
export function registry(caller: Caller, body: Record<string, unknown>, change: Change) {
  const store = storeOf(caller.connectionId);
  const base = typeof body.base_schema_epoch === "number" ? body.base_schema_epoch : null;
  if (base !== null && base < store.epoch) {
    return HttpResponse.json({
      ...preview(change, store.epoch),
      dry_run: Boolean(body.dry_run),
      status: "blocked",
      code: "STALE_SCHEMA",
      message: "The schema changed since this preview.",
      client_schema_epoch: base,
    } satisfies SqlPreviewResponse);
  }
  if (body.dry_run !== false) return HttpResponse.json(preview(change, store.epoch));

  const target = keyOf(change.schema, change.table);
  if (change.risk === "destructive") {
    const expected = store.tokens.get(target);
    const token = typeof body.confirm_token === "string" ? body.confirm_token : null;
    if (!body.confirmed || !token || token !== expected) {
      const fresh = `cf_${++store.serial}`;
      store.tokens.set(target, fresh);
      return HttpResponse.json({
        ...preview(change, store.epoch),
        dry_run: false,
        status: "blocked",
        code: token ? "CONFIRMATION_INVALID" : "CONFIRMATION_REQUIRED",
        message: "Confirm this change to continue.",
        warnings: [
          {
            code: "CONFIRMATION_CHALLENGE",
            confirm_token: fresh,
            expires_in_seconds: 600,
          },
        ],
      } as SqlPreviewResponse);
    }
    store.tokens.delete(target);
  }

  const current = liveDetail(caller.connectionId, change.schema, change.table);
  if (!current) return coded(404, "TABLE_NOT_FOUND");
  const next = change.apply(current);
  store.epoch += 1;
  if (next)
    store.details.set(keyOf(next.schema, next.name), { ...next, schema_epoch: store.epoch });
  if (!next || next.name !== change.table) store.details.delete(target);
  emit(caller.workspaceId, {
    event: "schema_changed",
    change_kind: change.kind,
    connection_id: caller.connectionId,
    workspace_id: caller.workspaceId,
    emitted_at: new Date().toISOString(),
    entity_id: createHash("md5")
      .update(JSON.stringify([caller.connectionId, target]))
      .digest("hex"),
    affected_objects: [],
    migration_id: null,
    migration_label: null,
    migration_status: null,
    migration_version: null,
    object_name: change.table,
    object_schema_epochs: [],
    origin: "schema_editor",
    refresh_targets: null,
    risk_level: change.risk,
    schema_epoch: store.epoch,
    schema_name: change.schema,
    source_action: null,
    source_domain: "schema",
    table_name: change.table,
  });
  return HttpResponse.json({
    ...preview(change, store.epoch),
    dry_run: false,
    // Confirmed and applied: nothing is left to confirm.
    requires_confirmation: false,
    status: "applied",
    migration_id: `00000000-0000-4000-8000-${String(store.serial++).padStart(12, "0")}`,
  } as SqlPreviewResponse);
}
