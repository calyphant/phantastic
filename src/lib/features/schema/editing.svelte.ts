import { useQueryClient } from "@tanstack/svelte-query";
import { browserClient, workspace, type Client, type ConnectionResponse } from "#lib/api/index.ts";
import { can, connectionAccess, type Access } from "#lib/domain/access/can.ts";
import type { Answer, State } from "#lib/domain/schema-change/machine.ts";
import {
  SchemaChangeFlow,
  type Draft,
  type FlowFields,
} from "#lib/features/schema-change/flow.svelte.ts";
import { governancePolicy } from "#lib/features/schema-change/policy.svelte.ts";
import { pageExists, pathOf, type RouteId } from "#lib/features/shell/routes.ts";
import { tablesKeys } from "#lib/features/tables/keys.ts";
import { schemaKeys } from "./keys.ts";

// What every Schema editor shares (Phase 5, tasks 40 onward): the access to change and to apply
// (D12), the effective governance policy (D36), the epoch the change is built on (D9), the
// links the panel shows, and the refresh after a change settles, so the person's own change shows
// before the socket frame arrives (D31). Each editor asks it for a flow with its own draft and
// route.

export interface EditingInput {
  workspaceId: string;
  connection: ConnectionResponse;
  role: string | null | undefined;
  guest: boolean;
  impersonating: boolean;
  schema: string;
  /** The table, on a table page or in the Structure panel. */
  table?: string;
  /** The epoch the page's reads were made at: the table's, or the schema's (D9). */
  epoch: () => number | null;
  /** The read behind `epoch`, so a panel can say it failed and offer to read it again. */
  epochRead?: { failed: () => boolean; retry: () => void };
}

export interface FlowSpec<Body extends object> {
  draft: () => Draft<Body>;
  send: (client: Client, body: Draft<Body> & FlowFields, signal: AbortSignal) => Promise<Answer>;
  /**
   * A policy or RLS change: the registry always holds it for review (D36). A getter when the
   * draft decides, as New table does with row-level security on.
   */
  securityChange: boolean | (() => boolean);
  /**
   * The access for previewing and saving for later. Extensions use `extensions.change`: an
   * extension dry run sends nothing to the database, so it needs no verified access (D12).
   */
  changeAccess?: "schema.change" | "extensions.change";
  /** Called after the shared refresh, such as going to a renamed table's page. */
  onSettled?: (state: Extract<State, { status: "applied" | "pending" }>) => void;
}

const MIGRATION: RouteId = "/w/[workspaceId]/c/[connectionId]/migrations/[migrationId]";
const EXTENSIONS: RouteId = "/w/[workspaceId]/c/[connectionId]/extensions";

export class SchemaEditing {
  #input: () => EditingInput;
  #policy;
  #queryClient = useQueryClient();

  constructor(input: () => EditingInput) {
    this.#input = input;
    this.#policy = governancePolicy(
      () => workspace(this.#input().workspaceId),
      () => this.#input().connection.id
    );
  }

  get input(): EditingInput {
    return this.#input();
  }

  #context(): Parameters<typeof can>[1] {
    const input = this.#input();
    return {
      role: input.role,
      guest: input.guest,
      impersonating: input.impersonating,
      connection: connectionAccess(input.connection),
    };
  }

  /** Previewing and saving for later (`schema.change`). */
  get access(): Access {
    return can("schema.change", this.#context());
  }

  /** Running now or in the background (`schema.apply`). */
  get applyAccess(): Access {
    return can("schema.apply", this.#context());
  }

  /** Masking and unmasking a column, a console setting kept on `tables.mask` (Phase 4 D20). */
  get maskAccess(): Access {
    return can("tables.mask", this.#context());
  }

  get migrationHref(): ((id: string) => string) | undefined {
    if (!pageExists(MIGRATION)) return undefined;
    const { workspaceId, connection } = this.#input();
    return (migrationId) =>
      pathOf(MIGRATION, { workspaceId, connectionId: connection.id, migrationId });
  }

  get extensionsHref(): string | undefined {
    if (!pageExists(EXTENSIONS)) return undefined;
    const { workspaceId, connection } = this.#input();
    return pathOf(EXTENSIONS, { workspaceId, connectionId: connection.id });
  }

  /** Refresh the reads a change in this schema may have moved. */
  refresh(): Promise<void> {
    const { workspaceId, connection, schema, table } = this.#input();
    const scope = workspace(workspaceId);
    const reads = [
      this.#queryClient.invalidateQueries({
        queryKey: schemaKeys.ofSchema(scope, connection.id, schema),
      }),
      this.#queryClient.invalidateQueries({
        queryKey: tablesKeys.list(scope, connection.id, schema),
      }),
    ];
    if (table) {
      reads.push(
        this.#queryClient.invalidateQueries({
          queryKey: tablesKeys.detail(scope, connection.id, schema, table),
        })
      );
    }
    return Promise.all(reads).then(() => undefined);
  }

  flow<Body extends object>(spec: FlowSpec<Body>): SchemaChangeFlow<Body> {
    return new SchemaChangeFlow<Body>({
      draft: spec.draft,
      send: (body, signal) =>
        spec.send(browserClient(workspace(this.#input().workspaceId)), body, signal),
      epoch: () => this.#input().epoch(),
      epochRead: {
        failed: () => this.#input().epochRead?.failed() ?? false,
        retry: () => this.#input().epochRead?.retry(),
      },
      access: () =>
        spec.changeAccess === "extensions.change"
          ? can("extensions.change", this.#context())
          : this.access,
      applyAccess: () => this.applyAccess,
      policy: () => this.#policy.current,
      securityChange: spec.securityChange,
      onStale: () => this.refresh(),
      onSettled: (state) => {
        void this.refresh();
        spec.onSettled?.(state);
      },
    });
  }
}
