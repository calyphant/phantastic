import { createQuery, useQueryClient } from "@tanstack/svelte-query";
import {
  browserClient,
  getApplyStatus,
  workspace,
  type ApplyStatusResponse,
  type MigrationResponse,
} from "#lib/api/index.ts";
import type { LeaseView } from "#lib/domain/migrations/actions.ts";
import { onReconnect, subscribe } from "#lib/features/realtime/dispatch.ts";
import { migrationsKeys } from "./keys.ts";

// The connection's apply lease (Phase 6 task 12, D8). Applying is true when the last read of
// `apply-status` says so, when a `migration_apply_started` frame arrived after that read, or when
// a loaded row's `apply_lease_state.applying` is true. The lease is never assumed over: a finishing
// frame re-reads `apply-status` (the realtime map invalidates it), as do focus and a reconnect. No
// timer polls it (guide rule 7).

/** A `migration_apply_started` frame, as far as the lease needs it. */
export interface StartedFrame {
  version: string | null;
  /** When it arrived, on `Date.now()`, to compare with the last read. */
  at: number;
}

export interface LeaseInputs {
  status: ApplyStatusResponse | undefined;
  /** When `status` was read, on `Date.now()`; 0 when it has not been. */
  statusAt: number;
  started: StartedFrame | null;
  rows: readonly Pick<MigrationResponse, "apply_lease_state">[];
}

/** Join the three sources into what the pages show (pure, so it is specced on its own). */
export function combineLease({ status, statusAt, started, rows }: LeaseInputs): LeaseView {
  if (status?.applying) {
    return {
      applying: true,
      migrationVersion: status.migration_version ?? null,
      startedAt: status.started_at ?? null,
    };
  }
  if (started && started.at > statusAt) {
    return { applying: true, migrationVersion: started.version, startedAt: null };
  }
  const held = rows.find((row) => row.apply_lease_state?.applying)?.apply_lease_state;
  if (held) {
    return {
      applying: true,
      migrationVersion: held.migration_version,
      startedAt: held.started_at,
    };
  }
  return { applying: false };
}

export interface ConnectionLease {
  readonly view: LeaseView;
  /** The lease's `task_id` when it is held by this tab's own queued apply (D13). */
  readonly ownTask: boolean;
  /** Remember the `task_id` of this tab's `202`. */
  claim(taskId: string): void;
}

export function connectionLease(
  input: () => {
    workspaceId: string;
    connectionId: string;
    rows: readonly Pick<MigrationResponse, "apply_lease_state">[];
    seed?: { data: ApplyStatusResponse; loadedAt: number } | null;
  }
): ConnectionLease {
  const queryClient = useQueryClient();
  const scope = $derived(workspace(input().workspaceId));
  const query = createQuery(() => {
    const { connectionId, seed } = input();
    return {
      queryKey: migrationsKeys.applyStatus(scope, connectionId),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        getApplyStatus(browserClient(scope), connectionId, signal),
      // Read again on every focus: a lease may have started or ended while the tab was away.
      staleTime: 0,
      refetchOnWindowFocus: "always" as const,
      ...(seed
        ? { initialData: seed.data, initialDataUpdatedAt: Math.min(seed.loadedAt, Date.now()) }
        : {}),
    };
  });

  let started = $state<StartedFrame | null>(null);
  let ownTaskId = $state<string | null>(null);

  $effect(() => {
    const { workspaceId, connectionId } = input();
    const where = { workspaceId, connectionId };
    const offStarted = subscribe("migration_apply_started", where, (event) => {
      started = { version: event.migration_version, at: Date.now() };
    });
    // Frames sent while the socket was away were missed: read the lease again.
    const offReconnect = onReconnect(workspaceId, () => {
      void queryClient.invalidateQueries({
        queryKey: migrationsKeys.applyStatus(workspace(workspaceId), connectionId),
      });
    });
    return () => {
      offStarted();
      offReconnect();
    };
  });

  const view = $derived(
    combineLease({
      status: query.data,
      statusAt: query.dataUpdatedAt,
      started,
      rows: input().rows,
    })
  );

  return {
    get view() {
      return view;
    },
    get ownTask() {
      if (!ownTaskId) return false;
      return input().rows.some((row) => row.apply_lease_state?.task_id === ownTaskId);
    },
    claim(taskId: string) {
      ownTaskId = taskId;
    },
  };
}
