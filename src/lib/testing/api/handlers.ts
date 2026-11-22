import {
  http,
  HttpResponse,
  type DefaultBodyType,
  type HttpHandler,
  type StrictRequest,
} from "msw";
import type { HttpValidationError, WorkspaceEvent } from "#lib/api/generated/types.gen.ts";

type MaybePromise<T> = T | Promise<T>;

/** An sdk function from `sdk.gen.ts`: its options name the request, its result the responses. */
// The parameter is `never` so that any sdk function is assignable whatever its options are.
type Operation = (options: never) => Promise<unknown>;

/**
 * The success body the generated client returns for an operation: `*Responses[keyof *Responses]`.
 * It is read off the throwing branch of the sdk function's `RequestResult`, which has no `error`.
 */
export type SuccessOf<Op extends Operation> =
  Awaited<ReturnType<Op>> extends infer Result
    ? Result extends { error: unknown }
      ? never
      : Result extends { data: infer Data }
        ? Data
        : never
    : never;

export interface ResolverInfo {
  request: StrictRequest<DefaultBodyType>;
  params: Record<string, string | readonly string[] | undefined>;
}

/**
 * A msw handler for one generated operation (C2). The method and path come from the sdk function
 * itself, called once against a recording client, so a handler cannot drift from the route. The
 * resolver returns the success body, typed by the operation's generated responses and answered
 * with 200 (204 when there is none), or a `Response` for anything else, such as `problem()`.
 */
export function handle<Op extends Operation>(
  operation: Op,
  resolver: (info: ResolverInfo) => MaybePromise<SuccessOf<Op> | Response>
): HttpHandler {
  const { method, url } = routeOf(operation);
  return http[method](`*${url.replace(/\{([^}]+)\}/g, ":$1")}`, async ({ request, params }) => {
    const answer: unknown = await resolver({ request, params });
    if (answer instanceof Response) return answer;
    if (answer === undefined || answer === null) return new HttpResponse(null, { status: 204 });
    return HttpResponse.json(answer as never, { status: 200 });
  });
}

type Method = "get" | "post" | "put" | "patch" | "delete";
const METHODS = new Set<string>(["get", "post", "put", "patch", "delete"]);

/** Call the sdk function with a client that records the request it would make, and send nothing. */
function routeOf(operation: Operation): { method: Method; url: string } {
  let route: { method: Method; url: string } | null = null;
  const record = (method: string) => (options: { url: string }) => {
    if (!METHODS.has(method)) throw new Error(`handle(): unsupported method ${method}`);
    route = { method: method as Method, url: options.url };
    return Promise.resolve({});
  };
  const methods = Object.fromEntries([...METHODS].map((method) => [method, record(method)]));
  // Streaming routes call `client.sse.<method>`; they are mocked with `sseResponse()` instead.
  const client = { ...methods, sse: methods };
  void (operation as unknown as (options: unknown) => unknown)({ client });
  if (!route) throw new Error("handle(): the operation made no request");
  return route;
}

/**
 * Our own refresh endpoint answering "the token is fresh". `browserClient` asks it first when the
 * browser cannot see a token's expiry, which is always the case in a spec.
 */
export const sessionFresh = (): HttpHandler =>
  http.post("*/api/session/refresh", () => new HttpResponse(null, { status: 204 }));

/** An error answer in the backend's envelope, with an optional `Retry-After` in seconds. */
export function problem(
  status: number,
  envelope: Pick<HttpValidationError, "code"> & Partial<HttpValidationError>,
  init: { retryAfter?: number } = {}
): Response {
  const headers = new Headers({ "content-type": "application/json" });
  if (init.retryAfter !== undefined) headers.set("retry-after", String(init.retryAfter));
  return new Response(JSON.stringify({ error: envelope.code, ...envelope }), { status, headers });
}

type EventOf<E extends WorkspaceEvent["event"]> = Extract<WorkspaceEvent, { event: E }>;

/**
 * A workspace socket frame typed by the generated `WorkspaceEvent`, for the fake socket. Only
 * `emitted_at` has a default; every other field the event declares must be given.
 */
export function frame<E extends WorkspaceEvent["event"]>(
  event: E,
  fields: Omit<EventOf<E>, "event" | "emitted_at"> & { emitted_at?: string }
): EventOf<E> {
  return { emitted_at: "2026-01-01T00:00:00Z", ...fields, event } as EventOf<E>;
}

/**
 * The generated operations, for `handle(op.someRoute, ...)` in specs anywhere in the app. Specs
 * reach the generated client only through this file, so the lint rule that keeps app code on
 * `#lib/api/index.ts` stays whole outside `src/lib/testing`.
 */
export * as op from "#lib/api/generated/sdk.gen.ts";
