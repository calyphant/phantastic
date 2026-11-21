import { setupWorker, type SetupWorker } from "msw/browser";

// Vitest's browser runner loads a setup file and a spec's import of the same file as two module
// instances, and two workers patch `WebSocket` twice, which msw refuses. One worker per page,
// kept on `globalThis`, makes both imports the same object.
const key = Symbol.for("calyphant.testing.msw-worker");
const scope = globalThis as typeof globalThis & { [key]?: SetupWorker };

/**
 * The browser project's msw worker. `worker.setup.ts` starts it for every spec; a spec adds its
 * handlers with `worker.use(...)`, and they are dropped after each test.
 */
export const worker: SetupWorker = (scope[key] ??= setupWorker());
