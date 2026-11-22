import { afterAll, afterEach, beforeAll } from "vitest";
import { server } from "./server";
import { assertNoUnhandled, failOnUnhandled } from "./unhandled";

// Registered by `setupFiles` in the `server` project.
beforeAll(() => server.listen({ onUnhandledFrame: failOnUnhandled }));
afterEach(() => {
  server.resetHandlers();
  assertNoUnhandled();
});
afterAll(() => server.close());
