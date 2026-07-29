import type { MigrationsApi } from "$lib/api/engine/migrations";
import type { ApiFailure, ApiResult, MigrationFailureType } from "$lib/api/types";
import { classifyMigrationFailure, type MigrationRecoveryMetadata } from "./recovery";

export interface MigrationStateContext {
  readonly workspaceSlug: string;
  readonly connectionId: string;
  readonly api: MigrationsApi;
  readonly getToken: () => string | null | Promise<string | null>;
}

export type MigrationAsyncStatus = "idle" | "loading" | "success" | "empty" | "blocked" | "error";

export interface MigrationAsyncState<T> {
  status: MigrationAsyncStatus;
  data: T | null;
  error: MigrationApiFailure | null;
}

export interface MigrationApiFailure {
  readonly failure: ApiFailure;
  readonly type: MigrationFailureType;
  readonly recovery: MigrationRecoveryMetadata;
}

export interface MigrationBackendBlocker {
  readonly type: MigrationFailureType;
  readonly recovery: MigrationRecoveryMetadata;
  readonly message: string;
  readonly nextActions: readonly string[];
  readonly failure: ApiFailure;
}

export interface DisposableMigrationState {
  readonly disposed: boolean;
  dispose(): void;
}

export function createMigrationAsyncState<T>(data: T | null = null): MigrationAsyncState<T> {
  return { status: "idle", data, error: null };
}

export async function migrationToken(ctx: MigrationStateContext): Promise<string | null> {
  return ctx.getToken();
}

export function migrationFailure(
  ctx: MigrationStateContext,
  failure: ApiFailure
): MigrationApiFailure {
  const recovery = classifyMigrationFailure(ctx.api, failure);
  return { failure, type: recovery.type, recovery };
}

export function migrationBlocker(
  ctx: MigrationStateContext,
  failure: ApiFailure
): MigrationBackendBlocker {
  const detail = failure.error.detail;
  const typed = migrationFailure(ctx, failure);
  const message =
    detail &&
    typeof detail === "object" &&
    !Array.isArray(detail) &&
    "message" in detail &&
    typeof detail.message === "string"
      ? detail.message
      : failure.error.error;
  const nextActions =
    detail &&
    typeof detail === "object" &&
    !Array.isArray(detail) &&
    "next_actions" in detail &&
    Array.isArray(detail.next_actions)
      ? detail.next_actions.filter((action): action is string => typeof action === "string")
      : [];
  return { type: typed.type, recovery: typed.recovery, message, nextActions, failure };
}

export function isApiFailure<T>(result: ApiResult<T>): result is ApiFailure {
  return !result.ok;
}

export function createAbortScope() {
  let controller: AbortController | null = null;
  return {
    next() {
      controller?.abort();
      controller = new AbortController();
      return controller;
    },
    abort() {
      controller?.abort();
      controller = null;
    },
  };
}
