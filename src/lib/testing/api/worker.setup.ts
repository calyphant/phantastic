import { afterAll, afterEach, beforeAll } from "vitest";
import { assertNoUnhandled, failOnUnhandled } from "./unhandled";
import { worker } from "./worker";

// Registered by `setupFiles` in the `client` project. The worker script is served by `msw/vite`.
beforeAll(() => worker.start({ onUnhandledFrame: failOnUnhandled, quiet: true }));
afterEach(() => {
  worker.resetHandlers();
  assertNoUnhandled();
});
afterAll(() => worker.stop());
