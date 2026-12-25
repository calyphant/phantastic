import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { createApiClient } from "#lib/api/index.ts";
import {
  CONNECTION_ID,
  cancelResponseMissed,
  cancelResponseOk,
  queryStreamEvents,
  streamReadOnlyRefusal,
} from "#lib/testing/api/fixtures/query.ts";
import { server } from "#lib/testing/api/server.ts";
import { sseResponse } from "#lib/testing/realtime/sse-stream.ts";
import { QueryStreamController, clampChunkSize } from "./stream.svelte.ts";

const client = createApiClient({ baseUrl: "http://api.test" });
const base = `http://api.test/api/v1/query/${CONNECTION_ID}`;

describe("QueryStreamController", () => {
  it("clamps chunk_size to 100..2000", () => {
    expect(clampChunkSize(10)).toBe(100);
    expect(clampChunkSize(5000)).toBe(2000);
    expect(clampChunkSize(undefined)).toBe(500);
  });

  it("streams meta -> chunk -> chunk -> done, records pid, and handles torn stream", async () => {
    server.use(
      http.post(`${base}/stream`, async ({ request }) => {
        const body = (await request.json()) as { sql: string };
        if (body.sql === "TORN") {
          return sseResponse([{ type: "meta", pid: 9 }]);
        }
        if (body.sql === "REFUSE") {
          return HttpResponse.json(streamReadOnlyRefusal, { status: 400 });
        }
        if (body.sql === "RATE") {
          return HttpResponse.json(
            { code: "RATE_LIMITED", error: "Too fast" },
            { status: 429, headers: { "retry-after": "5" } }
          );
        }
        return sseResponse(queryStreamEvents);
      })
    );

    const ctrl = new QueryStreamController(
      () => client,
      () => CONNECTION_ID
    );
    await ctrl.start("SELECT id, email FROM users");
    expect(ctrl.status).toBe("done");
    expect(ctrl.pid).toBe(4242);
    expect(ctrl.rowCount).toBe(2);
    expect(ctrl.rows).toHaveLength(2);

    await ctrl.start("TORN");
    expect(ctrl.status).toBe("torn");

    await ctrl.start("REFUSE");
    expect(ctrl.status).toBe("refused");
    expect(ctrl.refusalCode).toBe("STREAM_READ_ONLY");

    await ctrl.start("RATE");
    expect(ctrl.status).toBe("rate_limited");
    expect(ctrl.retryAfterSeconds).toBe(5);
    ctrl.dispose();
  });

  it("cancels with pid handling cancelled true, false, and 403 QUERY_NOT_OWNED", async () => {
    let mode: "ok" | "missed" | "forbidden" = "ok";
    server.use(
      http.post(`${base}/cancel`, () => {
        if (mode === "ok") return HttpResponse.json(cancelResponseOk);
        if (mode === "missed") return HttpResponse.json(cancelResponseMissed);
        return HttpResponse.json(
          { code: "QUERY_NOT_OWNED", error: "You can only cancel your own queries." },
          { status: 403 }
        );
      })
    );

    const ctrl = new QueryStreamController(
      () => client,
      () => CONNECTION_ID
    );
    ctrl.pid = 4242;
    await ctrl.cancel();
    expect(ctrl.status).toBe("cancelled");
    expect(ctrl.message).toBe(cancelResponseOk.message);

    mode = "missed";
    await ctrl.cancel();
    expect(ctrl.status).toBe("cancelled");
    expect(ctrl.message).toBe(cancelResponseMissed.message);

    mode = "forbidden";
    await ctrl.cancel();
    expect(ctrl.status).toBe("error");
    expect(ctrl.message).toBe("You can only cancel your own queries.");
  });
});
