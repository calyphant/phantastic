import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { createApiClient } from "#lib/api/index.ts";
import {
  CONNECTION_ID,
  explainAnalyzedResponse,
  explainPlainResponse,
} from "#lib/testing/api/fixtures/query.ts";
import { server } from "#lib/testing/api/server.ts";
import { QueryExplainController } from "./explain.svelte.ts";

const client = createApiClient({ baseUrl: "http://api.test" });
const url = `http://api.test/api/v1/query/${CONNECTION_ID}/explain`;

describe("QueryExplainController", () => {
  it("runs plain explain without token, routes analyze through confirmation, and handles SCHEMA_CHANGE_NOT_EXPLAINABLE", async () => {
    server.use(
      http.post(url, async ({ request }) => {
        const body = (await request.json()) as {
          sql: string;
          analyze?: boolean;
          confirm_token?: string;
        };
        if (body.sql === "DDL") {
          return HttpResponse.json(
            {
              code: "SCHEMA_CHANGE_NOT_EXPLAINABLE",
              error: "Cannot explain DDL",
              detail: { code: "SCHEMA_CHANGE_NOT_EXPLAINABLE", message: "Cannot explain DDL" },
            },
            { status: 400 }
          );
        }
        if (body.analyze && !body.confirm_token) {
          return HttpResponse.json(
            {
              code: "CONFIRMATION_REQUIRED",
              error: "Confirm analyze",
              detail: {
                code: "CONFIRMATION_REQUIRED",
                confirm_token: "ex-tok",
                expires_in_seconds: 300,
                governed_by: "query",
                statement_class: "write",
                risk_level: "risky",
                risk_reasons: ["Executes statement"],
              },
            },
            { status: 409 }
          );
        }
        return HttpResponse.json(body.analyze ? explainAnalyzedResponse : explainPlainResponse);
      })
    );

    const ctrl = new QueryExplainController(
      () => client,
      () => CONNECTION_ID
    );
    await ctrl.explain({ sql: "SELECT 1", analyze: false, buffers: true });
    expect(ctrl.state.kind).toBe("ready");

    await ctrl.explain({ sql: "SELECT 1", analyze: true, buffers: true });
    expect(ctrl.state.kind).toBe("needs_confirmation");

    await ctrl.confirm("ex-tok");
    expect(ctrl.state.kind).toBe("ready");

    await ctrl.explain({ sql: "DDL", analyze: false, buffers: false });
    expect(ctrl.state).toMatchObject({ kind: "refused", code: "SCHEMA_CHANGE_NOT_EXPLAINABLE" });
  });

  it("resets loading state to idle when aborted externally", async () => {
    const ac = new AbortController();
    server.use(
      http.post(url, async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        ac.abort();
        return HttpResponse.json(explainPlainResponse);
      })
    );
    const ctrl = new QueryExplainController(
      () => client,
      () => CONNECTION_ID
    );
    await ctrl.explain({ sql: "SELECT 1", analyze: false, buffers: false }, ac.signal);
    expect(ctrl.state.kind).toBe("idle");
  });
});
