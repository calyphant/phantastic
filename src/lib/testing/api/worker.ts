import { http, HttpResponse } from "msw";
import { setupWorker, type SetupWorker } from "msw/browser";

// Vitest's browser runner loads a setup file and a spec's import of the same file as two module
// instances, and two workers patch `WebSocket` twice, which msw refuses. One worker per page,
// kept on `globalThis`, makes both imports the same object.
const key = Symbol.for("calyphant.testing.msw-worker");
const scope = globalThis as typeof globalThis & { [key]?: SetupWorker };

/**
 * Pictures the fixtures name on a made-up CDN (the team roster's avatars), answered `404` so the
 * initials show. A handler given to `setupWorker` survives `resetHandlers()`: an `<img>` can
 * start loading after a test's handlers were dropped, and a per-test stub then left it unhandled
 * (C50).
 */
const fixtureAssets = [
  http.get("https://cdn.example.com/*", () => new HttpResponse(null, { status: 404 })),
];

/**
 * The browser project's msw worker. `worker.setup.ts` starts it for every spec; a spec adds its
 * handlers with `worker.use(...)`, and they are dropped after each test.
 */
export const worker: SetupWorker = (scope[key] ??= setupWorker(...fixtureAssets));
