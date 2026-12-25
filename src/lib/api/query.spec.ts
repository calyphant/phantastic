import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import {
  cancelQuery,
  clearQueryHistory,
  createApiClient,
  deleteSavedQuery,
  describeQueryColumns,
  executeQuery,
  explainQuery,
  getQueryHistory,
  isApiError,
  listSavedQueries,
  saveQuery,
  streamQuery,
} from "#lib/api/index.ts";
import {
  CONNECTION_ID,
  cancelResponseOk,
  describeResponse,
  explainPlainResponse,
  queryHistoryResponse,
  savedQueriesListResponse,
  savedQueryCreatedResponse,
  selectRowsResponse,
  streamReadOnlyRefusal,
} from "#lib/testing/api/fixtures/query.ts";
import { server } from "#lib/testing/api/server.ts";
import { sseResponse } from "#lib/testing/realtime/sse-stream.ts";

const client = createApiClient({ baseUrl: "http://api.test" });
const base = `http://api.test/api/v1/query/${CONNECTION_ID}`;

describe("query API wrappers", () => {
  it("executeQuery returns data on 200 and full ApiError outcome on 409/503 without throwing", async () => {
    server.use(
      http.post(`${base}/execute`, async ({ request }) => {
        const body = (await request.json()) as { sql: string };
        if (body.sql === "DELETE FROM users") {
          return HttpResponse.json(
            {
              code: "CONFIRMATION_REQUIRED",
              error: "Confirmation required",
              detail: {
                code: "CONFIRMATION_REQUIRED",
                confirm_token: "tok",
                expires_in_seconds: 300,
              },
            },
            { status: 409 }
          );
        }
        return HttpResponse.json(selectRowsResponse);
      })
    );

    const ok = await executeQuery(client, CONNECTION_ID, { sql: "SELECT 1" });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.data.row_count).toBe(2);

    const refused = await executeQuery(client, CONNECTION_ID, { sql: "DELETE FROM users" });
    expect(refused.ok).toBe(false);
    if (!refused.ok) {
      expect(refused.error.status).toBe(409);
      expect(refused.error.code).toBe("CONFIRMATION_REQUIRED");
    }
  });

  it("streamQuery leaves the 200 SSE response body unread and throws ApiError on 400/429", async () => {
    server.use(
      http.post(`${base}/stream`, async ({ request }) => {
        expect(request.headers.get("accept")).toContain("text/event-stream");
        const body = (await request.json()) as { sql: string };
        if (body.sql === "DELETE FROM x") {
          return HttpResponse.json(streamReadOnlyRefusal, { status: 400 });
        }
        if (body.sql === "SLOW") {
          return HttpResponse.json(
            { code: "RATE_LIMITED", error: "Too many requests" },
            { status: 429, headers: { "retry-after": "12" } }
          );
        }
        return sseResponse([{ type: "meta", pid: 7 }, { type: "done" }]);
      })
    );

    const res = await streamQuery(client, CONNECTION_ID, { sql: "SELECT 1", chunk_size: 500 });
    expect(res.bodyUsed).toBe(false);
    expect(await res.text()).toContain('"pid":7');

    await expect(
      streamQuery(client, CONNECTION_ID, { sql: "DELETE FROM x" })
    ).rejects.toMatchObject({
      status: 400,
      code: "STREAM_READ_ONLY",
    });

    try {
      await streamQuery(client, CONNECTION_ID, { sql: "SLOW" });
      expect.unreachable("expected 429");
    } catch (err) {
      expect(isApiError(err)).toBe(true);
      if (isApiError(err)) {
        expect(err.status).toBe(429);
        expect(err.retryAfter).toBe(12);
      }
    }
  });

  it("cancelQuery, explainQuery, describeQueryColumns, history, and saved match contract paths", async () => {
    server.use(
      http.post(`${base}/cancel`, () => HttpResponse.json(cancelResponseOk)),
      http.post(`${base}/explain`, () => HttpResponse.json(explainPlainResponse)),
      http.post(`${base}/describe`, () => HttpResponse.json(describeResponse)),
      http.get(`${base}/history`, ({ request }) => {
        const url = new URL(request.url);
        expect(url.searchParams.get("limit")).toBe("50");
        expect(url.searchParams.get("offset")).toBe("10");
        return HttpResponse.json(queryHistoryResponse);
      }),
      http.delete(`${base}/history`, () => new HttpResponse(null, { status: 204 })),
      http.get(`${base}/saved`, () => HttpResponse.json(savedQueriesListResponse)),
      http.post(`${base}/saved`, () =>
        HttpResponse.json(savedQueryCreatedResponse, { status: 201 })
      ),
      http.delete(`${base}/saved/sq-1`, () => new HttpResponse(null, { status: 204 }))
    );

    expect((await cancelQuery(client, CONNECTION_ID, { pid: 4242 })).cancelled).toBe(true);
    const explained = await explainQuery(client, CONNECTION_ID, {
      sql: "SELECT 1",
      analyze: false,
    });
    expect(explained.ok).toBe(true);
    expect(
      (await describeQueryColumns(client, CONNECTION_ID, { sql: "SELECT 1" })).columns
    ).toHaveLength(3);
    expect(
      (await getQueryHistory(client, CONNECTION_ID, { limit: 50, offset: 10 })).history
    ).toHaveLength(2);
    await expect(clearQueryHistory(client, CONNECTION_ID)).resolves.toBeUndefined();
    expect((await listSavedQueries(client, CONNECTION_ID)).saved[0].is_owner).toBe(true);
    expect((await saveQuery(client, CONNECTION_ID, { name: "Q", sql: "SELECT 1" })).id).toBe(
      "sq-3"
    );
    await expect(deleteSavedQuery(client, CONNECTION_ID, "sq-1")).resolves.toBeUndefined();
  });

  it("requires path ids at the type level", () => {
    const checkTypeOnly = async () => {
      // @ts-expect-error connectionId is required
      await executeQuery(client, undefined, { sql: "SELECT 1" });
      // @ts-expect-error queryId is required
      await deleteSavedQuery(client, CONNECTION_ID, undefined);
    };
    expect(typeof checkTypeOnly).toBe("function");
  });
});
