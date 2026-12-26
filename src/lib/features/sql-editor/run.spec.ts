import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { createApiClient } from "#lib/api/index.ts";
import {
  CONNECTION_ID,
  committedBatchResponse,
  ddlExecuteResponse,
  invalidRollbackRefusal,
  rlsErrorResponse,
  selectRowsResponse,
} from "#lib/testing/api/fixtures/query.ts";
import { server } from "#lib/testing/api/server.ts";
import { QueryRunController, clampQueryLimit } from "./run.svelte.ts";

const client = createApiClient({ baseUrl: "http://api.test" });
const url = `http://api.test/api/v1/query/${CONNECTION_ID}/execute`;

describe("QueryRunController", () => {
  it("clamps requested_limit to 1..50_000", () => {
    expect(clampQueryLimit(0)).toBe(1);
    expect(clampQueryLimit(999_999)).toBe(50_000);
    expect(clampQueryLimit(null)).toBe(100);
    expect(clampQueryLimit(250.9)).toBe(250);
  });

  it("transitions across rows, batch, migration, error_code, refused, confirmation, lock, and unavailable", async () => {
    let seenLimit: number | undefined;
    server.use(
      http.post(url, async ({ request }) => {
        const body = (await request.json()) as { sql: string; requested_limit?: number };
        seenLimit = body.requested_limit;
        if (body.sql === "ROWS") return HttpResponse.json(selectRowsResponse);
        if (body.sql === "BATCH") return HttpResponse.json(committedBatchResponse);
        if (body.sql === "DDL") return HttpResponse.json(ddlExecuteResponse);
        if (body.sql === "RLS") return HttpResponse.json(rlsErrorResponse);
        if (body.sql === "BAD_DOWN")
          return HttpResponse.json(invalidRollbackRefusal, { status: 400 });
        if (body.sql === "CONFIRM") {
          return HttpResponse.json(
            {
              code: "CONFIRMATION_REQUIRED",
              error: "Confirm",
              detail: {
                code: "CONFIRMATION_REQUIRED",
                confirm_token: "tok-1",
                expires_in_seconds: 300,
                governed_by: "query",
                statement_class: "write",
                risk_level: "destructive",
                risk_reasons: ["Unfiltered DELETE"],
              },
            },
            { status: 409 }
          );
        }
        if (body.sql === "LOCK") {
          return HttpResponse.json(
            {
              code: "APPLY_LOCK_CONTENTION",
              error: "Locked",
              detail: { migration_id: "mig-lock" },
            },
            { status: 409 }
          );
        }
        return HttpResponse.json(
          { code: "CONFIRMATION_UNAVAILABLE", error: "Paused" },
          { status: 503 }
        );
      })
    );

    const ctrl = new QueryRunController(
      () => client,
      () => CONNECTION_ID
    );
    const baseInput = { requestedLimit: 90_000, applyMode: "now" as const, baseSchemaEpoch: 7 };

    await ctrl.run({ ...baseInput, sql: "ROWS" });
    expect(seenLimit).toBe(50_000);
    expect(ctrl.state.kind).toBe("rows");

    await ctrl.run({ ...baseInput, sql: "BATCH" });
    expect(ctrl.state.kind).toBe("batch");

    await ctrl.run({ ...baseInput, sql: "DDL" });
    expect(ctrl.state.kind).toBe("migration");

    await ctrl.run({ ...baseInput, sql: "RLS" });
    expect(ctrl.state).toMatchObject({ kind: "error", errorCode: "RLS_VIOLATION" });

    await ctrl.run({ ...baseInput, sql: "BAD_DOWN" });
    expect(ctrl.state).toMatchObject({ kind: "refused", code: "INVALID_ROLLBACK_SQL" });

    await ctrl.run({ ...baseInput, sql: "CONFIRM" });
    expect(ctrl.state).toMatchObject({ kind: "needs_confirmation", reopened: false });

    await ctrl.run({ ...baseInput, sql: "LOCK" });
    expect(ctrl.state).toMatchObject({ kind: "lock_contention", migrationId: null });

    await ctrl.run({ ...baseInput, sql: "UNAVAILABLE" });
    expect(ctrl.state.kind).toBe("unavailable");
  });

  it("resets state to idle when confirm is aborted by an external AbortSignal", async () => {
    const ac = new AbortController();
    server.use(
      http.post(url, async ({ request }) => {
        const body = (await request.json()) as { confirm_token?: string };
        if (!body.confirm_token) {
          return HttpResponse.json(
            {
              code: "CONFIRMATION_REQUIRED",
              error: "Confirm",
              detail: {
                code: "CONFIRMATION_REQUIRED",
                confirm_token: "tok-abort",
                expires_in_seconds: 300,
                governed_by: "query",
                statement_class: "write",
                risk_level: "destructive",
                risk_reasons: ["Unfiltered DELETE"],
              },
            },
            { status: 409 }
          );
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
        ac.abort();
        return HttpResponse.json(selectRowsResponse);
      })
    );

    const ctrl = new QueryRunController(
      () => client,
      () => CONNECTION_ID
    );
    await ctrl.run({
      sql: "DELETE FROM t",
      requestedLimit: 10,
      applyMode: "now",
      baseSchemaEpoch: 1,
    });
    expect(ctrl.state.kind).toBe("needs_confirmation");

    await ctrl.confirm("tok-abort", ac.signal);
    expect(ctrl.state.kind).toBe("idle");
  });
});
