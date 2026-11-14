import type { Cookies } from "@sveltejs/kit";
import { describe, expect, it, vi } from "vitest";
import { ACCOUNT, expiryCookie, workspace } from "#lib/api/index.ts";
import { COOKIES, Session, workspaceCookie } from "./session.ts";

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
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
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
    expect(jar.get(workspaceCookie(WS_A))).toBe(workspaceToken);
    expect(jar.get(COOKIES.account)).toBe(account);
  });

  it("keeps one token per workspace, so two workspaces do not evict each other", async () => {
    const forB = token(3600, WS_B);
    const forA = token(3600, WS_A);
    const { cookies, jar } = fakeCookies({
      [workspaceCookie(WS_B)]: forB,
      [COOKIES.refresh]: "r1",
    });
    const { fetchFn, calls } = backend((path) =>
      path === "/auth/refresh"
        ? json(200, { access_token: forA, refresh_token: "r2", token_type: "bearer" })
        : json(200, {})
    );
    const session = new Session(cookies, fetchFn);
    await session.fetchFor(workspace(WS_A))("https://api.test/api/v1/connections");
    await session.fetchFor(workspace(WS_B))("https://api.test/api/v1/connections");
    await session.fetchFor(workspace(WS_A))("https://api.test/api/v1/connections");
    expect(calls.filter((c) => c.path === "/auth/refresh")).toHaveLength(1);
    expect(calls.filter((c) => c.path === "/connections").map((c) => c.auth)).toEqual([
      `Bearer ${forA}`,
      `Bearer ${forB}`,
      `Bearer ${forA}`,
    ]);
    expect(jar.get(workspaceCookie(WS_B))).toBe(forB);
  });

  it("never sends a token stored under one workspace to another", async () => {
    const forA = token(3600, WS_A);
    // A cookie named for B that holds a token minted for A must not be trusted for B.
    const { cookies } = fakeCookies({ [workspaceCookie(WS_B)]: forA, [COOKIES.refresh]: "r1" });
    const forB = token(3600, WS_B);
    const { fetchFn, calls } = backend((path) =>
      path === "/auth/refresh"
        ? json(200, { access_token: forB, refresh_token: "r2", token_type: "bearer" })
        : json(200, {})
    );
    await new Session(cookies, fetchFn).fetchFor(workspace(WS_B))(
      "https://api.test/api/v1/connections"
    );
    expect(calls.at(-1)?.auth).toBe(`Bearer ${forB}`);
  });

  it("keeps only the most recent workspace tokens", async () => {
    const ids = Array.from({ length: 7 }, (_, i) => `0f3c1c7e-5a21-4c0e-9d49-2b1a6f9d8e${10 + i}`);
    const { cookies, jar } = fakeCookies({ [COOKIES.refresh]: "r0" });
    let life = 600;
    const { fetchFn } = backend((_path, _auth, body) =>
      json(200, {
        access_token: token((life += 60), (body as { workspace_id: string }).workspace_id),
        refresh_token: "r",
        token_type: "bearer",
      })
    );
    const session = new Session(cookies, fetchFn);
    for (const id of ids) expect(await session.ensure(workspace(id))).toBe("ok");
    const kept = ids.filter((id) => jar.has(workspaceCookie(id)));
    expect(kept).toEqual(ids.slice(2));
    expect(ids.filter((id) => jar.has(expiryCookie(workspace(id))))).toEqual(ids.slice(2));
  });

  it("stores a readable expiry next to the token, never the token itself", async () => {
    const minted = token(900);
    const { cookies, jar } = fakeCookies({ [COOKIES.refresh]: "r1" });
    const { fetchFn } = backend(() =>
      json(200, { access_token: minted, refresh_token: "r2", token_type: "bearer" })
    );
    expect(await new Session(cookies, fetchFn).ensure(ACCOUNT)).toBe("ok");
    const expires = Number(jar.get(expiryCookie(ACCOUNT)));
    expect(expires - Date.now() / 1000).toBeGreaterThan(890);
    expect(expires - Date.now() / 1000).toBeLessThanOrEqual(900);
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
      [workspaceCookie(WS_A)]: token(3600, WS_A),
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
      [workspaceCookie(WS_A)]: token(3600, WS_A),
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
      [workspaceCookie(WS_A)]: token(3600, WS_A),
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
    expect(await new Session(cookies, fetchFn).ensure(workspace(WS_A))).toBe("forbidden");
    expect(jar.get(COOKIES.account)).toBe(account);
    expect(jar.get(COOKIES.refresh)).toBe("r1");
  });

  describe("ensure (the browser's refresh call)", () => {
    it("spends nothing when the token has plenty of life left", async () => {
      const { cookies } = fakeCookies({ [COOKIES.account]: token(3600), [COOKIES.refresh]: "r1" });
      const { fetchFn, calls } = backend(() => json(200, {}));
      expect(await new Session(cookies, fetchFn).ensure(ACCOUNT)).toBe("ok");
      expect(calls).toHaveLength(0);
    });

    it("renews a token the browser considers stale, ahead of its expiry", async () => {
      const { cookies, jar } = fakeCookies({
        [COOKIES.account]: token(100),
        [COOKIES.refresh]: "r1",
      });
      const minted = token(3600);
      const { fetchFn, calls } = backend(() =>
        json(200, { access_token: minted, refresh_token: "r2", token_type: "bearer" })
      );
      expect(await new Session(cookies, fetchFn).ensure(ACCOUNT)).toBe("ok");
      expect(calls.map((c) => c.path)).toEqual(["/auth/refresh"]);
      expect(jar.get(COOKIES.account)).toBe(minted);
    });

    it("reports ended without a refresh token, and when the refresh is refused", async () => {
      const none = fakeCookies();
      expect(
        await new Session(none.cookies, backend(() => json(200, {})).fetchFn).ensure(ACCOUNT)
      ).toBe("ended");
      const { cookies, jar } = fakeCookies({ [COOKIES.refresh]: "r1" });
      const { fetchFn } = backend(() => json(401, { detail: "Token has expired." }));
      expect(await new Session(cookies, fetchFn).ensure(ACCOUNT)).toBe("ended");
      expect(jar.size).toBe(0);
    });

    it("reports unavailable, session intact, when the backend fails", async () => {
      const { cookies, jar } = fakeCookies({ [COOKIES.refresh]: "r1" });
      const { fetchFn } = backend(() => json(503, { detail: "Database not ready." }));
      expect(await new Session(cookies, fetchFn).ensure(ACCOUNT)).toBe("unavailable");
      expect(jar.get(COOKIES.refresh)).toBe("r1");
    });
  });

  describe("defer mode (the browser's proxy)", () => {
    const code = async (response: Response) => ((await response.json()) as { code: string }).code;

    it("asks for a refresh instead of spending the refresh token", async () => {
      const { cookies, jar } = fakeCookies({ [COOKIES.refresh]: "r1" });
      const { fetchFn, calls } = backend(() => json(200, {}));
      const response = await new Session(cookies, fetchFn).fetchFor(
        ACCOUNT,
        "defer"
      )("https://api.test/api/v1/users/me");
      expect(response.status).toBe(401);
      expect(await code(response)).toBe("token_refresh_required");
      expect(calls).toHaveLength(0);
      expect(jar.get(COOKIES.refresh)).toBe("r1");
    });

    it("reports session_ended when there is nothing to refresh with", async () => {
      const { cookies } = fakeCookies();
      const { fetchFn, calls } = backend(() => json(200, {}));
      const response = await new Session(cookies, fetchFn).fetchFor(
        ACCOUNT,
        "defer"
      )("https://api.test/api/v1/users/me");
      expect(await code(response)).toBe("session_ended");
      expect(calls).toHaveLength(0);
    });

    it("drops a token the backend calls expired and asks for a refresh, without retrying", async () => {
      const { cookies, jar } = fakeCookies({
        [COOKIES.account]: token(3600),
        [expiryCookie(ACCOUNT)]: "9999999999",
        [COOKIES.refresh]: "r1",
      });
      const { fetchFn, calls } = backend(() => expired());
      const response = await new Session(cookies, fetchFn).fetchFor(
        ACCOUNT,
        "defer"
      )("https://api.test/api/v1/users/me");
      expect(await code(response)).toBe("token_refresh_required");
      expect(calls.map((c) => c.path)).toEqual(["/users/me"]);
      expect(jar.has(COOKIES.account)).toBe(false);
      expect(jar.has(expiryCookie(ACCOUNT))).toBe(false);
      expect(jar.get(COOKIES.refresh)).toBe("r1");
    });

    it("drops a revoked workspace token only, and asks for a refresh", async () => {
      const account = token(3600);
      const { cookies, jar } = fakeCookies({
        [COOKIES.account]: account,
        [workspaceCookie(WS_A)]: token(3600, WS_A),
        [COOKIES.refresh]: "r1",
      });
      const { fetchFn } = backend(() => json(401, { detail: "Workspace token has been revoked." }));
      const response = await new Session(cookies, fetchFn).fetchFor(
        workspace(WS_A),
        "defer"
      )("https://api.test/api/v1/connections");
      expect(await code(response)).toBe("token_refresh_required");
      expect(jar.has(workspaceCookie(WS_A))).toBe(false);
      expect(jar.get(COOKIES.account)).toBe(account);
    });

    it("sends a usable token straight through", async () => {
      const access = token(3600);
      const { cookies } = fakeCookies({ [COOKIES.account]: access, [COOKIES.refresh]: "r1" });
      const { fetchFn, calls } = backend(() => json(200, {}));
      const response = await new Session(cookies, fetchFn).fetchFor(
        ACCOUNT,
        "defer"
      )("https://api.test/api/v1/users/me");
      expect(response.status).toBe(200);
      expect(calls).toEqual([{ path: "/users/me", auth: `Bearer ${access}`, body: null }]);
    });
  });

  it("returns no user without cookies", async () => {
    const { cookies } = fakeCookies();
    const { fetchFn, calls } = backend(() => json(200, {}));
    expect(await new Session(cookies, fetchFn).user()).toBeNull();
    expect(calls).toHaveLength(0);
  });
});
