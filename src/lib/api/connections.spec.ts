import { HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { createApiClient, isApiError, reonboardBaseline } from "#lib/api/index.ts";
import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { handle, op } from "#lib/testing/api/handlers.ts";
import { server } from "#lib/testing/api/server.ts";

// The re-onboard `409` is declared with the connection as its body (c79dc60, phase-3 D9): the
// wrapper returns it as a failed outcome instead of throwing, and only when it is a connection.

const client = createApiClient({ baseUrl: "http://api.test" });
const route = op.reonboardConnectionBaselineApiV1ConnectionsConnectionIdBaselineReonboardPost;

describe("reonboardBaseline", () => {
  it("returns the connection on 200", async () => {
    server.use(handle(route, () => readWriteConnection));
    const outcome = await reonboardBaseline(client, readWriteConnection.id, "Moved by hand.");
    expect(outcome).toEqual({ ok: true, connection: readWriteConnection });
  });

  it("returns the 409 connection as a failed outcome, with its baseline error", async () => {
    const failed = {
      ...readWriteConnection,
      baseline_state: {
        ...readWriteConnection.baseline_state,
        last_attempt_status: "failed",
        last_error: "The schema changed during the read.",
      },
    };
    server.use(handle(route, () => HttpResponse.json(failed, { status: 409 })));
    const outcome = await reonboardBaseline(client, readWriteConnection.id, "Moved by hand.");
    expect(outcome.ok).toBe(false);
    expect(outcome.connection.baseline_state.last_error).toBe(
      "The schema changed during the read."
    );
  });

  it("throws a 409 whose body is not a connection", async () => {
    server.use(
      handle(route, () => HttpResponse.json({ detail: "Something else" }, { status: 409 }))
    );
    const failure = reonboardBaseline(client, readWriteConnection.id, "Moved by hand.").catch(
      (error: unknown) => error
    );
    const error = await failure;
    expect(isApiError(error) && error.status).toBe(409);
  });
});
