import { setupServer } from "msw/node";

/**
 * The node project's msw server. `server.setup.ts` starts it for every spec; a spec adds its
 * handlers with `server.use(...)`, and they are dropped after each test.
 */
export const server = setupServer();
