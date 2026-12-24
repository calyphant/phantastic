import type {
  ApiError,
  ApplyBlockedNextActionView,
  ApplyLeaseStateView,
  InsufficientRoleDetail,
  MigrationApplyBlockedDetail,
  MigrationResponse,
  PromotionRunResponse,
  RawAnswer,
  SchemaChangeResult,
} from "#lib/api/index.ts";

// One reader for every answer an apply-shaped write can give (Phase 6 D10, D11, D15): apply,
// apply all, rollback, rollback-to, rewind apply and promotion apply. The wire answer is a union
// across statuses and bodies; this narrows it into one tagged result the flow switches on, so no
// component reads a raw body. It decides nothing the server did not say.

/** A confirmation the server issued: the same shape `ConfirmTokenHold.hold` takes (F8). */
export interface ApplyChallenge {
  token: string;
  expiresInSeconds: number;
  receivedAt: number;
  message: string | null;
  riskLevel: string | null;
  riskReasons: string[];
}

type NextActionCode = ApplyBlockedNextActionView["code"];

/**
 * What the console does with each typed `next_actions` code (D10). Typed over the generated enum,
 * so a code the backend adds fails `pnpm check` until it is placed. `label` shows the server's
 * label only.
 */
const NEXT_ACTION_EFFECT = {
  provide_confirmation: "confirm",
  provide_backup: "backup",
  retry_with_new_key: "new_key",
  apply_parent: "first_pending",
  apply_predecessors: "first_pending",
  rollback_head_first: "head",
  // A rollback the record itself refuses (2026-12-13): the server's label names what to do
  // first (drop the dependents, restore the backup), and the flow's Try again retries.
  drop_dependents: "label",
  restore_backup: "label",
  retry_rollback_to: "label",
  // No reviewer pool can meet the policy's count: the policy page is where it is fixed.
  update_governance_policy: "label",
  review_conflicts: "conflicts",
  resolve_conflicts: "conflicts",
  wait_for_apply: "lease",
  fix_sql: "label",
  review_blocker: "label",
  review_projected_validation: "label",
  resolve_projected_chain: "label",
} as const satisfies Record<NextActionCode, string>;

type NextActionEffect = (typeof NEXT_ACTION_EFFECT)[NextActionCode] | "label";

interface NextAction {
  code: string;
  label: string;
  effect: NextActionEffect;
}

type BlockedCode = MigrationApplyBlockedDetail["code"];

export type ApplyAnswer =
  /** `200`: the applied row, or rows for apply all and rollback-to. */
  | { kind: "applied"; rows: MigrationResponse[] }
  /**
   * `200` from the registry (a migration born from a schema change): the row is refetched by its
   * `migration_id`. A challenge, when the answer carries one, is confirmed as D11 does.
   */
  | {
      kind: "registry";
      result: SchemaChangeResult;
      migrationId: string | null;
      challenge: ApplyChallenge | null;
    }
  /** `202`: the job passed every gate; its outcome arrives as a frame (D13). */
  | { kind: "queued"; taskId: string; count: number | null }
  /**
   * `200` from promotion apply: the run itself, whose status the wizard reads (D27). The
   * component refetches it; the frames move its items.
   */
  | { kind: "promotion_run"; run: PromotionRunResponse }
  /** `409` with `MigrationApplyBlockedDetail`. */
  | {
      kind: "blocked";
      code: BlockedCode | string;
      message: string;
      challenge: ApplyChallenge | null;
      lease: ApplyLeaseStateView | null;
      nextWindowStartsAt: string | null;
      predecessors: number;
      conflicts: MigrationApplyBlockedDetail["conflicts"];
      nextActions: NextAction[];
      warnings: string[];
    }
  | { kind: "rollback_to_not_allowed"; message: string }
  /** The three idempotency codes: the dialog's key is closed and the person confirms again (D15). */
  | { kind: "stale_key"; code: string; message: string }
  | { kind: "role"; detail: InsufficientRoleDetail | null; message: string }
  | {
      kind: "access";
      code: "READ_ONLY_CONNECTION" | "ACCESS_UNVERIFIED" | "INSUFFICIENT_PRIVILEGES";
      hint: string | null;
      missingPrivileges: string[];
      message: string;
    }
  /** Any other refusal: its code and the server's words, never "Something went wrong" (D31). */
  | { kind: "refused"; status: number; code: string; message: string };

const STALE_KEY = new Set([
  "STALE_IDEMPOTENCY_KEY",
  "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST_HASH",
  "CONCURRENT_STATE_TRANSITION_CONFLICT",
]);
const ACCESS = new Set(["READ_ONLY_CONNECTION", "ACCESS_UNVERIFIED", "INSUFFICIENT_PRIVILEGES"]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

function challengeIn(warnings: unknown, receivedAt: number, risk?: Partial<ApplyChallenge>) {
  if (!Array.isArray(warnings)) return null;
  for (const warning of warnings) {
    if (!isRecord(warning) || warning.code !== "CONFIRMATION_CHALLENGE") continue;
    const token = warning.confirm_token;
    const seconds = warning.expires_in_seconds;
    if (typeof token !== "string" || token.length === 0) continue;
    if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) continue;
    return {
      token,
      expiresInSeconds: seconds,
      receivedAt,
      message: risk?.message ?? null,
      riskLevel: risk?.riskLevel ?? null,
      riskReasons: risk?.riskReasons ?? [],
    } satisfies ApplyChallenge;
  }
  return null;
}

function nextActions(value: unknown): NextAction[] {
  if (!Array.isArray(value)) return [];
  const out: NextAction[] = [];
  for (const item of value) {
    if (!isRecord(item) || typeof item.code !== "string") continue;
    const effect: NextActionEffect = Object.hasOwn(NEXT_ACTION_EFFECT, item.code)
      ? NEXT_ACTION_EFFECT[item.code as NextActionCode]
      : "label";
    out.push({ code: item.code, label: text(item.label) ?? item.code, effect });
  }
  return out;
}

/** Warning messages other than the challenge, in the server's words. */
function warningMessages(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(isRecord)
    .filter((warning) => warning.code !== "CONFIRMATION_CHALLENGE")
    .map((warning) => text(warning.message))
    .filter((message): message is string => message !== null);
}

function isSchemaChangeResult(data: unknown): data is SchemaChangeResult {
  // A migration row has `version`; a registry answer has `sql` as a list and a `status` of its own.
  return isRecord(data) && Array.isArray(data.sql) && "status" in data && !("version" in data);
}

function isMigration(data: unknown): data is MigrationResponse {
  return isRecord(data) && typeof data.id === "string" && typeof data.version === "string";
}

/**
 * A promotion run: the two connections and the items give it away — no migration row carries
 * them. `status` is the generated run status, checked loosely here because a newer server may
 * add one before this build knows it.
 */
function isPromotionRun(data: unknown): data is PromotionRunResponse {
  return (
    isRecord(data) &&
    typeof data.id === "string" &&
    typeof data.source_connection_id === "string" &&
    typeof data.target_connection_id === "string" &&
    typeof data.status === "string" &&
    Array.isArray(data.items)
  );
}

function fromSuccess(status: number, data: unknown, receivedAt: number): ApplyAnswer {
  if (status === 202 && isRecord(data) && typeof data.task_id === "string") {
    return {
      kind: "queued",
      taskId: data.task_id,
      count: typeof data.count === "number" ? data.count : null,
    };
  }
  if (Array.isArray(data)) return { kind: "applied", rows: data.filter(isMigration) };
  if (isMigration(data)) return { kind: "applied", rows: [data] };
  if (isPromotionRun(data)) return { kind: "promotion_run", run: data };
  if (isSchemaChangeResult(data)) {
    return {
      kind: "registry",
      result: data,
      migrationId: text((data as { migration_id?: unknown }).migration_id),
      challenge: challengeIn(data.warnings, receivedAt, {
        message: text(data.message),
        riskLevel: text(data.risk_level),
        riskReasons: strings(data.risk_reasons),
      }),
    };
  }
  return { kind: "refused", status, code: "unknown", message: "" };
}

function fromError(error: ApiError, receivedAt: number): ApplyAnswer {
  const body = isRecord(error.body) ? error.body : {};
  const detail = isRecord(error.detail) ? error.detail : {};
  const message = text(detail.message) ?? text(body.error) ?? error.message;

  if (error.status === 409 && detail.code === "ROLLBACK_TO_NOT_ALLOWED") {
    return { kind: "rollback_to_not_allowed", message };
  }
  if (STALE_KEY.has(error.code)) return { kind: "stale_key", code: error.code, message };
  if (error.status === 409 && error.code === "PROMOTION_ENVIRONMENT_POLICY_CONFIRMATION_REQUIRED") {
    // One token for the whole run (D11): the challenge rides in `detail.warnings`, not in a
    // `status: "blocked"` body, so the blocked shape below never sees it.
    return {
      kind: "blocked",
      code: error.code,
      message,
      challenge: challengeIn(detail.warnings, receivedAt, { message }),
      lease: null,
      nextWindowStartsAt: null,
      predecessors: 0,
      conflicts: [],
      nextActions: nextActions(detail.next_actions),
      warnings: warningMessages(detail.warnings),
    };
  }
  if (error.status === 409 && detail.status === "blocked") {
    const lease = isRecord(detail.apply_lease_state)
      ? (detail.apply_lease_state as unknown as ApplyLeaseStateView)
      : null;
    const window = isRecord(detail.next_window) ? detail.next_window : null;
    return {
      kind: "blocked",
      code: text(detail.code) ?? error.code,
      message,
      challenge: challengeIn(detail.warnings, receivedAt, { message }),
      lease,
      nextWindowStartsAt: text(window?.next_start_at),
      predecessors:
        typeof detail.pending_predecessor_count === "number" ? detail.pending_predecessor_count : 0,
      conflicts: Array.isArray(detail.conflicts)
        ? (detail.conflicts as MigrationApplyBlockedDetail["conflicts"])
        : [],
      nextActions: nextActions(detail.next_actions),
      warnings: warningMessages(detail.warnings),
    };
  }
  if (error.status === 403 && error.code === "INSUFFICIENT_ROLE") {
    const roles = isRecord(detail) && Array.isArray(detail.allowed_roles) ? detail : null;
    return {
      kind: "role",
      detail: roles ? (roles as unknown as InsufficientRoleDetail) : null,
      message,
    };
  }
  if (ACCESS.has(error.code)) {
    return {
      kind: "access",
      code: error.code as "READ_ONLY_CONNECTION" | "ACCESS_UNVERIFIED" | "INSUFFICIENT_PRIVILEGES",
      hint: text(detail.hint),
      missingPrivileges: strings(detail.missing_privileges),
      message,
    };
  }
  return { kind: "refused", status: error.status, code: error.code, message };
}

/** Narrow any apply-shaped answer. `receivedAt` starts a challenge's clock. */
export function applyAnswer(
  answer: RawAnswer<unknown>,
  receivedAt: number = Date.now()
): ApplyAnswer {
  return answer.ok
    ? fromSuccess(answer.status, answer.data, receivedAt)
    : fromError(answer.error, receivedAt);
}
