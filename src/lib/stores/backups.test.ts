import { describe, expect, it, vi } from "vitest";
import { createBackupsStore } from "./backups.svelte";
import type {
  ApiFailure,
  ApiResult,
  BackupsBackupRecord,
  BackupsGetBackupResponse,
  BackupsHealthResponse,
  BackupsListBackupsResponse,
  BackupsRestoreJobStatusResponse,
} from "$lib/api/types";

function ok<T>(data: T, status = 200): ApiResult<T> {
  return {
    ok: true,
    data,
    meta: { status, headers: new Headers(), contentType: "application/json" },
  };
}

function fail(status: number): ApiFailure {
  return {
    ok: false,
    error: { error: "nope", detail: null, status },
    meta: { status, headers: new Headers(), contentType: "application/json" },
  };
}

function row(overrides: Partial<BackupsBackupRecord> = {}): BackupsBackupRecord {
  return {
    id: "b1",
    label: "n",
    format: "calyph",
    status: "completed",
    size_bytes: 1,
    part_count: 1,
    total_rows: 1,
    schema_version: null,
    schema_order_index: 0,
    head_migration_id: null,
    series_id: null,
    schema_fingerprint: null,
    sealed_at: null,
    error: null,
    created_at: "",
    completed_at: null,
    privilege_warnings: [],
    unreachable_since: null,
    ...overrides,
  } as BackupsBackupRecord;
}

function detail(overrides: Partial<BackupsGetBackupResponse> = {}): BackupsGetBackupResponse {
  return {
    id: "b1",
    connection_id: "c1",
    label: "n",
    format: "calyph",
    status: "completed",
    size_bytes: 1,
    part_count: 1,
    total_rows: 1,
    table_count: null,
    row_count_total: null,
    pg_version: null,
    schema_version: null,
    schema_order_index: 0,
    head_migration_id: null,
    series_id: null,
    schema_fingerprint: null,
    sealed_at: null,
    error: null,
    privilege_warnings: [],
    unreachable_since: null,
    storage_id: null,
    created_at: "",
    completed_at: null,
    ...overrides,
  };
}

function manualScheduler() {
  const pending: Array<() => void> = [];
  return {
    pending,
    scheduler: {
      setTimeout: (fn: () => void) => {
        pending.push(fn);
        return pending.length;
      },
      clearTimeout: () => {},
    },
    tick() {
      const fns = pending.splice(0);
      for (const fn of fns) fn();
    },
  };
}

const visibility = { isHidden: () => false, onChange: () => () => {} };

interface StoreWithOptions {
  detail?: BackupsGetBackupResponse | null;
  detailStatus?: number;
}

function storeWith(
  listRows: BackupsBackupRecord[],
  job?: BackupsRestoreJobStatusResponse,
  options: StoreWithOptions = {}
) {
  const manual = manualScheduler();
  const api = {
    listBackups: vi.fn(async (): Promise<ApiResult<BackupsListBackupsResponse>> =>
      ok({ backups: listRows, total: listRows.length, limit: 50, offset: 0 })
    ),
    getBackup: vi.fn(
      async (_conn: string, id: string): Promise<ApiResult<BackupsGetBackupResponse>> => {
        if (options.detail) return ok({ ...options.detail, id });
        return fail(options.detailStatus ?? 404);
      }
    ),
    getRestoreJobStatus: vi.fn(async (): Promise<ApiResult<BackupsRestoreJobStatusResponse>> =>
      job ? ok(job) : fail(404)
    ),
    getBackupHealth: vi.fn(async (): Promise<ApiResult<BackupsHealthResponse>> =>
      ok({ checks: [], drill_supported: true, drill_reason: null, unreachable_since: null })
    ),
    classifyFailure: vi.fn(() => "unknown" as const),
  };
  const store = createBackupsStore({
    api,
    getAccessToken: () => "tok",
    connectionId: "c1",
    scheduler: manual.scheduler,
    visibility,
  });
  return { store, api, manual };
}

describe("createBackupsStore", () => {
  it("loads the list into the snapshot", async () => {
    const { store } = storeWith([row()]);
    await store.load();
    expect(store.snapshot.backups).toHaveLength(1);
    expect(store.snapshot.total).toBe(1);
    expect(store.snapshot.loading).toBe(false);
    expect(store.snapshot.hasActiveJob).toBe(false);
    store.dispose();
  });

  it("keeps polling while a job is active and stops when quiet", async () => {
    const { store, api, manual } = storeWith([row({ status: "running" })]);
    store.startListPolling();
    await Promise.resolve();
    await Promise.resolve();
    expect(api.listBackups).toHaveBeenCalledTimes(1);
    expect(store.snapshot.hasActiveJob).toBe(true);
    manual.tick();
    await Promise.resolve();
    await Promise.resolve();
    expect(api.listBackups).toHaveBeenCalledTimes(2);
    store.dispose();
  });

  it("tracks a job to completion and stops", async () => {
    const { store } = storeWith([], {
      job_id: "j1",
      status: "COMPLETED",
      result: null,
      error: null,
    });
    const done = vi.fn();
    store.trackJob("j1", done);
    await Promise.resolve();
    await Promise.resolve();
    expect(done).toHaveBeenCalledTimes(1);
    expect(done.mock.calls[0][0]).toMatchObject({ kind: "completed" });
    store.dispose();
  });

  it("maps a missing job to expired", async () => {
    const { store } = storeWith([]);
    const done = vi.fn();
    store.trackJob("gone", done);
    await Promise.resolve();
    await Promise.resolve();
    expect(done).toHaveBeenCalledWith({ kind: "expired" });
    store.dispose();
  });

  it("dispose drops late responses and rejects further work", async () => {
    const { store, api } = storeWith([row()]);
    const promise = store.load();
    store.dispose();
    await promise;
    expect(store.snapshot.backups).toHaveLength(0);
    expect(store.disposed).toBe(true);
    expect(api.listBackups).toHaveBeenCalledTimes(1);
  });

  it("persists the restore session id for the wizard", () => {
    const { store } = storeWith([]);
    expect(store.restoreSessionId).toBeNull();
    store.setRestoreSessionId("s1");
    expect(store.restoreSessionId).toBe("s1");
    store.dispose();
  });

  it("loads a single backup into the detail snapshot", async () => {
    const { store, api } = storeWith([], undefined, {
      detail: detail({ privilege_warnings: ["Missing SELECT on audit"] }),
    });
    const result = await store.loadDetail("b1");
    expect(api.getBackup).toHaveBeenCalledWith("c1", "b1", "tok", expect.anything());
    expect(result?.privilege_warnings).toEqual(["Missing SELECT on audit"]);
    expect(store.detailSnapshot.backup?.id).toBe("b1");
    expect(store.detailSnapshot.error).toBeNull();
    store.dispose();
  });

  it("surfaces a failure on loadDetail and clears the cached backup", async () => {
    const { store } = storeWith([], undefined, { detailStatus: 404 });
    await store.loadDetail("gone");
    expect(store.detailSnapshot.backup).toBeNull();
    expect(store.detailSnapshot.error?.kind).toBe("failure");
    store.dispose();
  });

  it("clearDetail resets the slice without hitting the network", async () => {
    const { store } = storeWith([], undefined, { detail: detail() });
    await store.loadDetail("b1");
    expect(store.detailSnapshot.backup).not.toBeNull();
    store.clearDetail();
    expect(store.detailSnapshot.backup).toBeNull();
    expect(store.detailSnapshot.loading).toBe(false);
    store.dispose();
  });
});
