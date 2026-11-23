import type { Cookies } from "@sveltejs/kit";
import { describe, expect, it, vi } from "vitest";
import { ACCOUNT, expiryCookie, workspace } from "#lib/api/index.ts";
import { COOKIES, Session, guestCookie, workspaceCookie } from "./session.ts";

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

  describe("share-link guest sessions", () => {
    const redeemed = (workspaceId: string, guest = "guest-1", expires: string | null = null) =>
      json(200, {
        workspace_id: workspaceId,
        guest_session_token: guest,
        token: "raw-share-token",
        expires_at: expires,
        redemption: { expires_at: expires },
      });
    const shareMappings = (jar: Map<string, string>) =>
      [...jar.keys()].filter((name) => name.startsWith("caly_share_"));

    it("keeps the guest session in cookies and returns no token", async () => {
      const { cookies, jar } = fakeCookies();
      const { fetchFn, calls } = backend(() => redeemed(WS_A));
      const access = await new Session(cookies, fetchFn).openShareLink("raw-share-token", "key-1");
      expect(access).toEqual({ workspaceId: WS_A, access: "guest", expiresAt: null });
      expect(JSON.stringify(access)).not.toContain("guest-1");
      expect(calls).toEqual([
        { path: "/teams/share-links/raw-share-token/redeem", auth: null, body: null },
      ]);
      expect(jar.get(guestCookie(WS_A))).toBe("guest-1");
      expect(jar.has(expiryCookie(workspace(WS_A)))).toBe(true);
      // The mapping is keyed by a digest, so the share link itself is not in a cookie name.
      expect(shareMappings(jar)).toHaveLength(1);
      expect(shareMappings(jar)[0]).not.toContain("raw-share-token");
    });

    it("resumes the earlier guest session when the same link is opened again", async () => {
      const { cookies } = fakeCookies();
      const { fetchFn, calls } = backend(() => redeemed(WS_A));
      const session = new Session(cookies, fetchFn);
      await session.openShareLink("raw-share-token", "key-1");
      await session.openShareLink("raw-share-token", "key-2");
      expect(calls[1].body).toEqual({ guest_session_token: "guest-1" });
    });

    it("sends the guest token to its own workspace only, in either mode", async () => {
      const { cookies } = fakeCookies({ [guestCookie(WS_A)]: "guest-1" });
      const { fetchFn, calls } = backend(() => json(200, {}));
      const session = new Session(cookies, fetchFn);
      await session.fetchFor(workspace(WS_A), "defer")("https://api.test/api/v1/connections");
      await session.fetchFor(workspace(WS_A))("https://api.test/api/v1/connections");
      expect(calls.map((c) => c.auth)).toEqual(["Bearer guest-1", "Bearer guest-1"]);
      expect(session.currentToken(workspace(WS_B))).toBeNull();
      expect(session.currentToken(ACCOUNT)).toBeNull();
    });

    it("drops a refused guest session and leaves the account session alone", async () => {
      const account = token(3600);
      const { cookies, jar } = fakeCookies({
        [COOKIES.account]: account,
        [COOKIES.refresh]: "r1",
        [guestCookie(WS_A)]: "guest-1",
        [expiryCookie(workspace(WS_A))]: "9999999999",
      });
      const { fetchFn, calls } = backend(() =>
        json(401, { detail: "Invalid or expired share guest session." })
      );
      const response = await new Session(cookies, fetchFn).fetchFor(
        workspace(WS_A),
        "defer"
      )("https://api.test/api/v1/connections");
      expect(response.status).toBe(401);
      expect(((await response.json()) as { code: string }).code).toBe("guest_session_ended");
      expect(calls).toHaveLength(1);
      expect(jar.has(guestCookie(WS_A))).toBe(false);
      expect(jar.has(expiryCookie(workspace(WS_A)))).toBe(false);
      expect(jar.get(COOKIES.account)).toBe(account);
      expect(jar.get(COOKIES.refresh)).toBe("r1");
    });

    it("gives a signed-in member their own access and stores no guest session", async () => {
      const member = token(3600, WS_A);
      const { cookies, jar } = fakeCookies({
        [COOKIES.account]: token(3600),
        [COOKIES.refresh]: "r1",
      });
      const { fetchFn, calls } = backend((path) =>
        path === "/auth/refresh"
          ? json(200, { access_token: member, refresh_token: "r2", token_type: "bearer" })
          : redeemed(WS_A)
      );
      const session = new Session(cookies, fetchFn);
      expect(await session.openShareLink("raw-share-token", "key-1")).toEqual({
        workspaceId: WS_A,
        access: "member",
        expiresAt: null,
      });
      expect(jar.has(guestCookie(WS_A))).toBe(false);
      expect(jar.get(workspaceCookie(WS_A))).toBe(member);
      // Opening the link again redeems nothing: a member does not consume the link's uses.
      await session.openShareLink("raw-share-token", "key-2");
      expect(calls.filter((c) => c.path.endsWith("/redeem"))).toHaveLength(1);
    });

    it("keeps a signed-in non-member as a guest", async () => {
      const { cookies, jar } = fakeCookies({
        [COOKIES.account]: token(3600),
        [COOKIES.refresh]: "r1",
      });
      const { fetchFn } = backend((path) =>
        path === "/auth/refresh"
          ? json(403, { detail: "Not a member of the requested workspace." })
          : redeemed(WS_A)
      );
      const session = new Session(cookies, fetchFn);
      expect((await session.openShareLink("raw-share-token", "key-1")).access).toBe("guest");
      expect(await session.ensure(workspace(WS_A))).toBe("ok");
      expect(jar.get(guestCookie(WS_A))).toBe("guest-1");
      expect(jar.get(COOKIES.refresh)).toBe("r1");
    });

    it("replaces a guest session with the person's own token once they can get one", async () => {
      const member = token(3600, WS_A);
      const { cookies, jar } = fakeCookies({
        [COOKIES.refresh]: "r1",
        [guestCookie(WS_A)]: "guest-1",
      });
      const { fetchFn } = backend(() =>
        json(200, { access_token: member, refresh_token: "r2", token_type: "bearer" })
      );
      const session = new Session(cookies, fetchFn);
      expect(await session.ensure(workspace(WS_A))).toBe("ok");
      expect(jar.has(guestCookie(WS_A))).toBe(false);
      expect(session.currentToken(workspace(WS_A))).toBe(member);
    });

    it("bounds the guest cookie by the link's expiry", async () => {
      const set = vi.fn();
      const { cookies } = fakeCookies();
      (cookies as unknown as { set: typeof set }).set = set;
      const soon = new Date(Date.now() + 3600_000).toISOString();
      const { fetchFn } = backend(() => redeemed(WS_A, "guest-1", soon));
      const access = await new Session(cookies, fetchFn).openShareLink("raw-share-token", "key-1");
      expect(access.expiresAt).toBe(soon);
      const guest = set.mock.calls.find(([name]) => name === guestCookie(WS_A));
      expect(guest?.[2]).toMatchObject({ httpOnly: true, sameSite: "lax" });
      expect(guest?.[2].maxAge).toBeGreaterThan(3500);
      expect(guest?.[2].maxAge).toBeLessThanOrEqual(3600);
    });

    it("passes on the backend's refusal for a dead link and stores nothing", async () => {
      const { cookies, jar } = fakeCookies();
      const { fetchFn } = backend(() =>
        json(404, { detail: "Share link not found or exhausted." })
      );
      await expect(
        new Session(cookies, fetchFn).openShareLink("raw-share-token", "key-1")
      ).rejects.toMatchObject({ status: 404 });
      expect(jar.size).toBe(0);
    });

    it("rejects a response without the fields it relies on", async () => {
      const { cookies, jar } = fakeCookies();
      const { fetchFn } = backend(() => json(200, { workspace_id: "nope" }));
      await expect(
        new Session(cookies, fetchFn).openShareLink("raw-share-token", "key-1")
      ).rejects.toMatchObject({ status: 502, code: "invalid_response" });
      expect(jar.size).toBe(0);
    });

    it("sign-out removes guest sessions too", async () => {
      const { cookies, jar } = fakeCookies({ [guestCookie(WS_A)]: "guest-1" });
      await new Session(cookies, backend(() => json(200, {})).fetchFn).signOut();
      expect(jar.size).toBe(0);
    });
  });

  it("returns no user without cookies", async () => {
    const { cookies } = fakeCookies();
    const { fetchFn, calls } = backend(() => json(200, {}));
    expect(await new Session(cookies, fetchFn).user()).toBeNull();
    expect(calls).toHaveLength(0);
  });
});

describe("Session, last-used workspace (task 14, D5)", () => {
  it("remembers a workspace and forgets it when leaving that one only", () => {
    const { cookies, jar } = fakeCookies();
    const session = new Session(cookies, backend(() => json(500, {})).fetchFn);
    session.rememberWorkspace(WS_A);
    expect(session.rememberedWorkspace()).toBe(WS_A);
    session.leaveWorkspace(WS_B);
    expect(jar.get(COOKIES.lastWorkspace)).toBe(WS_A);
    session.leaveWorkspace(WS_A);
    expect(jar.has(COOKIES.lastWorkspace)).toBe(false);
  });

  it("keeps it through sign-out, since it holds no credential", async () => {
    const { cookies, jar } = fakeCookies({
      [COOKIES.account]: token(3600),
      [COOKIES.refresh]: "r1",
      [COOKIES.lastWorkspace]: WS_A,
    });
    await new Session(
      cookies,
      backend(() => new Response(null, { status: 204 })).fetchFn
    ).signOut();
    expect([...jar.keys()]).toEqual([COOKIES.lastWorkspace]);
  });
});
