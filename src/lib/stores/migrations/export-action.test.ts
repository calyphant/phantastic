import { describe, it, expect, vi } from "vitest";
import type {
  ApiFailure,
  ApiResult,
  ApiSuccess,
  ExportMigrationResponse,
} from "$lib/api/types";
import {
  createMigrationExportAction,
  downloadMigrationExport,
  type MigrationExportAdapters,
  type MigrationExportFetcher,
} from "./export-action.svelte";
import type { MigrationRecoveryKey } from "./failure-recovery";

interface StubBlob {
  parts: BlobPart[];
  type: string;
}

interface DownloadCall {
  url: string;
  filename: string;
  revoked: boolean;
}

function createStubAdapters() {
  const blobs: StubBlob[] = [];
  const downloads: DownloadCall[] = [];
  let seq = 0;
  const revoked: string[] = [];

  const adapters: MigrationExportAdapters = {
    createBlob: (parts, options) => {
      const blob: StubBlob = { parts, type: options.type ?? "" };
      blobs.push(blob);
      return blob as unknown as Blob;
    },
    createObjectURL: () => {
      const url = `blob:mock-${++seq}`;
      // Attach the URL to the pending download record only when trigger fires;
      // creation is separate from trigger in the production path.
      downloads.push({ url, filename: "", revoked: false });
      return url;
    },
    revokeObjectURL: (url) => {
      revoked.push(url);
      const record = downloads.find((d) => d.url === url);
      if (record) record.revoked = true;
    },
    triggerDownload: (url, filename) => {
      const record = downloads.find((d) => d.url === url);
      if (record) record.filename = filename;
    },
  };

  return { adapters, blobs, downloads, revoked };
}

function okResponse(overrides: Partial<ExportMigrationResponse> = {}): ApiSuccess<ExportMigrationResponse> {
  return {
    ok: true,
    data: {
      filename: "20260101_000000_add_users.py",
      content: "# alembic file\n",
      ...overrides,
    },
    meta: { status: 200, headers: new Headers(), contentType: "application/json" },
  };
}

function failureResponse(
  status: number,
  code = "http_error",
  detail: unknown = { code: "http_error", message: "boom" }
): ApiFailure {
  return {
    ok: false,
    error: { error: code, detail: detail as never, status, request_id: "req-1" },
    meta: { status, headers: new Headers(), contentType: "application/json" },
  };
}

function classifyFactory(map: Record<number, MigrationRecoveryKey | "not_found">) {
  return (f: ApiFailure): MigrationRecoveryKey | "not_found" => map[f.meta.status] ?? "unknown";
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

describe("downloadMigrationExport", () => {
  it("creates a blob with the payload and triggers a browser download", () => {
    const { adapters, blobs, downloads, revoked } = createStubAdapters();

    downloadMigrationExport(
      { filename: "m.py", content: "print('hi')", content_type: "text/x-python" },
      adapters
    );

    expect(blobs).toHaveLength(1);
    expect(blobs[0].parts).toEqual(["print('hi')"]);
    expect(blobs[0].type).toBe("text/x-python");
    expect(downloads).toHaveLength(1);
    expect(downloads[0].filename).toBe("m.py");
    expect(revoked).toEqual([downloads[0].url]);
  });

  it("falls back to a Python content type when the server omits one", () => {
    const { adapters, blobs } = createStubAdapters();
    downloadMigrationExport({ filename: "m.py", content: "" }, adapters);
    expect(blobs[0].type).toBe("text/x-python; charset=utf-8");
  });
});

describe("createMigrationExportAction", () => {
  function build(fetch: MigrationExportFetcher) {
    const { adapters, downloads } = createStubAdapters();
    const action = createMigrationExportAction({
      fetch,
      classifyFailure: classifyFactory({ 404: "migration_not_found", 403: "insufficient_role" }),
      adapters,
    });
    return { action, downloads };
  }

  it("starts idle", () => {
    const { action } = build(vi.fn());
    expect(action.snapshot.phase.kind).toBe("idle");
    action.dispose();
  });

  it("fetches, downloads, and transitions to success", async () => {
    const fetch = vi.fn<MigrationExportFetcher>().mockResolvedValue(okResponse());
    const { action, downloads } = build(fetch);

    const run = action.run("conn-1", "mig-1");
    expect(action.snapshot.phase).toEqual({ kind: "loading", migrationId: "mig-1" });
    await run;

    expect(fetch).toHaveBeenCalledWith("conn-1", "mig-1", expect.any(AbortSignal));
    expect(downloads).toHaveLength(1);
    expect(downloads[0].filename).toBe("20260101_000000_add_users.py");
    expect(action.snapshot.phase).toMatchObject({
      kind: "success",
      migrationId: "mig-1",
      filename: "20260101_000000_add_users.py",
    });
  });

  it("maps 404 to migration_not_found without triggering a download", async () => {
    const fetch = vi.fn<MigrationExportFetcher>().mockResolvedValue(failureResponse(404));
    const { action, downloads } = build(fetch);
    await action.run("conn-1", "mig-1");
    expect(downloads).toHaveLength(0);
    expect(action.snapshot.phase).toMatchObject({
      kind: "error",
      failureType: "migration_not_found",
      migrationId: "mig-1",
    });
  });

  it("classifies non-404 domain failures through the injected classifier", async () => {
    const fetch = vi.fn<MigrationExportFetcher>().mockResolvedValue(failureResponse(403));
    const { action } = build(fetch);
    await action.run("conn-1", "mig-1");
    expect(action.snapshot.phase).toMatchObject({
      kind: "error",
      failureType: "insufficient_role",
    });
  });

  it("marks unclassified transport errors as unknown", async () => {
    const fetch = vi.fn<MigrationExportFetcher>().mockRejectedValue(new Error("network down"));
    const { action } = build(fetch);
    await action.run("conn-1", "mig-1");
    expect(action.snapshot.phase).toMatchObject({
      kind: "error",
      failureType: "unknown",
    });
    if (action.snapshot.phase.kind === "error") {
      expect(action.snapshot.phase.failure.error.detail).toBe("network down");
    }
  });

  it("dedupes rapid clicks on the same migration id", async () => {
    let resolveFirst: (v: ApiResult<ExportMigrationResponse>) => void = () => {};
    const fetch = vi
      .fn<MigrationExportFetcher>()
      .mockImplementationOnce(
        () =>
          new Promise<ApiResult<ExportMigrationResponse>>((res) => {
            resolveFirst = res;
          })
      );

    const { action, downloads } = build(fetch);
    void action.run("conn-1", "mig-1");
    void action.run("conn-1", "mig-1"); // second click while loading — ignored
    expect(fetch).toHaveBeenCalledTimes(1);

    resolveFirst(okResponse());
    await flush();
    expect(downloads).toHaveLength(1);
  });

  it("aborts an in-flight run when a different migration id is requested", async () => {
    let firstSignal: AbortSignal | null = null;
    const fetch = vi
      .fn<MigrationExportFetcher>()
      .mockImplementationOnce(
        (_c, _m, signal) =>
          new Promise<ApiResult<ExportMigrationResponse>>(() => {
            firstSignal = signal;
          })
      )
      .mockResolvedValueOnce(okResponse({ filename: "second.py" }));

    const { action, downloads } = build(fetch);
    void action.run("conn-1", "mig-1");
    await action.run("conn-1", "mig-2");

    expect((firstSignal as AbortSignal | null)?.aborted).toBe(true);
    expect(downloads).toHaveLength(1);
    expect(downloads[0].filename).toBe("second.py");
    expect(action.snapshot.phase).toMatchObject({ kind: "success", migrationId: "mig-2" });
  });

  it("reset() returns from an error to idle", async () => {
    const fetch = vi.fn<MigrationExportFetcher>().mockResolvedValue(failureResponse(500));
    const { action } = build(fetch);
    await action.run("conn-1", "mig-1");
    expect(action.snapshot.phase.kind).toBe("error");
    action.reset();
    expect(action.snapshot.phase.kind).toBe("idle");
  });

  it("reset() is a no-op while a fetch is still in flight", async () => {
    const fetch = vi
      .fn<MigrationExportFetcher>()
      .mockImplementation(() => new Promise<ApiResult<ExportMigrationResponse>>(() => {}));
    const { action } = build(fetch);
    void action.run("conn-1", "mig-1");
    action.reset();
    expect(action.snapshot.phase.kind).toBe("loading");
    action.dispose();
  });

  it("dispose() aborts the in-flight run and drops later resolutions", async () => {
    let capturedSignal: AbortSignal | null = null;
    let resolve: (v: ApiResult<ExportMigrationResponse>) => void = () => {};
    const fetch = vi.fn<MigrationExportFetcher>().mockImplementation(
      (_c, _m, signal) =>
        new Promise<ApiResult<ExportMigrationResponse>>((res) => {
          capturedSignal = signal;
          resolve = res;
        })
    );

    const { action, downloads } = build(fetch);
    void action.run("conn-1", "mig-1");
    action.dispose();
    expect((capturedSignal as AbortSignal | null)?.aborted).toBe(true);

    resolve(okResponse());
    await flush();
    expect(downloads).toHaveLength(0);
  });
});
