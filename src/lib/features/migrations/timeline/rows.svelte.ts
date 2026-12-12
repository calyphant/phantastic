import {
  createInfiniteQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from "@tanstack/svelte-query";
import {
  browserClient,
  getMigration,
  listMigrations,
  workspace,
  type MigrationResponse,
  type Scope,
} from "#lib/api/index.ts";
import { onReconnect, subscribe } from "#lib/features/realtime/dispatch.ts";
import { migrationsKeys } from "../keys.ts";

// The timeline's rows (Phase 6 task 23, D4, D7). One load in the server's order, read as pages of
// 100 that "Load more" appends; nothing re-sorts. After that, single-row patches: a mutation's
// answer replaces its row, and a lifecycle frame refetches its one row and writes it into the
// loaded pages. A frame for a row not loaded is ignored (it arrives with "Load more"); a
// reconnect reloads everything, since frames in the gap were missed.

export const PAGE_SIZE = 100;

type Pages = InfiniteData<MigrationResponse[], number>;

/** The next page's offset while the last page came back full. */
export function nextOffset(
  last: MigrationResponse[],
  pages: MigrationResponse[][]
): number | undefined {
  return last.length < PAGE_SIZE ? undefined : pages.reduce((sum, page) => sum + page.length, 0);
}

/** Replace `row` wherever its id is loaded. The same object comes back when it is not loaded. */
export function patchPages(data: Pages | undefined, row: MigrationResponse): Pages | undefined {
  if (!data) return data;
  let found = false;
  const pages = data.pages.map((page) => {
    const index = page.findIndex((item) => item.id === row.id);
    if (index < 0) return page;
    found = true;
    const copy = page.slice();
    copy[index] = row;
    return copy;
  });
  return found ? { ...data, pages } : data;
}

/** Whether `id` is in the loaded pages. */
export function isLoaded(data: Pages | undefined, id: string): boolean {
  return data?.pages.some((page) => page.some((row) => row.id === id)) ?? false;
}

/** Write one row into every list of the connection that holds it (any `table_name` filter). */
export function patchRow(
  queryClient: QueryClient,
  scope: Scope,
  connectionId: string,
  row: MigrationResponse
): void {
  // The list key ends with its table-name filter, so the prefix without it covers every list
  // variant of the connection.
  queryClient.setQueriesData<Pages>(
    { queryKey: migrationsKeys.list(scope, connectionId).slice(0, -1) },
    (data) => patchPages(data, row)
  );
  queryClient.setQueryData(migrationsKeys.row(scope, connectionId, row.id), row);
}

const LIFECYCLE = [
  "migration_apply_started",
  "migration_applied",
  "migration_failed",
  "migration_rolled_back",
] as const;

export interface TimelineRows {
  readonly rows: MigrationResponse[];
  readonly hasMore: boolean;
  readonly loadingMore: boolean;
  readonly status: "pending" | "error" | "success";
  readonly error: unknown;
  loadMore(): void;
  /** Write a mutation's answer into its row. */
  patch(row: MigrationResponse): void;
  /** Refetch one row and patch it, if it is loaded. */
  refetchRow(id: string): Promise<void>;
  /** Drop a deleted row from the loaded pages. */
  remove(id: string): void;
  reload(): void;
}

export function timelineRows(
  input: () => {
    workspaceId: string;
    connectionId: string;
    tableName: string | null;
    seed?: { data: MigrationResponse[]; loadedAt: number } | null;
  }
): TimelineRows {
  const queryClient = useQueryClient();
  const scope = $derived(workspace(input().workspaceId));
  const query = createInfiniteQuery(() => {
    const { connectionId, tableName, seed } = input();
    return {
      queryKey: migrationsKeys.list(scope, connectionId, tableName),
      queryFn: ({ pageParam, signal }: { pageParam: number; signal: AbortSignal }) =>
        listMigrations(
          browserClient(scope),
          connectionId,
          { limit: PAGE_SIZE, offset: pageParam, tableName },
          signal
        ),
      initialPageParam: 0,
      getNextPageParam: nextOffset,
      ...(seed && !tableName
        ? {
            initialData: { pages: [seed.data], pageParams: [0] },
            initialDataUpdatedAt: Math.min(seed.loadedAt, Date.now()),
          }
        : {}),
    };
  });

  const rows = $derived(query.data?.pages.flat() ?? []);

  async function refetchRow(id: string): Promise<void> {
    const { workspaceId, connectionId, tableName } = input();
    const at = workspace(workspaceId);
    if (
      !isLoaded(
        queryClient.getQueryData<Pages>(migrationsKeys.list(at, connectionId, tableName)),
        id
      )
    ) {
      return;
    }
    // Frames carry no `execution_status`, so nothing is derived from the frame: the row is read.
    const row = await getMigration(browserClient(at), connectionId, id);
    patchRow(queryClient, at, connectionId, row);
  }

  $effect(() => {
    const { workspaceId, connectionId } = input();
    const where = { workspaceId, connectionId };
    const offs = LIFECYCLE.map((name) =>
      subscribe(name, where, (event) => {
        if (event.migration_id) void refetchRow(event.migration_id).catch(() => {});
      })
    );
    offs.push(
      onReconnect(workspaceId, () => {
        void queryClient.invalidateQueries({
          queryKey: migrationsKeys.connection(workspace(workspaceId), connectionId),
        });
      })
    );
    return () => {
      for (const off of offs) off();
    };
  });

  return {
    get rows() {
      return rows;
    },
    get hasMore() {
      return query.hasNextPage;
    },
    get loadingMore() {
      return query.isFetchingNextPage;
    },
    get status() {
      return query.status;
    },
    get error() {
      return query.error;
    },
    loadMore() {
      if (query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage();
    },
    patch(row) {
      patchRow(queryClient, scope, input().connectionId, row);
    },
    refetchRow,
    remove(id) {
      // The list key ends with its table-name filter, so the prefix without it covers every
      // list variant of the connection.
      queryClient.setQueriesData<Pages>(
        { queryKey: migrationsKeys.list(scope, input().connectionId).slice(0, -1) },
        (data) =>
          data
            ? { ...data, pages: data.pages.map((page) => page.filter((row) => row.id !== id)) }
            : data
      );
    },
    reload() {
      void query.refetch();
    },
  };
}
