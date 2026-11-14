import type { Cookies } from "@sveltejs/kit";
import { describe, expect, it, vi } from "vitest";
import { ACCOUNT, workspace } from "#lib/api/index.ts";
import { COOKIES, Session } from "./session.ts";

vi.stubEnv("VITE_API_URL", "https://api.test");

const WS_A = "0f3c1c7e-5a21-4c0e-9d49-2b1a6f9d8e10";
const WS_B = "7d2a4b86-1c53-4f7e-8a90-3e6d5c1b9f22";

let counter = 0;
function jwt(claims: Record<string, unknown>): string {
  claims = { ...claims, jti: ++counter };
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "none" })}.${part(claims)}.sig`;
}
const token = (seconds: number, workspaceId: string | null = null) =>
  jwt({ exp: Math.floor(Date.now() / 1000) + seconds, workspace_id: workspaceId });

function fakeCookies(initial: Record<string, string> = {}) {
  const jar = new Map(Object.entries(initial));
  const cookies = {
    get: (name: string) => jar.get(name),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  } as unknown as Cookies;
  return { jar, cookies };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const expired = () => json(401, { code: "unauthorized", error: "x", detail: "Token has expired." });

/** Records each request's path, bearer token and body. */
function backend(handler: (path: string, auth: string | null, body: unknown) => Response) {
  const calls: { path: string; auth: string | null; body: unknown }[] = [];
  const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const path = new URL(request.url).pathname.replace("/api/v1", "");
    const text = await request.text();
    const body = text ? JSON.parse(text) : null;
    const auth = request.headers.get("authorization");
    calls.push({ path, auth, body });
    return handler(path, auth, body);
  }) as unknown as typeof fetch;
  return { fetchFn, calls };
}

describe("Session", () => {
  it("sends the account token without refreshing while it is fresh", async () => {
    const access = token(3600);
    const { cookies } = fakeCookies({ [COOKIES.account]: access, [COOKIES.refresh]: "r1" });
    const { fetchFn, calls } = backend(() => json(200, {}));
    await new Session(cookies, fetchFn).fetchFor(ACCOUNT)("https://api.test/api/v1/users/me");
    expect(calls).toEqual([{ path: "/users/me", auth: `Bearer ${access}`, body: null }]);
  });

  it("refreshes once on an expired token and retries with the minted token", async () => {
    const stale = token(3600);
    const minted = token(3600);
    const { cookies, jar } = fakeCookies({ [COOKIES.account]: stale, [COOKIES.refresh]: "r1" });
    const { fetchFn, calls } = backend((path, auth) => {
      if (path === "/auth/refresh") {
        return json(200, { access_token: minted, refresh_token: "r2", token_type: "bearer" });
      }
      return auth === `Bearer ${minted}` ? json(200, {}) : expired();
    });
    const response = await new Session(cookies, fetchFn).fetchFor(ACCOUNT)(
      "https://api.test/api/v1/users/me"
    );
    expect(response.status).toBe(200);
    expect(calls.map((c) => c.path)).toEqual(["/users/me", "/auth/refresh", "/users/me"]);
    expect(calls[1].body).toEqual({ refresh_token: "r1", workspace_id: null });
    expect(jar.get(COOKIES.refresh)).toBe("r2");
    expect(jar.get(COOKIES.account)).toBe(minted);
  });

  it("asks for a workspace token and never sends it the account token", async () => {
    const account = token(3600);
    const workspaceToken = token(3600, WS_A);
    const { cookies, jar } = fakeCookies({ [COOKIES.account]: account, [COOKIES.refresh]: "r1" });
    const { fetchFn, calls } = backend((path) =>
      path === "/auth/refresh"
        ? json(200, { access_token: workspaceToken, refresh_token: "r2", token_type: "bearer" })
        : json(200, {})
    );
    await new Session(cookies, fetchFn).fetchFor(workspace(WS_A))(
      "https://api.test/api/v1/connections"
    );
    expect(calls[0].body).toEqual({ refresh_token: "r1", workspace_id: WS_A });
    expect(calls[1].auth).toBe(`Bearer ${workspaceToken}`);
    expect(jar.get(COOKIES.workspace)).toBe(workspaceToken);
    expect(jar.get(COOKIES.account)).toBe(account);
  });

  it("does not reuse a workspace token minted for another workspace", async () => {
    const forB = token(3600, WS_B);
    const forA = token(3600, WS_A);
    const { cookies } = fakeCookies({ [COOKIES.workspace]: forB, [COOKIES.refresh]: "r1" });
    const { fetchFn, calls } = backend((path) =>
      path === "/auth/refresh"
        ? json(200, { access_token: forA, refresh_token: "r2", token_type: "bearer" })
        : json(200, {})
    );
    await new Session(cookies, fetchFn).fetchFor(workspace(WS_A))(
      "https://api.test/api/v1/connections"
    );
    expect(calls.at(-1)?.auth).toBe(`Bearer ${forA}`);
  });

  it("shares one refresh between parallel calls", async () => {
    const minted = token(3600);
    const { cookies } = fakeCookies({ [COOKIES.refresh]: "r1" });
    const { fetchFn, calls } = backend((path) =>
      path === "/auth/refresh"
        ? json(200, { access_token: minted, refresh_token: "r2", token_type: "bearer" })
        : json(200, {})
    );
    const fetchFor = new Session(cookies, fetchFn).fetchFor(ACCOUNT);
    await Promise.all([
      fetchFor("https://api.test/api/v1/users/me"),
      fetchFor("https://api.test/api/v1/users/me/preferences"),
    ]);
    expect(calls.filter((c) => c.path === "/auth/refresh")).toHaveLength(1);
  });

  it("clears every cookie and reports session_ended on a revoked token", async () => {
    const { cookies, jar } = fakeCookies({
      [COOKIES.account]: token(3600),
      [COOKIES.workspace]: token(3600, WS_A),
      [COOKIES.refresh]: "r1",
    });
    const { fetchFn, calls } = backend(() =>
      json(401, { code: "unauthorized", error: "x", detail: "Token has been revoked." })
    );
    const response = await new Session(cookies, fetchFn).fetchFor(ACCOUNT)(
      "https://api.test/api/v1/users/me"
    );
    expect(response.status).toBe(401);
    expect(((await response.json()) as { code: string }).code).toBe("session_ended");
    expect(jar.size).toBe(0);
    expect(calls).toHaveLength(1);
  });

  it("does not retry a second time when the retry is also refused", async () => {
    const { cookies } = fakeCookies({ [COOKIES.account]: token(3600), [COOKIES.refresh]: "r1" });
    const { fetchFn, calls } = backend((path) =>
      path === "/auth/refresh"
        ? json(200, { access_token: token(3600), refresh_token: "r2", token_type: "bearer" })
        : expired()
    );
    const response = await new Session(cookies, fetchFn).fetchFor(ACCOUNT)(
      "https://api.test/api/v1/users/me"
    );
    expect(response.status).toBe(401);
    expect(calls.filter((c) => c.path === "/auth/refresh")).toHaveLength(1);
    expect(calls).toHaveLength(3);
  });

  it("signs out even when the API call fails", async () => {
    const { cookies, jar } = fakeCookies({
      [COOKIES.account]: token(3600),
      [COOKIES.refresh]: "r1",
    });
    const { fetchFn } = backend(() => json(500, {}));
    await new Session(cookies, fetchFn).signOut();
    expect(jar.size).toBe(0);
  });

  it("revokes the refresh token with the account token when signing out", async () => {
    const access = token(3600);
    const { cookies, jar } = fakeCookies({
      [COOKIES.account]: access,
      [COOKIES.workspace]: token(3600, WS_A),
      [COOKIES.refresh]: "r1",
    });
    const { fetchFn, calls } = backend(() => new Response(null, { status: 204 }));
    await new Session(cookies, fetchFn).signOut();
    expect(calls).toEqual([
      { path: "/auth/logout", auth: `Bearer ${access}`, body: { refresh_token: "r1" } },
    ]);
    expect(jar.size).toBe(0);
  });

  it("signs out with the rotated refresh token when the account token had to be refreshed", async () => {
    const minted = token(3600);
    const { cookies, jar } = fakeCookies({ [COOKIES.refresh]: "r1" });
    const { fetchFn, calls } = backend((path) =>
      path === "/auth/refresh"
        ? json(200, { access_token: minted, refresh_token: "r2", token_type: "bearer" })
        : new Response(null, { status: 204 })
    );
    await new Session(cookies, fetchFn).signOut();
    expect(calls.at(-1)).toEqual({
      path: "/auth/logout",
      auth: `Bearer ${minted}`,
      body: { refresh_token: "r2" },
    });
    expect(jar.size).toBe(0);
  });

  it.each([
    "Token has expired.",
    "Refresh token has already been used or revoked.",
    "Invalid token.",
    "User not found or inactive.",
  ])("ends the session when the refresh itself is refused with 401 (%s)", async (detail) => {
    const { cookies, jar } = fakeCookies({
      [COOKIES.account]: token(3600),
      [COOKIES.workspace]: token(3600, WS_A),
      [COOKIES.refresh]: "r1",
    });
    const { fetchFn, calls } = backend((path) =>
      path === "/auth/refresh" ? json(401, { detail }) : expired()
    );
    const response = await new Session(cookies, fetchFn).fetchFor(ACCOUNT)(
      "https://api.test/api/v1/users/me"
    );
    expect(response.status).toBe(401);
    expect(((await response.json()) as { code: string }).code).toBe("session_ended");
    expect(jar.size).toBe(0);
    expect(calls.map((c) => c.path)).toEqual(["/users/me", "/auth/refresh"]);
  });

  it("keeps the session when a workspace refresh is refused with 403", async () => {
    const account = token(3600);
    const { cookies, jar } = fakeCookies({ [COOKIES.account]: account, [COOKIES.refresh]: "r1" });
    const { fetchFn } = backend(() =>
      json(403, { detail: "Not a member of the requested workspace." })
    );
    expect(await new Session(cookies, fetchFn).enterWorkspace(WS_A)).toBe(false);
    expect(jar.get(COOKIES.account)).toBe(account);
    expect(jar.get(COOKIES.refresh)).toBe("r1");
  });

  it("returns no user without cookies", async () => {
    const { cookies } = fakeCookies();
    const { fetchFn, calls } = backend(() => json(200, {}));
    expect(await new Session(cookies, fetchFn).user()).toBeNull();
    expect(calls).toHaveLength(0);
  });
});
