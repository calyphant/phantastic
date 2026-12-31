import { isApiError, roleRefusalOf } from "./errors";
import type { MonitoringErrorResponse } from "./generated/types.gen";

// Exhaustive classifier for monitoring route failures (Phase 8 D15, D18, Q104). Maps all 10
// `MonitoringErrorCode` values, `403 ENTITLEMENT_EXCEEDED` with `detail.required_plan` ("team" |
// "business"), `429 Retry-After`, role/access 403s, and preserves unknown future codes (C43).

export type MonitoringErrorCode = MonitoringErrorResponse["code"];
export type RequiredMonitoringPlan = "team" | "business";

export type MonitoringFailure =
  | {
      kind: "plan_gate";
      code: "ENTITLEMENT_EXCEEDED";
      message: string;
      requiredPlan: RequiredMonitoringPlan | null;
    }
  | {
      kind: "confirmation_required";
      code: "ACTION_CONFIRMATION_REQUIRED";
      message: string;
    }
  | {
      kind: "role";
      code: "INSUFFICIENT_ROLE";
      message: string;
      allowedRoles: string[];
    }
  | {
      kind: "access";
      code:
        | "READ_ONLY_CONNECTION"
        | "ACCESS_UNVERIFIED"
        | "SHARE_GUEST_FORBIDDEN"
        | "INSUFFICIENT_PRIVILEGES"
        | "API_KEY_SCOPE_INSUFFICIENT"
        | "WORKSPACE_CONTEXT_REQUIRED";
      message: string;
      hint: string | null;
    }
  | {
      kind: "rate_limited";
      code: string;
      message: string;
      retryAfter: number | null;
    }
  | {
      kind: "monitoring_error";
      code: MonitoringErrorCode;
      message: string;
      status: number;
    }
  | {
      kind: "other";
      code: string;
      message: string;
      status: number;
    };

const MONITORING_ERROR_CODES = {
  MIGRATION_CREATE_INVALID: true,
  CONNECTION_NOT_FOUND: true,
  FINDING_METRIC_UNKNOWN: true,
  FINDING_ACTION_UNAVAILABLE: true,
  ACTION_CONFIRMATION_REQUIRED: true,
  MIGRATION_CREATE_FAILED: true,
  ACTION_EXECUTION_FAILED: true,
  RECOMMENDATION_FAILED: true,
  TARGET_DATABASE_UNREACHABLE: true,
  HTTP_ERROR: true,
} as const satisfies Record<MonitoringErrorCode, true>;

const ACCESS_CODES = new Set([
  "READ_ONLY_CONNECTION",
  "ACCESS_UNVERIFIED",
  "SHARE_GUEST_FORBIDDEN",
  "INSUFFICIENT_PRIVILEGES",
  "API_KEY_SCOPE_INSUFFICIENT",
  "WORKSPACE_CONTEXT_REQUIRED",
]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;
const isMonitoringErrorCode = (code: string): code is MonitoringErrorCode =>
  Object.hasOwn(MONITORING_ERROR_CODES, code);

function messageOf(body: unknown, detail: Record<string, unknown>, fallback: string): string {
  const b = isRecord(body) ? body : null;
  return text(detail.message) ?? text(b?.error) ?? fallback;
}

function requiredPlanOf(detail: Record<string, unknown>): RequiredMonitoringPlan | null {
  return detail.required_plan === "team" || detail.required_plan === "business"
    ? detail.required_plan
    : null;
}

/** Narrow a thrown monitoring `ApiError` into a discriminated `MonitoringFailure`. */
export function classifyMonitoringFailure(error: unknown): MonitoringFailure {
  if (!isApiError(error)) {
    const message = error instanceof Error ? error.message : "Unknown monitoring error";
    return { kind: "other", code: "unknown", message, status: 0 };
  }

  const detail = isRecord(error.detail) ? error.detail : {};
  const message = messageOf(error.body, detail, error.message);

  if (error.status === 429) {
    return {
      kind: "rate_limited",
      code: error.code,
      message,
      retryAfter: error.retryAfter,
    };
  }

  if (error.status === 403 && error.code === "ENTITLEMENT_EXCEEDED") {
    return {
      kind: "plan_gate",
      code: "ENTITLEMENT_EXCEEDED",
      message,
      requiredPlan: requiredPlanOf(detail),
    };
  }

  if (error.status === 403 && error.code === "INSUFFICIENT_ROLE") {
    const refusal = roleRefusalOf(error);
    return {
      kind: "role",
      code: "INSUFFICIENT_ROLE",
      message,
      allowedRoles: refusal?.allowed_roles ?? [],
    };
  }

  if (error.status === 403 && ACCESS_CODES.has(error.code)) {
    return {
      kind: "access",
      code: error.code as Extract<MonitoringFailure, { kind: "access" }>["code"],
      message,
      hint: text(detail.hint),
    };
  }

  if (error.code === "ACTION_CONFIRMATION_REQUIRED") {
    return {
      kind: "confirmation_required",
      code: "ACTION_CONFIRMATION_REQUIRED",
      message,
    };
  }

  if (isMonitoringErrorCode(error.code)) {
    return {
      kind: "monitoring_error",
      code: error.code,
      message,
      status: error.status,
    };
  }

  return {
    kind: "other",
    code: error.code,
    message,
    status: error.status,
  };
}
