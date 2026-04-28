/**
 * src/lib/utils/pagination.ts
 *
 * Cursor-based pagination tracker for real-time-safe data loading.
 *
 * Standard offset pagination (page=2&limit=50) skips or duplicates rows when
 * rows are inserted or deleted between page fetches — a critical correctness
 * issue in a collaborative real-time tool like Calyphant.
 *
 * The backend exposes cursor-based pagination via `?after_id=<pk>&limit=<n>`
 * for all table/data-heavy endpoints. This utility manages that cursor state
 * so components don't re-implement it on every page.
 *
 * ── Usage ─────────────────────────────────────────────────────────────────────
 *
 *   import { createCursorPager } from '$lib/utils/pagination';
 *
 *   // In a .svelte.ts state file or inside a component:
 *   const pager = createCursorPager<MyRow>({ limit: 50, idKey: 'id' });
 *
 *   // Initial load:
 *   await pager.loadPage(async (cursor) => {
 *     const result = await tables.queryRows(connId, table, {
 *       filters: [],
 *       sort: [{ column: 'id', direction: 'asc' }],
 *       limit: cursor.limit,
 *       offset: 0,             // ignored when after_id is set
 *       // TODO: pass cursor.afterId as after_id once backend supports it
 *     }, { token });
 *     if (!result.ok) throw new Error(result.error.error);
 *     return result.data.rows as MyRow[];
 *   });
 *
 *   // Load next page:
 *   if (pager.hasMore) await pager.loadNextPage(...);
 *
 *   // Reset (e.g. when filters change):
 *   pager.reset();
 *
 * ── Notes ─────────────────────────────────────────────────────────────────────
 * - `idKey` should be the primary key column name (default: "id").
 * - A page that returns fewer rows than `limit` signals the last page.
 * - Duplicate row guards use idKey for deduplication on load-more.
 */

export type CursorPagerOptions = {
  /** Rows per page. Default: 50. */
  limit?: number;
  /** Name of the PK column used as the cursor. Default: "id". */
  idKey?: string;
};

export type CursorPagerState<T> = {
  rows: T[];
  /** PK value of the last row — pass as `after_id` in the next request. */
  afterId: unknown | null;
  hasMore: boolean;
  loading: boolean;
  error: string | null;
  /** Total pages loaded since last reset(). */
  pageCount: number;
};

export type CursorPageFetcher<T> = (cursor: {
  afterId: unknown | null;
  limit: number;
}) => Promise<T[]>;

/**
 * Create a reactive cursor-based pager.
 *
 * The returned object uses plain $state-compatible properties so it can be
 * embedded inside a .svelte.ts $state() object or used standalone.
 *
 * All mutations go through the load helpers — do NOT mutate `rows` directly.
 */
export function createCursorPager<T extends Record<string, unknown>>(
  options: CursorPagerOptions = {}
) {
  const { limit = 50, idKey = "id" } = options;

  const state: CursorPagerState<T> = {
    rows: [],
    afterId: null,
    hasMore: true,
    loading: false,
    error: null,
    pageCount: 0,
  };

  /**
   * Load the first page (or reload after a reset).
   * Replaces `rows` rather than appending.
   */
  async function loadPage(fetcher: CursorPageFetcher<T>): Promise<void> {
    if (state.loading) return;
    state.loading = true;
    state.error = null;
    try {
      const page = await fetcher({ afterId: null, limit });
      state.rows = page;
      state.afterId = page.length > 0 ? (page[page.length - 1][idKey] ?? null) : null;
      state.hasMore = page.length === limit;
      state.pageCount = 1;
    } catch (err) {
      state.error = err instanceof Error ? err.message : "Failed to load";
    } finally {
      state.loading = false;
    }
  }

  /**
   * Append the next page to `rows`.
   * No-ops if hasMore is false or a load is already in progress.
   */
  async function loadNextPage(fetcher: CursorPageFetcher<T>): Promise<void> {
    if (!state.hasMore || state.loading) return;
    state.loading = true;
    state.error = null;
    try {
      const page = await fetcher({ afterId: state.afterId, limit });
      // Deduplicate by idKey in case real-time inserts caused cursor drift
      const existingIds = new Set(state.rows.map((r) => r[idKey]));
      const newRows = page.filter((r) => !existingIds.has(r[idKey]));
      state.rows = [...state.rows, ...newRows];
      state.afterId = page.length > 0 ? (page[page.length - 1][idKey] ?? null) : state.afterId;
      state.hasMore = page.length === limit;
      state.pageCount += 1;
    } catch (err) {
      state.error = err instanceof Error ? err.message : "Failed to load next page";
    } finally {
      state.loading = false;
    }
  }

  /** Reset all state. Call when filters, sort, or table change. */
  function reset(): void {
    state.rows = [];
    state.afterId = null;
    state.hasMore = true;
    state.loading = false;
    state.error = null;
    state.pageCount = 0;
  }

  return { state, loadPage, loadNextPage, reset, limit, idKey };
}