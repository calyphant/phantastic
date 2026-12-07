import { createHash } from "node:crypto";
import { HttpResponse } from "msw";
import type {
  ExtensionListResponse,
  SequenceListResponse,
  SqlPreviewResponse,
  TableBlueprint,
  TableDetailResponse,
  UserTypeListResponse,
  WorkspaceRole,
} from "#lib/api/index.ts";
import {
  extensionCatalogue,
  sequencesBySchema,
  typesBySchema,
} from "#lib/testing/api/fixtures/schema.ts";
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
  /** Tables dropped or renamed away, so the fixture under the old name stays gone. */
  removed: Set<string>;
  tokens: Map<string, string>;
  serial: number;
}

let stores = new Map<string, Store>();
// Each connection's copy of the schema-level objects the editors change: sequences and types.
let sequenceCopies = new Map<string, SequenceListResponse["sequences"]>();
let typeCopies = new Map<string, UserTypeListResponse["types"]>();
let extensionCopies = new Map<string, ExtensionListResponse["extensions"]>();

export function resetSchemaWrites(): void {
  stores = new Map();
  sequenceCopies = new Map();
  typeCopies = new Map();
  extensionCopies = new Map();
}

/** This connection's extension catalogue, copied from the fixture on first use. */
export function extensionsOf(connectionId: string): ExtensionListResponse["extensions"] {
  let copy = extensionCopies.get(connectionId);
  if (!copy)
    extensionCopies.set(connectionId, (copy = structuredClone(extensionCatalogue.extensions)));
  return copy;
}

/** This connection's sequences in the schema, copied from the fixtures on first use. */
export function sequencesOf(
  connectionId: string,
  schema: string
): SequenceListResponse["sequences"] {
  const key = keyOf(connectionId, schema);
  let copy = sequenceCopies.get(key);
  if (!copy)
    sequenceCopies.set(key, (copy = structuredClone(sequencesBySchema[schema]?.sequences ?? [])));
  return copy;
}

/** This connection's user-defined types in the schema, copied from the fixtures on first use. */
export function typesOf(connectionId: string, schema: string): UserTypeListResponse["types"] {
  const key = keyOf(connectionId, schema);
  let copy = typeCopies.get(key);
  if (!copy) typeCopies.set(key, (copy = structuredClone(typesBySchema[schema]?.types ?? [])));
  return copy;
}

function storeOf(connectionId: string): Store {
  let store = stores.get(connectionId);
  if (!store) {
    store = {
      epoch: SCHEMA_EPOCH,
      details: new Map(),
      removed: new Set(),
      tokens: new Map(),
      serial: 0,
    };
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
  if (store.removed.has(keyOf(schema, table))) return undefined;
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
  /** Ask for the typed confirmation even below `destructive` (a security-decreasing change). */
  confirm?: boolean;
  /**
   * A change to an object that is not a table (a sequence, an enum): `table` names the object,
   * `apply` is not called, and `onApply` changes the mock's copy of that object instead.
   */
  onApply?: () => void;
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
  requires_confirmation: change.risk === "destructive" || change.confirm === true,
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
  // Save for later and review register the migration without running it.
  const mode = typeof body.apply_mode === "string" ? body.apply_mode : "now";
  if (mode === "pending" || mode === "review_required" || mode === "queued") {
    return HttpResponse.json({
      ...preview(change, store.epoch),
      dry_run: false,
      requires_confirmation: false,
      status: mode === "review_required" ? "needs-review" : "pending",
      migration_id: `00000000-0000-4000-8000-${String(++store.serial).padStart(12, "0")}`,
      migration_label: change.sql[0]?.slice(0, 60) ?? "change",
    } as SqlPreviewResponse);
  }
  if (change.risk === "destructive" || change.confirm) {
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

  if (change.onApply) {
    change.onApply();
    store.epoch += 1;
  } else {
    const current = liveDetail(caller.connectionId, change.schema, change.table);
    if (!current) return coded(404, "TABLE_NOT_FOUND");
    applyToTable(store, target, change, change.apply(current));
  }
  emitChange(caller, change, store.epoch, target);
  return HttpResponse.json({
    ...preview(change, store.epoch),
    dry_run: false,
    // Confirmed and applied: nothing is left to confirm. A background apply answers `applying`
    // (schema-editor.md, "Apply modes"); the mock's worker has already run it by then.
    requires_confirmation: false,
    status: mode === "background" ? "applying" : "applied",
    migration_id: `00000000-0000-4000-8000-${String(store.serial++).padStart(12, "0")}`,
  } as SqlPreviewResponse);
}

function applyToTable(
  store: Store,
  target: string,
  change: Change,
  next: TableDetailResponse | null
) {
  store.epoch += 1;
  if (next) {
    store.details.set(keyOf(next.schema, next.name), { ...next, schema_epoch: store.epoch });
    store.removed.delete(keyOf(next.schema, next.name));
  }
  if (!next || next.name !== change.table) {
    store.details.delete(target);
    store.removed.add(target);
  }
}

function emitChange(caller: Caller, change: Change, epoch: number, target: string) {
  // An extension change is not a `schema_changed` kind; the backend reports it through
  // `connection_capabilities_changed`, which the extension list's own refresh stands in for here.
  if (change.kind.startsWith("extension_")) return;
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
    schema_epoch: epoch,
    schema_name: change.schema,
    source_action: null,
    source_domain: "schema",
    table_name: change.table,
  });
}

/** The table that holds an index, in this connection's copy of the schema. */
export function tableOfIndex(connectionId: string, schema: string, index: string): string | null {
  for (const name of Object.keys(tableDetails)) {
    const detail = liveDetail(connectionId, schema, name);
    if (detail?.indexes?.some((i) => i.name === index)) return name;
  }
  return null;
}

/** The list's tables as this connection now holds them: renamed, dropped and new tables applied. */
export function liveTables(
  connectionId: string,
  schema: string,
  tables: readonly TableBlueprint[]
) {
  const store = storeOf(connectionId);
  const kept = tables.filter((t) => !store.removed.has(keyOf(schema, t.name)));
  const known = new Set(kept.map((t) => t.name));
  for (const detail of store.details.values()) {
    if (detail.schema !== schema || known.has(detail.name)) continue;
    kept.push({
      name: detail.name,
      schema,
      kind: detail.kind,
      comment: detail.comment ?? null,
      row_count_estimate: detail.row_count_estimate ?? null,
      is_partitioned: detail.is_partitioned ?? false,
      partition_of: detail.partition_of ?? null,
    });
  }
  return kept.map((t) => {
    const detail = store.details.get(keyOf(schema, t.name));
    return detail ? { ...t, comment: detail.comment ?? null } : t;
  });
}

/** Put a created table in the connection's copy, under its name and schema. */
export function addTable(connectionId: string, detail: TableDetailResponse): void {
  const store = storeOf(connectionId);
  store.details.set(keyOf(detail.schema, detail.name), { ...detail, schema_epoch: store.epoch });
  store.removed.delete(keyOf(detail.schema, detail.name));
}

/** The connection's schema epoch as it stands after the changes applied so far. */
export const epochOf = (connectionId: string): number => storeOf(connectionId).epoch;
