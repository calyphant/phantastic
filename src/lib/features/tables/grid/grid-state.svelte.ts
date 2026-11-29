import { createQueries, createQuery, useQueryClient } from "@tanstack/svelte-query";
import {
  browserClient,
  getDisplayColumns,
  getPrimaryKey,
  getSensitiveColumns,
  getTableDetail,
  listEnums,
  workspace,
  type ColumnInfo,
  type ConnectionResponse,
  type DisplayColumnsMap,
  type EnumResponse,
  type PrimaryKeyResponse,
  type RowFilter,
  type RowsPageResponse,
  type SensitiveColumnsMap,
  type TableDetailResponse,
  type TableRef,
} from "#lib/api/index.ts";
import type { Sort } from "#lib/components/data-table/types.ts";
import { can, connectionAccess } from "#lib/domain/access/can.ts";
import { baseEpochs } from "#lib/domain/tables/address.ts";
import { gridBlocker, stableSort, type GridBlocker } from "#lib/domain/tables/grid.ts";
import { editorFor, type EditorSpec } from "#lib/domain/values/editor-kind.ts";
import type { FieldContext } from "#lib/features/values/context.ts";
import { pathOf } from "#lib/features/shell/routes.ts";
import { seedFromLoad } from "#lib/features/query/seed.ts";
import type { Settled } from "#lib/features/workspace/settled.ts";
import { enumSchemas } from "../enum-schemas.ts";
import { tablesKeys } from "../keys.ts";
import { createPresence } from "../presence.svelte.ts";
import { createRowsWindow } from "../rows-window.svelte.ts";

// Everything the grid reads about one table, in one place (Phase 4 task 24). Each read is a query
// seeded from the page's `load`, so the socket's `schema_changed` and `table_schema_epoch_changed`
// refetch them (D9) and every part of the grid sees the same answer.

export interface GridSeeds {
  pk: Settled<PrimaryKeyResponse>;
  detail: Settled<TableDetailResponse>;
  display: Settled<DisplayColumnsMap>;
  sensitive: Settled<SensitiveColumnsMap>;
  enums: EnumResponse[];
  firstPage: Settled<RowsPageResponse>;
  loadedAt: number;
}

export interface GridInput {
  workspaceId: string;
  connection: ConnectionResponse;
  role: string | null;
  guest: boolean;
  impersonating: boolean;
  userId: string | null;
  schema: string;
  table: string;
  seeds: GridSeeds;
}

const seeded = <T>(settled: Settled<T>, loadedAt: number) =>
  settled.ok ? seedFromLoad(settled.data, loadedAt) : {};

export function createGridState(input: () => GridInput) {
  const queryClient = useQueryClient();
  const scope = $derived(workspace(input().workspaceId));
  const ref = $derived<TableRef>({
    connectionId: input().connection.id,
    schema: input().schema,
    table: input().table,
  });
  const client = () => browserClient(scope);

  const pkQuery = createQuery(() => ({
    queryKey: tablesKeys.pk(scope, ref.connectionId, ref.schema, ref.table),
    queryFn: ({ signal }) => getPrimaryKey(client(), ref, signal),
    ...seeded(input().seeds.pk, input().seeds.loadedAt),
  }));
  const detailQuery = createQuery(() => ({
    queryKey: tablesKeys.detail(scope, ref.connectionId, ref.schema, ref.table),
    queryFn: ({ signal }) =>
      getTableDetail(client(), ref.connectionId, ref.schema, ref.table, signal),
    ...seeded(input().seeds.detail, input().seeds.loadedAt),
  }));
  const sensitiveQuery = createQuery(() => ({
    queryKey: tablesKeys.sensitive(scope, ref.connectionId),
    queryFn: ({ signal }) => getSensitiveColumns(client(), ref.connectionId, signal),
    ...seeded(input().seeds.sensitive, input().seeds.loadedAt),
  }));
  const displayQuery = createQuery(() => ({
    queryKey: tablesKeys.display(scope, ref.connectionId),
    queryFn: ({ signal }) => getDisplayColumns(client(), ref.connectionId, signal),
    ...seeded(input().seeds.display, input().seeds.loadedAt),
  }));

  const pk = $derived(pkQuery.data);
  const detail = $derived(detailQuery.data);
  const columns = $derived<ColumnInfo[]>(detail?.columns ?? []);
  const pkColumns = $derived(pk?.pk_columns ?? []);
  const qualified = $derived(`${ref.schema}.${ref.table}`);
  const sensitive = $derived(sensitiveQuery.data?.sensitive_columns[qualified] ?? []);

  // The enums of every schema an enum column names, one read per schema (D24).
  const enumQueries = createQueries(() => ({
    queries: enumSchemas(columns, ref.schema).map((schema) => ({
      queryKey: tablesKeys.enums(scope, ref.connectionId, schema),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        listEnums(client(), ref.connectionId, schema, signal),
      ...(() => {
        const known = input().seeds.enums.filter((e) => e.schema === schema);
        return known.length > 0
          ? seedFromLoad({ enums: known, total: known.length }, input().seeds.loadedAt)
          : {};
      })(),
    })),
  }));
  const enums = $derived(enumQueries.flatMap((q) => q.data?.enums ?? []));

  // Sort and filters live in page state, never in the URL: filter values are table contents (C9).
  let sort = $state<Sort | null>(null);
  let filters = $state<RowFilter[]>([]);
  const shape = $derived({
    filters,
    sort: stableSort(sort ? [sort] : [], pkColumns),
  });
  const untouched = $derived(sort === null && filters.length === 0);

  const rows = createRowsWindow(() => {
    const first = input().seeds.firstPage;
    return {
      workspaceId: input().workspaceId,
      ref,
      shape,
      // The server read page 0 for the table as it opens: no filter, the key's order.
      seed: untouched && first.ok ? { page: first.data, loadedAt: input().seeds.loadedAt } : null,
    };
  });

  const presence = createPresence(() => ({
    workspaceId: input().workspaceId,
    ref,
    userId: input().userId,
    enabled: pkColumns.length > 0,
  }));

  const access = $derived(connectionAccess(input().connection));
  const writeAccess = $derived(
    can("rows.write", {
      role: input().role,
      guest: input().guest,
      impersonating: input().impersonating,
      connection: access,
    })
  );

  /**
   * The structure the grid was drawn from. When a refetch brings a newer schema epoch while edits
   * are planned on the old one, writes wait for the person to reload (spreadsheet.md, "Structure
   * changed underneath"); a `STALE_SCHEMA` refusal sets the same state.
   */
  let drawnEpoch = $state<number | null>(null);
  let staleRefused = $state(false);
  $effect.pre(() => {
    if (drawnEpoch === null && pk) drawnEpoch = pk.schema_epoch;
  });
  const structureChanged = $derived(
    staleRefused || (pk !== undefined && drawnEpoch !== null && pk.schema_epoch !== drawnEpoch)
  );

  /** Each column's editor (D24), from its `ColumnInfo`, the table's keys and the enums list. */
  const specs = $derived<Record<string, EditorSpec>>(
    Object.fromEntries(
      columns.map((column) => [
        column.name,
        editorFor(column, {
          schema: ref.schema,
          foreignKeys: detail?.foreign_keys ?? [],
          enums,
        }),
      ])
    )
  );

  const canSetDisplay = $derived(
    can("tables.display_column", {
      role: input().role,
      guest: input().guest,
      impersonating: input().impersonating,
    }).allowed
  );

  /** Masking and unmasking a column on the connection (D20, D21). */
  const canMask = $derived(
    can("tables.mask", {
      role: input().role,
      guest: input().guest,
      impersonating: input().impersonating,
    }).allowed
  );

  /** Downloading the table: never for a share-link guest (`rows.export`, D22). */
  const canExport = $derived(
    can("rows.export", {
      role: input().role,
      guest: input().guest,
      impersonating: input().impersonating,
    }).allowed
  );

  // Columns hidden from this view only, from the column menu; nothing is stored.
  let hidden = $state<string[]>([]);
  const visibleColumns = $derived(columns.filter((c) => !hidden.includes(c.name)));

  /** Selecting cells and copying them: never for a share-link guest (`rows.copy`). */
  const canCopy = $derived(
    can("rows.copy", {
      role: input().role,
      guest: input().guest,
      impersonating: input().impersonating,
    }).allowed
  );

  const fieldContext = $derived<FieldContext>({
    workspaceId: input().workspaceId,
    connectionId: ref.connectionId,
    schema: ref.schema,
    displayColumns: displayQuery.data?.display_columns ?? {},
    canSetDisplay,
    tableHref: (schema, table) =>
      pathOf("/w/[workspaceId]/c/[connectionId]/tables/[schema]/[table]", {
        workspaceId: input().workspaceId,
        connectionId: ref.connectionId,
        schema,
        table,
      }),
    onstale: () =>
      void queryClient.invalidateQueries({
        queryKey: tablesKeys.detail(scope, ref.connectionId, ref.schema, ref.table),
      }),
  });

  // Until the key and the structure are read, nothing says the viewer may write: a guest or a
  // viewer on an asleep database must not be offered "New row" (C7).
  const blocker = $derived<GridBlocker | null>(
    detail && pk
      ? gridBlocker({ pkColumns, sensitive, detail, write: writeAccess })
      : { reason: "structure_unknown" }
  );

  function invalidateStructure() {
    const keys = [
      tablesKeys.pk(scope, ref.connectionId, ref.schema, ref.table),
      tablesKeys.detail(scope, ref.connectionId, ref.schema, ref.table),
      tablesKeys.sensitive(scope, ref.connectionId),
      tablesKeys.display(scope, ref.connectionId),
      tablesKeys.rowsOf(scope, ref.connectionId, ref.schema, ref.table),
    ];
    return Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
  }

  return {
    get ref() {
      return ref;
    },
    get scope() {
      return scope;
    },
    get pk() {
      return pk;
    },
    get detail() {
      return detail;
    },
    get columns() {
      return columns;
    },
    get pkColumns() {
      return pkColumns;
    },
    get sensitive() {
      return sensitive;
    },
    get displayColumns() {
      return displayQuery.data?.display_columns ?? {};
    },
    get enums() {
      return enums;
    },
    get specs() {
      return specs;
    },
    get fieldContext() {
      return fieldContext;
    },
    get canCopy() {
      return canCopy;
    },
    get canSetDisplay() {
      return canSetDisplay;
    },
    /** Columns, rules and keys, for placing a refusal (`placeErrors`). */
    get shape() {
      return {
        columns,
        checks: detail?.check_constraints ?? [],
        foreignKeys: detail?.foreign_keys ?? [],
      };
    },
    /**
     * The epochs a write is planned against, `null` once the structure changed under the drawn
     * grid: the newest epochs would tell the server an edit planned on the old structure is
     * current, so a write path that missed the `structureChanged` guard sends nothing (D9).
     */
    get epochs() {
      return pk && !structureChanged ? baseEpochs(pk, ref.schema, ref.table) : null;
    },
    /** The structure reads that failed, for the asleep and error states. */
    get structureError(): unknown {
      return pkQuery.error ?? detailQuery.error ?? null;
    },
    get structureLoading() {
      return pkQuery.isPending || detailQuery.isPending;
    },
    get sort() {
      return sort;
    },
    set sort(next: Sort | null) {
      sort = next;
    },
    get filters() {
      return filters;
    },
    set filters(next: RowFilter[]) {
      filters = next;
    },
    get untouched() {
      return untouched;
    },
    /** The columns shown: every column but the hidden ones. */
    get visibleColumns() {
      return visibleColumns;
    },
    get hidden(): readonly string[] {
      return hidden;
    },
    set hidden(next: readonly string[]) {
      hidden = [...next];
    },
    get canMask() {
      return canMask;
    },
    get canExport() {
      return canExport;
    },
    /** `"schema.table"` to its display column, for the column menu and the pickers. */
    get displayColumn(): string | null {
      return displayQuery.data?.display_columns[`${ref.schema}.${ref.table}`] ?? null;
    },
    rows,
    presence,
    get writeAccess() {
      return writeAccess;
    },
    get blocker() {
      return blocker;
    },
    get structureChanged() {
      return structureChanged;
    },
    /** A write was refused with `STALE_SCHEMA`: block writes and read the structure again. */
    markStale() {
      staleRefused = true;
      void invalidateStructure();
    },
    /** The person reloads after a structure change: the new structure becomes the drawn one. */
    async reloadStructure() {
      await invalidateStructure();
      drawnEpoch = pkQuery.data?.schema_epoch ?? drawnEpoch;
      staleRefused = false;
    },
    invalidateStructure,
    get queryClient() {
      return queryClient;
    },
  };
}

export type GridState = ReturnType<typeof createGridState>;
