import type { SharedOptions } from "msw";

type UnhandledFrameCallback = Exclude<NonNullable<SharedOptions["onUnhandledFrame"]>, string>;

// A view can swallow a failed request, so an unhandled one is recorded here as well as refused, and
// the test that made it fails afterwards.
const seen: string[] = [];

/**
 * In the browser project the worker also sees Vite loading the spec's own modules from the same
 * origin. Those are not API calls and must load; everything else (any `/api/` path, any other
 * origin, and every request in node) is guarded.
 */
function isDevServerModule(frame: { protocol: string; data: unknown }): boolean {
  if (frame.protocol !== "http" || typeof location === "undefined") return false;
  const url = new URL((frame.data as { request: Request }).request.url);
  return url.origin === location.origin && !url.pathname.startsWith("/api/");
}

/**
 * The `onUnhandledFrame` both projects use: record the request, print msw's error and answer it
 * with msw's 500 so it never reaches the network. A callback replaces msw's own "error" strategy,
 * and `defaults.error()` alone only prints, which would let the request through. Returning without
 * either lets a dev-server module through.
 */
export const failOnUnhandled: UnhandledFrameCallback = async ({ frame, defaults }) => {
  if (isDevServerModule(frame)) return;
  const message = await frame.getUnhandledMessage();
  seen.push(message);
  defaults.error();
  frame.errorWith(new Error(`[MSW] unhandled request: ${message}`));
};

/** Throw if any request went unhandled since the last call, and forget them either way. */
export function assertNoUnhandled(): void {
  const messages = seen.splice(0);
  if (messages.length > 0) {
    throw new Error(`Unhandled request(s), add a handler:\n${messages.join("\n")}`);
  }
}
