import type {
  ApiFailure,
  ApiResult,
  ExportMigrationResponse,
} from "$lib/api/types";
import type { MigrationsApi } from "$lib/api/engine/migrations";
import type { MigrationRecoveryKey } from "./failure-recovery";

/**
 * "Export as Alembic" action for surface map § 4.3 (detail panel action;
 * timeline row action). Owns the GET-and-download flow end-to-end so both
 * callers share one failure-classification path and one download side-effect.
 *
 * Not a modal — there is no submit step, no idempotency key. The GET is safe
 * to repeat, and the API doc's "trigger browser file download via Blob URL"
 * is the entire client-side contract.
 */

export type MigrationExportPhase =
  | { kind: "idle" }
  | { kind: "loading"; migrationId: string }
  | { kind: "success"; migrationId: string; filename: string }
  | {
      kind: "error";
      migrationId: string;
      failureType: MigrationRecoveryKey;
      failure: ApiFailure;
    };

export interface MigrationExportSnapshot {
  phase: MigrationExportPhase;
}

export type MigrationExportFetcher = (
  connectionId: string,
  migrationId: string,
  signal: AbortSignal
) => Promise<ApiResult<ExportMigrationResponse>>;

export type MigrationExportClassify = (
  failure: ApiFailure
) => MigrationRecoveryKey | "not_found";

/**
 * DOM seam kept behind an interface so the tests, which run under Node without
 * jsdom (see vitest.config.ts), stay green without polyfilling Blob / URL /
 * document. Production defaults resolve to the real browser globals.
 */
export interface MigrationExportAdapters {
  createBlob: (parts: BlobPart[], options: BlobPropertyBag) => Blob;
  createObjectURL: (blob: Blob) => string;
  revokeObjectURL: (url: string) => void;
  triggerDownload: (url: string, filename: string) => void;
}

export interface MigrationExportOptions {
  fetch: MigrationExportFetcher;
  classifyFailure: MigrationExportClassify;
  /** Injectable DOM seam; defaults to browser globals when omitted. */
  adapters?: MigrationExportAdapters;
  /** Non-abort transport errors surface here so callers can log/toast. */
  onError?: (err: unknown) => void;
}

export interface MigrationExportAction {
  readonly snapshot: MigrationExportSnapshot;
  run(connectionId: string, migrationId: string): Promise<void>;
  /** Drop error/success state back to idle without cancelling anything. */
  reset(): void;
  dispose(): void;
}

/**
 * Alembic exports are Python source. The API doc lists `content_type` as
 * optional; when the server omits it we still want a stable MIME so the
 * browser saves the file with a useful default and doesn't render it inline.
 */
const DEFAULT_CONTENT_TYPE = "text/x-python; charset=utf-8";

export function downloadMigrationExport(
  response: ExportMigrationResponse,
  adapters: MigrationExportAdapters = defaultAdapters()
): void {
  const blob = adapters.createBlob([response.content], {
    type: response.content_type ?? DEFAULT_CONTENT_TYPE,
  });
  const url = adapters.createObjectURL(blob);
  try {
    adapters.triggerDownload(url, response.filename);
  } finally {
    adapters.revokeObjectURL(url);
  }
}

export function createMigrationExportAction(
  options: MigrationExportOptions
): MigrationExportAction {
  const adapters = options.adapters ?? defaultAdapters();
  let snapshot = $state<MigrationExportSnapshot>({ phase: { kind: "idle" } });

  let controller: AbortController | null = null;
  let disposed = false;

  async function run(connectionId: string, migrationId: string): Promise<void> {
    if (disposed) return;
    // A second click while a fetch for the same id is still in flight is
    // treated as a no-op — the download will fire when the first one lands.
    if (snapshot.phase.kind === "loading" && snapshot.phase.migrationId === migrationId) {
      return;
    }

    controller?.abort();
    const localController = new AbortController();
    controller = localController;
    snapshot = { phase: { kind: "loading", migrationId } };

    try {
      const result = await options.fetch(connectionId, migrationId, localController.signal);
      if (disposed || localController.signal.aborted) return;
      if (result.ok) {
        downloadMigrationExport(result.data, adapters);
        snapshot = {
          phase: { kind: "success", migrationId, filename: result.data.filename },
        };
        return;
      }
      const classified = options.classifyFailure(result);
      snapshot = {
        phase: {
          kind: "error",
          migrationId,
          failureType: classified === "not_found" ? "migration_not_found" : classified,
          failure: result,
        },
      };
    } catch (err) {
      if (localController.signal.aborted) return;
      if (disposed) return;
      snapshot = {
        phase: {
          kind: "error",
          migrationId,
          failureType: "unknown",
          failure: transportFailure(err),
        },
      };
      options.onError?.(err);
    } finally {
      if (controller === localController) controller = null;
    }
  }

  function reset(): void {
    if (disposed) return;
    if (snapshot.phase.kind === "loading") return;
    snapshot = { phase: { kind: "idle" } };
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    controller?.abort();
    controller = null;
  }

  return {
    get snapshot() {
      return snapshot;
    },
    run,
    reset,
    dispose,
  };
}

/**
 * Thin wrapper for callers that already hold a `MigrationsApi` instance —
 * mirrors the `createXFetchersFromApi` pattern used by every other module in
 * this folder so tests can bypass the adapter.
 */
export function createExportFetcherFromApi(api: MigrationsApi): MigrationExportFetcher {
  return (connectionId, migrationId) => api.export(connectionId, migrationId);
}

function defaultAdapters(): MigrationExportAdapters {
  return {
    createBlob: (parts, options) => new Blob(parts, options),
    createObjectURL: (blob) => URL.createObjectURL(blob),
    revokeObjectURL: (url) => URL.revokeObjectURL(url),
    triggerDownload: (url, filename) => {
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      a.remove();
    },
  };
}

function transportFailure(err: unknown): ApiFailure {
  return {
    ok: false,
    error: {
      error: "transport_error",
      detail: err instanceof Error ? err.message : "Network error",
      status: 0,
    },
    meta: { status: 0, headers: new Headers(), contentType: "" },
  };
}
