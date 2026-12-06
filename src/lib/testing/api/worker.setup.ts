import { afterAll, afterEach, beforeAll } from "vitest";
import { cleanup } from "vitest-browser-svelte/pure";
import { assertNoUnhandled, failOnUnhandled } from "./unhandled";
import { worker } from "./worker";

// Registered by `setupFiles` in the `client` project. The worker script is served by `msw/vite`.
// Each test ends with its view unmounted and its API requests settled before the handlers go, so
// nothing a test started is answered by the next test's handlers or by none (solution archive,
// spec-ends-with-work-in-flight.md).

// Spec files run in parallel iframes of one origin, so Web Locks would join them like tabs: one
// file's session refresh, and every read waiting on it, would queue behind another file's and run
// after its own test ended. Each file gets `exclusive()`'s page-local queue instead;
// `session-refresh.spec.ts` covers the lock itself.
Object.defineProperty(navigator, "locks", { value: undefined, configurable: true });

let inFlight = 0;
const isApi = (request: Request) => {
  const url = new URL(request.url);
  return url.origin !== location.origin || url.pathname.startsWith("/api/");
};
worker.events.on("request:start", ({ request }) => {
  if (isApi(request)) inFlight += 1;
});
worker.events.on("request:end", ({ request }) => {
  if (isApi(request)) inFlight -= 1;
});

/**
 * Wait until no API request is open, twice in a row, so a chain (a session refresh, then the read
 * it unblocks) is seen through. Bounded: a test that leaves a request hanging fails on its own
 * assertions, not on a stuck teardown.
 */
async function settled(): Promise<void> {
  const tick = () => new Promise((resolve) => setTimeout(resolve, 10));
  let quiet = 0;
  for (let waited = 0; quiet < 2 && waited < 2_000; waited += 10) {
    await tick();
    quiet = inFlight === 0 ? quiet + 1 : 0;
  }
}

beforeAll(() => worker.start({ onUnhandledFrame: failOnUnhandled, quiet: true }));
afterEach(async () => {
  // vitest-browser-svelte unmounts in the next test's `beforeEach`, so a file's last view would
  // outlive its handlers and refetch on a focus change from a parallel file's frame.
  cleanup();
  await settled();
  worker.resetHandlers();
  assertNoUnhandled();
});
afterAll(() => worker.stop());
