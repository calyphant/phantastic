import type { Cookies } from "@sveltejs/kit";
import { describe, expect, it, vi } from "vitest";
import { COOKIES, Session } from "#lib/server/session.ts";
import * as impersonate from "./impersonate/+server.ts";
import * as share from "./share/+server.ts";
import * as support from "./support/+server.ts";

// The two staff session endpoints (tasks 67 and 68, validation task 92). Neither ever returns a
// token, and neither touches the staff session's own cookies.

vi.stubEnv("VITE_API_URL", "https://api.test");

const ORIGIN = "https://app.test";
const GRANT = "5b1f0c3e-2a44-4d1b-9c6e-7e0d2a9f1b33";
const USER = "8c2d4e6f-1a3b-4c5d-8e9f-0a1b2c3d4e5f";

let counter = 0;
const jwt = (claims: Record<string, unknown> = {}) => {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "none" })}.${part({
    exp: Math.floor(Date.now() / 1000) + 900,
    workspace_id: null,
    jti: ++counter,
    ...claims,
  })}.sig`;
};

const STAFF = jwt();
const STAFF_COOKIES = { [COOKIES.account]: STAFF, [COOKIES.refresh]: "r1" };

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

type Handler = (path: string, auth: string | null) => Response;

async function call(
  handler: (event: never) => Response | Promise<Response>,
  method: "POST" | "DELETE",
  path: string,
  options: { cookies?: Record<string, string>; body?: unknown; backend?: Handler; origin?: string }
) {
  const jar = new Map(Object.entries(options.cookies ?? {}));
  const fake = {
    get: (name: string) => jar.get(name),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  } as unknown as Cookies;
  const calls: { path: string; auth: string | null }[] = [];
  const upstream = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const at = new URL(request.url).pathname.replace("/api/v1", "");
    const auth = request.headers.get("authorization");
    calls.push({ path: at, auth });
    return (options.backend ?? (() => json(200, {})))(at, auth);
  }) as unknown as typeof fetch;
  const url = new URL(`${ORIGIN}${path}`);
  const request = new Request(url, {
    method,
    headers: { origin: options.origin ?? ORIGIN, "content-type": "application/json" },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const event = { request, url, cookies: fake, locals: { session: new Session(fake, upstream) } };
  const response = await handler(event as never);
  return { response, jar, calls };
}

describe("/api/session/support", () => {
  const opened = (token: string) => ({
    grant_id: GRANT,
    workspace_id: "0f3c1c7e-5a21-4c0e-9d49-2b1a6f9d8e10",
    ticket: "T-1001",
    status: "active",
    approved_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    revoked_at: null,
    access_token: token,
    token_type: "bearer",
  });

  it("verifies a valid code with the staff token and keeps the support token in a cookie", async () => {
    const supportToken = jwt({ type: "support" });
    const { response, jar, calls } = await call(support.POST, "POST", "/api/session/support", {
      cookies: STAFF_COOKIES,
      body: { grant_id: GRANT, code: "12345678" },
      backend: () => json(200, opened(supportToken)),
    });
    expect(response.status).toBe(200);
    expect(calls).toEqual([
      { path: `/support/access-requests/${GRANT}/verify`, auth: `Bearer ${STAFF}` },
    ]);
    expect(jar.get(COOKIES.support)).toBe(supportToken);
    const body = await response.text();
    expect(body).not.toContain(supportToken);
    expect(JSON.parse(body)).toMatchObject({ grant_id: GRANT, ticket: "T-1001" });
  });

  it("passes a wrong code's error through and sets nothing", async () => {
    const { response, jar } = await call(support.POST, "POST", "/api/session/support", {
      cookies: STAFF_COOKIES,
      body: { grant_id: GRANT, code: "00000000" },
      backend: () =>
        json(403, { detail: { code: "CODE_INVALID", message: "The code is not correct." } }),
    });
    expect(response.status).toBe(403);
    expect(JSON.stringify(await response.json())).toContain("CODE_INVALID");
    expect(jar.has(COOKIES.support)).toBe(false);
  });

  it("refuses a code that is not 8 digits before spending an attempt", async () => {
    const { response, calls } = await call(support.POST, "POST", "/api/session/support", {
      cookies: STAFF_COOKIES,
      body: { grant_id: GRANT, code: "1234" },
    });
    expect(response.status).toBe(400);
    expect(calls).toEqual([]);
  });

  it("DELETE is idempotent and calls the backend only when a session is held", async () => {
    const held = await call(support.DELETE, "DELETE", "/api/session/support", {
      cookies: { ...STAFF_COOKIES, [COOKIES.support]: jwt({ type: "support" }) },
    });
    expect(held.response.status).toBe(204);
    expect(held.calls.map((c) => c.path)).toEqual(["/support/session/end"]);
    expect(held.jar.has(COOKIES.support)).toBe(false);

    const none = await call(support.DELETE, "DELETE", "/api/session/support", {
      cookies: STAFF_COOKIES,
    });
    expect(none.response.status).toBe(204);
    expect(none.calls).toEqual([]);
  });

  it("refuses a cross-site request", async () => {
    const { response } = await call(support.DELETE, "DELETE", "/api/session/support", {
      origin: "https://evil.test",
    });
    expect(response.status).toBe(403);
  });
});

describe("/api/session/impersonate", () => {
  it("starts with the staff token, stops, and leaves the staff cookies as they were", async () => {
    const viewed = jwt({ impersonated_by: "admin" });
    const start = await call(impersonate.POST, "POST", "/api/session/impersonate", {
      cookies: STAFF_COOKIES,
      body: { user_id: USER },
      backend: () =>
        json(200, {
          token: viewed,
          user_id: USER,
          expires_at: new Date(Date.now() + 900_000).toISOString(),
        }),
    });
    expect(start.response.status).toBe(200);
    expect(start.calls).toEqual([
      { path: `/admin/users/${USER}/impersonate`, auth: `Bearer ${STAFF}` },
    ]);
    expect(start.jar.get(COOKIES.impersonate)).toBe(viewed);
    expect(await start.response.text()).not.toContain(viewed);

    const stop = await call(impersonate.DELETE, "DELETE", "/api/session/impersonate", {
      cookies: Object.fromEntries(start.jar),
    });
    expect(stop.response.status).toBe(204);
    expect(Object.fromEntries(stop.jar)).toEqual(STAFF_COOKIES);
  });

  it("uses the staff token even while already viewing as someone", async () => {
    const { calls } = await call(impersonate.POST, "POST", "/api/session/impersonate", {
      cookies: { ...STAFF_COOKIES, [COOKIES.impersonate]: jwt() },
      body: { user_id: USER },
      backend: () => json(400, { detail: "Cannot impersonate a superadmin" }),
    });
    expect(calls[0].auth).toBe(`Bearer ${STAFF}`);
  });

  it("passes a refusal through and sets nothing", async () => {
    const { response, jar } = await call(impersonate.POST, "POST", "/api/session/impersonate", {
      cookies: STAFF_COOKIES,
      body: { user_id: USER },
      backend: () => json(400, { detail: "Cannot impersonate a superadmin" }),
    });
    expect(response.status).toBe(400);
    expect(jar.has(COOKIES.impersonate)).toBe(false);
  });

  it("refuses a body without a user id", async () => {
    const { response, calls } = await call(impersonate.POST, "POST", "/api/session/impersonate", {
      cookies: STAFF_COOKIES,
      body: {},
    });
    expect(response.status).toBe(400);
    expect(calls).toEqual([]);
  });

  it("closes share links while viewing as someone, so no use of the link is spent", async () => {
    const { response, calls } = await call(share.POST, "POST", "/api/session/share", {
      cookies: { ...STAFF_COOKIES, [COOKIES.impersonate]: jwt() },
      body: { token: "share-token", idempotency_key: "k1" },
    });
    expect(response.status).toBe(403);
    expect(calls).toEqual([]);
  });
});
