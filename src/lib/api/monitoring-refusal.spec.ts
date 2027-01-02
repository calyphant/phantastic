import { describe, expect, it } from "vitest";
import { classifyMonitoringFailure, toApiError, type MonitoringErrorCode } from "#lib/api/index.ts";

const answer = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  toApiError(body, new Response(null, { status, headers }));

const envelope = (code: string, detail: Record<string, unknown> = {}) => ({
  error: detail.message ?? code,
  code,
  detail: { code, message: detail.message ?? code, ...detail },
  request_id: "req-mon-1",
});

const ALL_MONITORING_CODES = [
  "MIGRATION_CREATE_INVALID",
  "CONNECTION_NOT_FOUND",
  "FINDING_METRIC_UNKNOWN",
  "FINDING_ACTION_UNAVAILABLE",
  "ACTION_CONFIRMATION_REQUIRED",
  "MIGRATION_CREATE_FAILED",
  "ACTION_EXECUTION_FAILED",
  "RECOMMENDATION_FAILED",
  "TARGET_DATABASE_UNREACHABLE",
  "HTTP_ERROR",
] as const satisfies readonly MonitoringErrorCode[];

type Exhaustive<Listed, Declared> = [Exclude<Declared, Listed>] extends [never] ? true : never;
const exhaustive: Exhaustive<(typeof ALL_MONITORING_CODES)[number], MonitoringErrorCode> = true;
void exhaustive;

describe("classifyMonitoringFailure", () => {
  it.each(ALL_MONITORING_CODES)(
    "maps declared MonitoringErrorCode %s without falling to other",
    (code) => {
      const failure = classifyMonitoringFailure(answer(400, envelope(code)));
      expect(failure.kind).not.toBe("other");
      expect(failure.code).toBe(code);
    }
  );

  it("extracts detail.required_plan from 403 ENTITLEMENT_EXCEEDED for Team and Business gates", () => {
    expect(
      classifyMonitoringFailure(
        answer(
          403,
          envelope("ENTITLEMENT_EXCEEDED", {
            message: "Upgrade to Business for health reports.",
            required_plan: "business",
          })
        )
      )
    ).toEqual({
      kind: "plan_gate",
      code: "ENTITLEMENT_EXCEEDED",
      message: "Upgrade to Business for health reports.",
      requiredPlan: "business",
    });

    expect(
      classifyMonitoringFailure(
        answer(
          403,
          envelope("ENTITLEMENT_EXCEEDED", {
            message: "Upgrade to Team for monitoring metrics.",
            required_plan: "team",
          })
        )
      )
    ).toEqual({
      kind: "plan_gate",
      code: "ENTITLEMENT_EXCEEDED",
      message: "Upgrade to Team for monitoring metrics.",
      requiredPlan: "team",
    });

    expect(
      classifyMonitoringFailure(
        answer(403, envelope("ENTITLEMENT_EXCEEDED", { message: "Upgrade plan." }))
      )
    ).toEqual({
      kind: "plan_gate",
      code: "ENTITLEMENT_EXCEEDED",
      message: "Upgrade plan.",
      requiredPlan: null,
    });
  });

  it("maps 429 Retry-After, 403 role/access, ACTION_CONFIRMATION_REQUIRED, and unknown codes", () => {
    expect(
      classifyMonitoringFailure(
        answer(429, envelope("RATE_LIMITED", { message: "Slow down" }), { "retry-after": "20" })
      )
    ).toEqual({
      kind: "rate_limited",
      code: "RATE_LIMITED",
      message: "Slow down",
      retryAfter: 20,
    });

    expect(
      classifyMonitoringFailure(
        answer(
          403,
          envelope("INSUFFICIENT_ROLE", {
            required_role: "editor",
            current_role: "viewer",
            allowed_roles: ["owner", "admin", "editor"],
          })
        )
      )
    ).toMatchObject({ kind: "role", allowedRoles: ["owner", "admin", "editor"] });

    expect(
      classifyMonitoringFailure(
        answer(403, envelope("READ_ONLY_CONNECTION", { hint: "Read-only role" }))
      )
    ).toMatchObject({ kind: "access", code: "READ_ONLY_CONNECTION", hint: "Read-only role" });

    expect(
      classifyMonitoringFailure(
        answer(409, envelope("ACTION_CONFIRMATION_REQUIRED", { message: "Confirm checkbox" }))
      )
    ).toEqual({
      kind: "confirmation_required",
      code: "ACTION_CONFIRMATION_REQUIRED",
      message: "Confirm checkbox",
    });

    expect(
      classifyMonitoringFailure(
        answer(502, envelope("FUTURE_MONITORING_CODE", { message: "Upstream glitch" }))
      )
    ).toEqual({
      kind: "other",
      code: "FUTURE_MONITORING_CODE",
      message: "Upstream glitch",
      status: 502,
    });

    expect(classifyMonitoringFailure("nope")).toEqual({
      kind: "other",
      code: "unknown",
      message: "Unknown monitoring error",
      status: 0,
    });
  });
});
