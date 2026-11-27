import { createQueries, useQueryClient, type Query } from "@tanstack/svelte-query";
import { browser } from "$app/env";
import {
  browserClient,
  queryRows,
  workspace,
  type RowsPageResponse,
  type TableRef,
  type WireRow,
} from "#lib/api/index.ts";
import { seedFromLoad } from "#lib/features/query/seed.ts";
import { tablesKeys, type RowsShape } from "./keys.ts";
import { MAX_PAGES, PAGE_SIZE, pageOf } from "./paging.ts";

// The grid's sparse window over a table of any size (Phase 4 D4, C28). Rows are read in pages of
// 200 by offset; at most 10 pages are held, and the one wanted longest ago is dropped from the
// cache when an eleventh arrives, so a 100,000-row table keeps bounded memory. A change of
// filters or sort is a new key: every page in flight for the old one is cancelled and removed,
// so no stale page can land after it. Refetches (D13) come from the socket through the
// invalidation map, and from here on window focus, Refresh and one's own write, debounced by
// 250 ms; none of them touches the edit layer, which lives apart from these rows.

export interface WindowInput {
  workspaceId: string;
  ref: TableRef;
  /** Filters and the full stable sort (`stableSort`), as sent. */
  shape: RowsShape;
  /** The page's server read of page 0 for this very shape, if it has one. */
  seed?: { page: RowsPageResponse; loadedAt: number } | null;
}

/** One row of the window, with the server's lock key for it (D7). */
export interface WindowRow {
  row: WireRow;
  lockKey: string | null;
  index: number;
}

const REFRESH_DEBOUNCE_MS = 250;

export function createRowsWindow(input: () => WindowInput) {
  const queryClient = useQueryClient();

  /** Pages held, the one wanted longest ago first. */
  let held = $state<number[]>([0]);
  let currentShape = "";

  const keyOf = (value: WindowInput, page: number) =>
    tablesKeys.rows(
      workspace(value.workspaceId),
      value.ref.connectionId,
      value.ref.schema,
      value.ref.table,
      value.shape,
      page
    );

  /** Drop every cached page of this table that is not one of `keep` (another shape, or evicted). */
  function dropAllBut(value: WindowInput, keep: readonly number[]) {
    const keepIds = keep.map((page) => JSON.stringify(keyOf(value, page)));
    const stale = (query: Query) => !keepIds.includes(JSON.stringify(query.queryKey));
    void queryClient.cancelQueries({
      queryKey: tablesKeys.rowsOf(
        workspace(value.workspaceId),
        value.ref.connectionId,
        value.ref.schema,
        value.ref.table
      ),
      predicate: stale,
    });
    queryClient.removeQueries({
      queryKey: tablesKeys.rowsOf(
        workspace(value.workspaceId),
        value.ref.connectionId,
        value.ref.schema,
        value.ref.table
      ),
      predicate: stale,
    });
  }

  // A new shape (filters, sort, or another table) starts again from page 0.
  $effect.pre(() => {
    const value = input();
    // Page 0's key names the table and the shape, in a stable key order.
    const id = JSON.stringify(keyOf(value, 0));
    if (id === currentShape) return;
    const first = currentShape === "";
    currentShape = id;
    if (!first) {
      held = [0];
      knownTotal = null;
      dropAllBut(value, [0]);
    }
  });

  const queries = createQueries(() => {
    const value = input();
    const scope = workspace(value.workspaceId);
    return {
      queries: held.map((page) => ({
        queryKey: tablesKeys.rows(
          workspace(value.workspaceId),
          value.ref.connectionId,
          value.ref.schema,
          value.ref.table,
          value.shape,
          page
        ),
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          queryRows(
            browserClient(scope),
            value.ref,
            { ...value.shape, limit: PAGE_SIZE, offset: page * PAGE_SIZE },
            { lockKeys: true, signal }
          ),
        // Focus is handled below, debounced with the other triggers.
        refetchOnWindowFocus: false,
        ...(page === 0 && value.seed ? seedFromLoad(value.seed.page, value.seed.loadedAt) : {}),
      })),
    };
  });

  /** The answer for a page, if it is held and loaded. */
  function pageData(page: number): RowsPageResponse | undefined {
    const at = held.indexOf(page);
    return at < 0 ? undefined : queries[at]?.data;
  }

  /** Hold the pages a drawn range needs, and one either side, dropping the oldest past 10. */
  function want(start: number, end: number) {
    const from = Math.max(0, pageOf(start) - 1);
    const to = pageOf(Math.max(start, end)) + 1;
    const pages: number[] = [];
    for (let page = from; page <= to; page += 1) pages.push(page);
    const known = total;
    const last = known === null ? Infinity : Math.max(0, pageOf(Math.max(0, known - 1)));
    const needed = pages.filter((page) => page <= last).slice(-MAX_PAGES);
    let next = held.filter((page) => !needed.includes(page)).concat(needed);
    if (next.length > MAX_PAGES) {
      const evicted = next.slice(0, next.length - MAX_PAGES);
      next = next.slice(-MAX_PAGES);
      const value = input();
      const gone = evicted.map((page) => JSON.stringify(keyOf(value, page)));
      const isGone = (query: Query) => gone.includes(JSON.stringify(query.queryKey));
      void queryClient.cancelQueries({
        queryKey: tablesKeys.rowsOf(
          workspace(value.workspaceId),
          value.ref.connectionId,
          value.ref.schema,
          value.ref.table
        ),
        predicate: isGone,
      });
      queryClient.removeQueries({
        queryKey: tablesKeys.rowsOf(
          workspace(value.workspaceId),
          value.ref.connectionId,
          value.ref.schema,
          value.ref.table
        ),
        predicate: isGone,
      });
    }
    if (next.length !== held.length || next.some((page, i) => page !== held[i])) held = next;
  }

  /**
   * The total of the shape, kept while pages come and go: the pages that reported it can all be
   * evicted while new ones load, and a total that went back to unknown would redraw the grid
   * from the top. A new shape clears it.
   */
  let knownTotal = $state<number | null>(null);

  /** The newest total any held page reported: rows can be written between page reads. */
  const total = $derived.by((): number | null => {
    let best: { at: number; total: number } | null = null;
    for (const query of queries) {
      if (query.data && (!best || query.dataUpdatedAt >= best.at)) {
        best = { at: query.dataUpdatedAt, total: query.data.total };
      }
    }
    return best?.total ?? knownTotal;
  });

  $effect.pre(() => {
    if (total !== null) knownTotal = total;
  });

  let refreshTimer: ReturnType<typeof setTimeout> | null = null;

  /** Read the held pages again, once per 250 ms however many triggers arrive. */
  function refresh() {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      const value = input();
      void queryClient.invalidateQueries({
        queryKey: tablesKeys.rowsOf(
          workspace(value.workspaceId),
          value.ref.connectionId,
          value.ref.schema,
          value.ref.table
        ),
      });
    }, REFRESH_DEBOUNCE_MS);
  }

  $effect(() => {
    if (!browser) return;
    const onFocus = () => refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = null;
    };
  });

  return {
    /** The row at an index of the whole result, or `undefined` while its page is not loaded. */
    rowAt(index: number): WindowRow | undefined {
      const page = pageData(pageOf(index));
      if (!page) return undefined;
      const offset = index - pageOf(index) * PAGE_SIZE;
      const row = page.rows[offset];
      if (row === undefined) return undefined;
      return { row, lockKey: page.lock_keys?.[offset] ?? null, index };
    },
    /** Every row the held pages carry, in order: what a selection can be made from. */
    loaded(): WindowRow[] {
      return held.flatMap((page) => {
        const data = pageData(page);
        if (!data) return [];
        return data.rows.map((row, offset) => ({
          row,
          lockKey: data.lock_keys?.[offset] ?? null,
          index: page * PAGE_SIZE + offset,
        }));
      });
    },
    /** Rows matching the shape, `null` until one page has answered. */
    get total() {
      return total;
    },
    /** No page has answered yet. */
    get loading() {
      return total === null && queries.some((query) => query.isPending);
    },
    /** The first failure of a held page, for the grid's error and asleep states. */
    get error(): unknown {
      return queries.find((query) => query.isError)?.error ?? null;
    },
    /** When a held page was last read: rows pinned before it have been placed by the server. */
    get updatedAt(): number {
      return Math.max(0, ...queries.map((query) => query.dataUpdatedAt ?? 0));
    },
    /** Pages held now, for the C28 checks. */
    get pages(): readonly number[] {
      return held;
    },
    want,
    refresh,
  };
}

export type RowsWindow = ReturnType<typeof createRowsWindow>;
