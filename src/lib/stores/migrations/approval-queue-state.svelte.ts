import type {
  ApiFailure,
  ApiResult,
  ListApprovalCommentsParams,
  ListApprovalRequestsParams,
  MigrationApprovalCommentResponse,
  MigrationApprovalPolicyRiskLevel,
  MigrationApprovalRequestResponse,
  MigrationApprovalRequestStatus,
  MigrationApprovalStatusResponse,
  MigrationPaginatedList,
  TeamsWorkspaceMember,
} from "#lib/api/types.ts";
import type { MigrationsApi } from "#lib/api/engine/migrations.ts";
import { SvelteMap } from "svelte/reactivity";
import type { ApprovalPollRegistry, ApprovalStatusFetcher } from "./approval-poll-registry.svelte";
import type {
  MigrationEventRefreshDispatcher,
  MigrationRefreshEvent,
} from "./event-refresh-dispatcher.svelte";

/**
 * Surface map § 4.1.3 — the queue page's per-row load state (approval-status
 * poll, comment thread) and the queue-level list load. Kept as a discriminated
 * union so the page's template selects a branch without truthiness checks.
 */
export type QueueLoadStatus<T> =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "loaded"; data: T }
  | { status: "error"; message: string; failureType: string | null };

export interface ApprovalQueueFilters {
  status?: MigrationApprovalRequestStatus | null;
  riskLevel?: MigrationApprovalPolicyRiskLevel | null;
  migrationId?: string | null;
  createdBy?: string | null;
  expiresBefore?: string | null;
  expiresAfter?: string | null;
  sortBy?: ListApprovalRequestsParams["sort_by"] | null;
  sortDirection?: "asc" | "desc" | null;
  limit?: number;
  offset?: number;
}

export interface ApprovalQueueListPage {
  items: MigrationApprovalRequestResponse[];
  total: number;
  limit: number;
  offset: number;
}

export interface ApprovalQueueRowSnapshot {
  requestId: string;
  migrationId: string;
  expanded: boolean;
  status: QueueLoadStatus<MigrationApprovalStatusResponse>;
  comments: QueueLoadStatus<MigrationApprovalCommentResponse[]>;
  /** Total comment count from the last page fetched. Null until a page loads. */
  commentsTotal: number | null;
  /** True while a "load more" page fetch is in flight for this row. */
  commentsLoadingMore: boolean;
}

const COMMENTS_PAGE_SIZE = 50;

export interface ApprovalQueueSnapshot {
  connectionId: string;
  filters: ApprovalQueueFilters;
  list: QueueLoadStatus<ApprovalQueueListPage>;
  loading: boolean;
  refreshing: boolean;
  rows: Record<string, ApprovalQueueRowSnapshot>;
  /** Which request row's detail panel + comment thread is currently open. */
  expandedRequestId: string | null;
}

export interface ApprovalQueueFetchers {
  listConnectionApprovalRequests: (
    connectionId: string,
    params: ListApprovalRequestsParams,
    signal: AbortSignal
  ) => Promise<ApiResult<MigrationPaginatedList<MigrationApprovalRequestResponse>>>;
  listApprovalComments: (
    connectionId: string,
    migrationId: string,
    params: ListApprovalCommentsParams,
    signal: AbortSignal
  ) => Promise<ApiResult<MigrationPaginatedList<MigrationApprovalCommentResponse>>>;
  classifyFailure: (failure: ApiFailure) => string;
}

export interface ApprovalQueueStateOptions {
  connectionId: string;
  fetchers: ApprovalQueueFetchers;
  filters?: ApprovalQueueFilters;
  /**
   * Registry that owns per-migration approval-status pollers. The queue
   * page starts a poller when a row is expanded and stops on collapse; the
   * registry itself stops each poller at final status (§ 4.2.3 poller rule).
   */
  pollRegistry?: ApprovalPollRegistry;
  eventDispatcher?: MigrationEventRefreshDispatcher;
  onError?: (err: unknown) => void;
}

export interface ApprovalQueueState {
  readonly snapshot: ApprovalQueueSnapshot;
  refresh(): void;
  setFilters(next: Partial<ApprovalQueueFilters>): void;
  /** Expand a row: open the detail panel and start status poll + comment load. */
  expandRequest(requestId: string): void;
  collapseRequest(): void;
  /** Fetch the next page of comments for an expanded row and append them. */
  loadMoreComments(requestId: string): void;
  /** Replace a single row (e.g. after review/cancel returns fresh status). */
  applyStatusUpdate(migrationId: string, status: MigrationApprovalStatusResponse): void;
  dispose(): void;
}

/**
 * Adapt a `MigrationsApi` instance to the fetcher shape the state module
 * consumes. Thin passthrough so tests bypass it entirely.
 */
export function createApprovalQueueFetchersFromApi(api: MigrationsApi): ApprovalQueueFetchers {
  return {
    listConnectionApprovalRequests: (connectionId, params) =>
      api.listConnectionApprovalRequests(connectionId, params),
    listApprovalComments: (connectionId, migrationId, params) =>
      api.listApprovalComments(connectionId, migrationId, params),
    classifyFailure: (failure) => api.classifyFailure(failure),
  };
}

const IDLE: QueueLoadStatus<never> = { status: "idle" };

function toParams(filters: ApprovalQueueFilters): ListApprovalRequestsParams {
  const params: ListApprovalRequestsParams = {};
  if (filters.status) params.status = filters.status;
  if (filters.riskLevel) params.risk_level = filters.riskLevel;
  if (filters.migrationId) params.migration_id = filters.migrationId;
  if (filters.createdBy) params.created_by = filters.createdBy;
  if (filters.expiresBefore) params.expires_before = filters.expiresBefore;
  if (filters.expiresAfter) params.expires_after = filters.expiresAfter;
  if (filters.sortBy) params.sort_by = filters.sortBy;
  if (filters.sortDirection) params.sort_direction = filters.sortDirection;
  if (filters.limit !== undefined) params.limit = clamp(filters.limit, 1, 100);
  if (filters.offset !== undefined) params.offset = Math.max(0, filters.offset);
  return params;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function extractFailure(
  failure: ApiFailure,
  classify: (f: ApiFailure) => string
): { message: string; failureType: string | null } {
  const detail = failure.error.detail;
  let message = failure.error.error;
  if (typeof detail === "string") {
    message = detail;
  } else if (detail && typeof detail === "object" && "message" in detail) {
    const d = detail as { message?: string };
    if (typeof d.message === "string") message = d.message;
  }
  return { message, failureType: classify(failure) ?? null };
}

function emptyRow(request: MigrationApprovalRequestResponse): ApprovalQueueRowSnapshot {
  return {
    requestId: request.id,
    migrationId: request.migration_id,
    expanded: false,
    status: { status: "idle" },
    comments: { status: "idle" },
    commentsTotal: null,
    commentsLoadingMore: false,
  };
}

/**
 * Queue state for surface map § 4.1.3.
 *
 * Owns the paginated request list, per-row expansion state, and the seams the
 * page hands to the approval-status poll registry and comment fetcher. The
 * state module does not know how the page renders — it exposes a snapshot the
 * template projects into rows, filters, and detail slots.
 *
 * Abort discipline: list loads carry a generation counter so a late response
 * on a stale filter/offset drops itself silently. Per-row comment loads carry
 * their own controller keyed by request id so a rapid expand/collapse pair
 * cancels the in-flight fetch instead of resolving into a hidden row.
 */
export function createApprovalQueueState(options: ApprovalQueueStateOptions): ApprovalQueueState {
  const initialFilters: ApprovalQueueFilters = { limit: 50, offset: 0, ...(options.filters ?? {}) };

  let snapshot = $state<ApprovalQueueSnapshot>({
    connectionId: options.connectionId,
    filters: initialFilters,
    list: IDLE,
    loading: false,
    refreshing: false,
    rows: {},
    expandedRequestId: null,
  });

  let disposed = false;
  let generation = 0;
  let listController: AbortController | null = null;
  const commentControllers = new SvelteMap<string, AbortController>();

  const unsubscribers: Array<() => void> = [];
  if (options.eventDispatcher) {
    unsubscribers.push(
      options.eventDispatcher.register({
        target: "approval_queue",
        connectionId: options.connectionId,
        handler: handleRefreshEvent,
      })
    );
  }

  function handleRefreshEvent(_event: MigrationRefreshEvent): void {
    if (disposed) return;
    refresh();
  }

  function abortAll(): void {
    listController?.abort();
    listController = null;
    for (const ctrl of commentControllers.values()) ctrl.abort();
    commentControllers.clear();
  }

  function loadList(isInitial: boolean): void {
    if (disposed) return;
    listController?.abort();
    const ctrl = new AbortController();
    listController = ctrl;
    const myGeneration = ++generation;

    snapshot = {
      ...snapshot,
      loading: isInitial,
      refreshing: !isInitial,
      list: isInitial ? { status: "loading" } : snapshot.list,
    };

    void (async () => {
      const result = await options.fetchers.listConnectionApprovalRequests(
        options.connectionId,
        toParams(snapshot.filters),
        ctrl.signal
      );
      if (disposed || myGeneration !== generation) return;
      if (result.ok) {
        // Preserve existing per-row expansion + status/comments state across
        // refreshes so a background event doesn't collapse an open row.
        const nextRows: Record<string, ApprovalQueueRowSnapshot> = {};
        for (const request of result.data.items) {
          nextRows[request.id] = snapshot.rows[request.id] ?? emptyRow(request);
        }
        snapshot = {
          ...snapshot,
          loading: false,
          refreshing: false,
          list: {
            status: "loaded",
            data: {
              items: result.data.items,
              total: result.data.total,
              limit: result.data.limit,
              offset: result.data.offset,
            },
          },
          rows: nextRows,
          // Drop expandedRequestId if the request is no longer in the page.
          expandedRequestId:
            snapshot.expandedRequestId && snapshot.expandedRequestId in nextRows
              ? snapshot.expandedRequestId
              : null,
        };
      } else {
        const { message, failureType } = extractFailure(result, options.fetchers.classifyFailure);
        snapshot = {
          ...snapshot,
          loading: false,
          refreshing: false,
          list: { status: "error", message, failureType },
        };
        options.onError?.(result.error);
      }
    })();
  }

  function refresh(): void {
    loadList(false);
  }

  function setFilters(next: Partial<ApprovalQueueFilters>): void {
    if (disposed) return;
    snapshot = { ...snapshot, filters: { ...snapshot.filters, ...next } };
    loadList(true);
  }

  function loadCommentsFor(row: ApprovalQueueRowSnapshot): void {
    if (disposed) return;
    const existing = commentControllers.get(row.requestId);
    existing?.abort();
    const ctrl = new AbortController();
    commentControllers.set(row.requestId, ctrl);

    updateRow(row.requestId, (r) => ({
      ...r,
      comments: { status: "loading" },
      commentsTotal: null,
      commentsLoadingMore: false,
    }));

    void (async () => {
      const result = await options.fetchers.listApprovalComments(
        options.connectionId,
        row.migrationId,
        { limit: COMMENTS_PAGE_SIZE, offset: 0 },
        ctrl.signal
      );
      if (disposed) return;
      // If another expand happened during the fetch, the new controller has
      // replaced this one — drop the stale response.
      if (commentControllers.get(row.requestId) !== ctrl) return;
      commentControllers.delete(row.requestId);
      if (result.ok) {
        updateRow(row.requestId, (r) => ({
          ...r,
          comments: { status: "loaded", data: result.data.items },
          commentsTotal: result.data.total,
        }));
      } else {
        const { message, failureType } = extractFailure(result, options.fetchers.classifyFailure);
        updateRow(row.requestId, (r) => ({
          ...r,
          comments: { status: "error", message, failureType },
        }));
      }
    })();
  }

  function loadMoreComments(requestId: string): void {
    if (disposed) return;
    const row = snapshot.rows[requestId];
    if (!row) return;
    if (row.comments.status !== "loaded") return;
    if (row.commentsLoadingMore) return;
    if (row.commentsTotal === null || row.comments.data.length >= row.commentsTotal) return;

    const offset = row.comments.data.length;
    const ctrl = new AbortController();
    commentControllers.get(requestId)?.abort();
    commentControllers.set(requestId, ctrl);

    updateRow(requestId, (r) => ({ ...r, commentsLoadingMore: true }));

    void (async () => {
      const result = await options.fetchers.listApprovalComments(
        options.connectionId,
        row.migrationId,
        { limit: COMMENTS_PAGE_SIZE, offset },
        ctrl.signal
      );
      if (disposed) return;
      if (commentControllers.get(requestId) !== ctrl) return;
      commentControllers.delete(requestId);
      if (result.ok) {
        updateRow(requestId, (r) => ({
          ...r,
          comments:
            r.comments.status === "loaded"
              ? { status: "loaded", data: [...r.comments.data, ...result.data.items] }
              : r.comments,
          commentsTotal: result.data.total,
          commentsLoadingMore: false,
        }));
      } else {
        updateRow(requestId, (r) => ({ ...r, commentsLoadingMore: false }));
        options.onError?.(result.error);
      }
    })();
  }

  function updateRow(
    requestId: string,
    mutate: (row: ApprovalQueueRowSnapshot) => ApprovalQueueRowSnapshot
  ): void {
    const existing = snapshot.rows[requestId];
    if (!existing) return;
    const next = mutate(existing);
    snapshot = { ...snapshot, rows: { ...snapshot.rows, [requestId]: next } };
  }

  function expandRequest(requestId: string): void {
    if (disposed) return;
    const row = snapshot.rows[requestId];
    if (!row) return;

    if (snapshot.expandedRequestId && snapshot.expandedRequestId !== requestId) {
      collapseRow(snapshot.expandedRequestId);
    }

    updateRow(requestId, (r) => ({ ...r, expanded: true }));
    snapshot = { ...snapshot, expandedRequestId: requestId };

    // Start (or reuse) the per-migration status poller. Registry deduplicates,
    // stops on terminal status, and hands updates back through onUpdate.
    if (options.pollRegistry) {
      const poller = options.pollRegistry.register(row.migrationId, (status) => {
        updateRow(requestId, (r) => ({ ...r, status: { status: "loaded", data: status } }));
      });
      poller.start();
    }

    loadCommentsFor(row);
  }

  function collapseRow(requestId: string): void {
    const row = snapshot.rows[requestId];
    if (!row) return;
    updateRow(requestId, (r) => ({ ...r, expanded: false }));
    options.pollRegistry?.deregister(row.migrationId);
    const ctrl = commentControllers.get(requestId);
    ctrl?.abort();
    commentControllers.delete(requestId);
  }

  function collapseRequest(): void {
    if (disposed) return;
    if (!snapshot.expandedRequestId) return;
    collapseRow(snapshot.expandedRequestId);
    snapshot = { ...snapshot, expandedRequestId: null };
  }

  function applyStatusUpdate(migrationId: string, status: MigrationApprovalStatusResponse): void {
    for (const row of Object.values(snapshot.rows)) {
      if (row.migrationId === migrationId) {
        updateRow(row.requestId, (r) => ({
          ...r,
          status: { status: "loaded", data: status },
        }));
      }
    }
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    abortAll();
    for (const unsub of unsubscribers) unsub();
    unsubscribers.length = 0;
    // Registry disposal is the caller's responsibility — the page may share
    // it with the detail panel's own approval widget.
  }

  // Kick off the initial load unless a caller wants to defer it.
  loadList(true);

  return {
    get snapshot() {
      return snapshot;
    },
    refresh,
    setFilters,
    expandRequest,
    collapseRequest,
    loadMoreComments,
    applyStatusUpdate,
    dispose,
  };
}

/**
 * § 4.7.6: resolve a reviewer id to a display name via the workspace members
 * store. When the id no longer maps to a current member (former member),
 * render the human-readable fallback — never expose the raw id.
 */
export function reviewerDisplayName(
  reviewerId: string,
  members: readonly TeamsWorkspaceMember[]
): string {
  const member = members.find((m) => m.user_id === reviewerId);
  return member?.name ?? "Former member";
}

/**
 * Passthrough that turns the poll registry's shape into the fetcher signature
 * expected by callers building a registry from an api instance.
 */
export function createApprovalStatusFetcherFromApi(api: MigrationsApi): ApprovalStatusFetcher {
  return async (connectionId, migrationId, _signal) => {
    const result = await api.approvalStatus(connectionId, migrationId);
    if (!result.ok) throw new Error(result.error.error);
    return result.data;
  };
}

export const APPROVAL_QUEUE_STATUS_FILTERS: readonly MigrationApprovalRequestStatus[] = [
  "pending",
  "approved",
  "rejected",
  "cancelled",
  "expired",
];

export function statusFilterLabel(status: MigrationApprovalRequestStatus | null): string {
  if (status === null) return "All statuses";
  switch (status) {
    case "pending":
      return "Pending";
    case "approved":
      return "Approved";
    case "rejected":
      return "Rejected";
    case "cancelled":
      return "Cancelled";
    case "expired":
      return "Expired";
  }
}
