import { describe, expect, it, vi } from "vitest";

// ApiClient reads `$app/env/public` for its default base URL. Stub it so
// this test file can import BackupsApi without pulling in SvelteKit's env
// pipeline. The base URL is irrelevant — classifyFailure never issues a
// request.
vi.mock("$app/env/public", () => ({ PUBLIC_API_BASE_URL: "" }));

const { ApiClient } = await import("../client");
const { BackupsApi, isBackupsAdmissionPayload } = await import("./backups");
import type { ApiErrorDetail, ApiFailure } from "../types";

// The BackupsApi surface is exercised through the route contract scripts;
// this file only pins the pure `classifyFailure` decision table plus the
// admission-payload predicate, which are too easy to break subtly to leave
// uncovered.

const api = new BackupsApi(new ApiClient({ baseUrl: "http://example.invalid" }));

function failure(status: number, detail: ApiErrorDetail = null, errorText = "error"): ApiFailure {
  return {
    ok: false,
    error: { error: errorText, detail, status },
    meta: { status, headers: new Headers(), contentType: "application/json" },
  };
}

// The 409 admission payload arrives at runtime as the generic structured
// detail — build it through unknown so the excess-property check on the
// ApiErrorDetail union does not reject the gate fields.
function admissionFailure(extra: Record<string, unknown>): ApiFailure {
  return failure(409, {
    message: "This backup would exceed your external storage limit.",
    ...extra,
  } as unknown as ApiErrorDetail);
}

describe("BackupsApi.classifyFailure", () => {
  it("prefers structured RestoreSession codes over bare HTTP status", () => {
    expect(
      api.classifyFailure(failure(409, { code: "RESTORE_PROPOSAL_STALE", message: "stale" }))
    ).toBe("restore_proposal_stale");
    expect(
      api.classifyFailure(failure(409, { code: "restore_lock_contention", message: "locked" }))
    ).toBe("restore_lock_contention");
    expect(
      api.classifyFailure(failure(422, { code: "REWIND_ANCHOR_REQUIRED", message: "no anchor" }))
    ).toBe("rewind_anchor_required");
    expect(
      api.classifyFailure(failure(403, { code: "ENTITLEMENT_EXCEEDED", message: "ceiling" }))
    ).toBe("entitlement_exceeded");
    expect(
      api.classifyFailure(failure(429, { code: "ENTITLEMENT_EXCEEDED", message: "cap" }))
    ).toBe("entitlement_exceeded");
    expect(api.classifyFailure(failure(500, { code: "INTERNAL_ERROR", message: "bad plan" }))).toBe(
      "internal_error"
    );
    expect(
      api.classifyFailure(
        failure(409, { code: "SCHEMA_RECONCILIATION_REQUIRED", message: "drift" })
      )
    ).toBe("schema_reconciliation_required");
  });

  it("distinguishes the 409 admission payload from a plain in-progress conflict", () => {
    expect(
      api.classifyFailure(
        admissionFailure({
          estimated_size_bytes: 5000000000,
          max_object_size_bytes: 5497558138880,
        })
      )
    ).toBe("admission_refused");
    expect(api.classifyFailure(admissionFailure({ suggested_deletions: [] }))).toBe(
      "admission_refused"
    );
    expect(api.classifyFailure(failure(409, "Backup already in progress"))).toBe(
      "concurrent_backup"
    );
  });

  it("maps quota, role, rate-limit, and infra statuses to named failures", () => {
    expect(api.classifyFailure(failure(402))).toBe("storage_limit");
    expect(api.classifyFailure(failure(403))).toBe("tier_forbidden");
    expect(api.classifyFailure(failure(429))).toBe("rate_limited");
    expect(api.classifyFailure(failure(404, "Not found"))).toBe("not_found");
    expect(api.classifyFailure(failure(422))).toBe("validation");
    expect(api.classifyFailure(failure(413))).toBe("import_too_large");
    expect(api.classifyFailure(failure(400))).toBe("bad_request");
    expect(api.classifyFailure(failure(502))).toBe("storage_delete_failed");
    expect(api.classifyFailure(failure(503))).toBe("service_unavailable");
  });

  it("returns 'unknown' for statuses outside the known branches", () => {
    expect(api.classifyFailure(failure(500))).toBe("unknown");
    expect(api.classifyFailure(failure(200))).toBe("unknown");
  });
});

describe("isBackupsAdmissionPayload", () => {
  it("detects the physical and policy gate shapes", () => {
    expect(isBackupsAdmissionPayload({ message: "x", max_object_size_bytes: 1 })).toBe(true);
    expect(isBackupsAdmissionPayload({ message: "x", suggested_deletions: [] })).toBe(true);
    expect(isBackupsAdmissionPayload({ message: "x", current_usage_bytes: 1 })).toBe(true);
  });

  it("rejects plain strings, arrays, and unrelated objects", () => {
    expect(isBackupsAdmissionPayload("Backup already in progress")).toBe(false);
    expect(isBackupsAdmissionPayload(null)).toBe(false);
    expect(isBackupsAdmissionPayload([])).toBe(false);
    expect(isBackupsAdmissionPayload({ code: "RESTORE_LOCK_CONTENTION", message: "x" })).toBe(
      false
    );
  });
});
