import type { Cookies } from "@sveltejs/kit";
import { describe, expect, it, vi } from "vitest";
import {
  ACCOUNT,
  IMPERSONATION_ENDED,
  IMPERSONATION_NO_WORKSPACE,
  SUPPORT_SESSION_ENDED,
  workspace,
} from "#lib/api/index.ts";
import { COOKIES, Session, workspaceCookie } from "./session.ts";

// The three tokens a staff member can hold at once (task 64): their own, a support session token
// and an impersonation token. Each call must carry exactly the one its path and scope allow.

vi.stubEnv("VITE_API_URL", "https://api.test");

const WS = "0f3c1c7e-5a21-4c0e-9d49-2b1a6f9d8e10";
const API = "https://api.test/api/v1";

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

function backend(handler: (path: string, auth: string | null) => Response = () => json(200, {})) {
  const calls: { path: string; auth: string | null }[] = [];
  const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const path = new URL(request.url).pathname.replace("/api/v1", "");
    const auth = request.headers.get("authorization");
    calls.push({ path, auth });
    return handler(path, auth);
  }) as unknown as typeof fetch;
  return { fetchFn, calls };
}

const codeOf = async (response: Response) => ((await response.json()) as { code: string }).code;

const staff = token(3600);
const viewed = token(900);
const support = jwt({ exp: Math.floor(Date.now() / 1000) + 3600, type: "support" });

describe("Session: viewing as another user", () => {
  const held = () => ({
    [COOKIES.account]: staff,
    [COOKIES.refresh]: "r1",
    [COOKIES.impersonate]: viewed,
    [workspaceCookie(WS)]: token(3600, WS),
  });

  it("sends the impersonation token on account calls, as the viewer", async () => {
    const { cookies } = fakeCookies(held());
    const { fetchFn, calls } = backend();
    await new Session(cookies, fetchFn).fetchFor(ACCOUNT)(`${API}/users/me`);
    expect(calls).toEqual([{ path: "/users/me", auth: `Bearer ${viewed}` }]);
  });

  it("keeps the staff token for staff calls", async () => {
    const { cookies } = fakeCookies(held());
    const { fetchFn, calls } = backend();
    await new Session(cookies, fetchFn).staffFetch()(`${API}/admin/users`);
    expect(calls).toEqual([{ path: "/admin/users", auth: `Bearer ${staff}` }]);
  });

  it("refuses workspace calls before they leave, and never mints a workspace token", async () => {
    const { cookies } = fakeCookies(held());
    const { fetchFn, calls } = backend();
    const session = new Session(cookies, fetchFn);
    const response = await session.fetchFor(workspace(WS))(`${API}/connections`);
    expect(response.status).toBe(403);
    expect(await codeOf(response)).toBe(IMPERSONATION_NO_WORKSPACE);
    expect(await session.ensure(workspace(WS))).toBe("forbidden");
    expect(session.currentToken(workspace(WS))).toBeNull();
    expect(calls).toEqual([]);
  });

  it("drops a refused impersonation token: the proxy says so, a server load answers as staff", async () => {
    const refusing = (path: string, auth: string | null) =>
      auth === `Bearer ${viewed}` ? json(401, { code: "unauthorized" }) : json(200, {});

    const proxied = fakeCookies(held());
    const viaProxy = backend(refusing);
    const response = await new Session(proxied.cookies, viaProxy.fetchFn).fetchFor(
      ACCOUNT,
      "defer"
    )(`${API}/users/me`);
    expect(await codeOf(response)).toBe(IMPERSONATION_ENDED);
    expect(proxied.jar.has(COOKIES.impersonate)).toBe(false);
    expect(proxied.jar.get(COOKIES.account)).toBe(staff);

    const loaded = fakeCookies(held());
    const viaLoad = backend(refusing);
    const session = new Session(loaded.cookies, viaLoad.fetchFn);
    expect((await session.fetchFor(ACCOUNT)(`${API}/users/me`)).status).toBe(200);
    expect(viaLoad.calls.map((call) => call.auth)).toEqual([`Bearer ${viewed}`, `Bearer ${staff}`]);
    expect(session.impersonation()).toBeNull();
    // Never refreshed.
    expect(viaLoad.calls.some((call) => call.path === "/auth/refresh")).toBe(false);
  });

  it("reports a token past its end instead of quietly sending the staff token", async () => {
    const { cookies, jar } = fakeCookies({ ...held(), [COOKIES.impersonate]: token(-5) });
    const { fetchFn, calls } = backend();
    const response = await new Session(cookies, fetchFn).fetchFor(
      ACCOUNT,
      "defer"
    )(`${API}/users/me`);
    expect(await codeOf(response)).toBe(IMPERSONATION_ENDED);
    expect(calls).toEqual([]);
    expect(jar.has(COOKIES.impersonate)).toBe(false);
  });

  it("stores the view beside the staff session and stops without touching it", () => {
    const { cookies, jar } = fakeCookies({ [COOKIES.account]: staff, [COOKIES.refresh]: "r1" });
    const session = new Session(cookies, fetch);
    const expiresAt = new Date(Date.now() + 900_000).toISOString();
    session.startImpersonation(viewed, expiresAt);
    expect(jar.get(COOKIES.impersonate)).toBe(viewed);
    expect(Date.parse(session.impersonation()!.expiresAt)).toBeGreaterThan(Date.now());
    session.stopImpersonation();
    expect([...jar.keys()].sort()).toEqual([COOKIES.account, COOKIES.refresh].sort());
  });

  it("signs out with the staff token, and sign-out clears the view and the support session", async () => {
    const { cookies, jar } = fakeCookies({ ...held(), [COOKIES.support]: support });
    const { fetchFn, calls } = backend();
    await new Session(cookies, fetchFn).signOut();
    expect(calls).toEqual([{ path: "/auth/logout", auth: `Bearer ${staff}` }]);
    expect(jar.size).toBe(0);
  });
});

describe("Session: support session", () => {
  it("sends only the support token to support/session, and drops it when refused", async () => {
    const { cookies, jar } = fakeCookies({
      [COOKIES.account]: staff,
      [COOKIES.refresh]: "r1",
      [COOKIES.support]: support,
    });
    const { fetchFn, calls } = backend((_path, auth) =>
      auth === `Bearer ${support}` ? json(401, { code: SUPPORT_SESSION_ENDED }) : json(200, {})
    );
    const session = new Session(cookies, fetchFn);
    const response = await session.supportFetch()(`${API}/support/session`);
    expect(response.status).toBe(401);
    expect(calls).toEqual([{ path: "/support/session", auth: `Bearer ${support}` }]);
    expect(jar.has(COOKIES.support)).toBe(false);
  });

  it("refuses support/session without a support token, never falling back to another", async () => {
    const { cookies } = fakeCookies({ [COOKIES.account]: staff, [COOKIES.refresh]: "r1" });
    const { fetchFn, calls } = backend();
    const response = await new Session(cookies, fetchFn).supportFetch()(`${API}/support/session`);
    expect(response.status).toBe(401);
    expect(await codeOf(response)).toBe(SUPPORT_SESSION_ENDED);
    expect(calls).toEqual([]);
  });

  it("never attaches the support token to account or staff calls", async () => {
    const { cookies } = fakeCookies({
      [COOKIES.account]: staff,
      [COOKIES.refresh]: "r1",
      [COOKIES.support]: support,
    });
    const { fetchFn, calls } = backend();
    const session = new Session(cookies, fetchFn);
    await session.fetchFor(ACCOUNT)(`${API}/teams/x`);
    await session.staffFetch()(`${API}/support/access-requests`);
    expect(calls.every((call) => call.auth === `Bearer ${staff}`)).toBe(true);
  });

  it("ends on the backend and forgets the token, even when the backend refuses", async () => {
    const { cookies, jar } = fakeCookies({ [COOKIES.support]: support });
    const { fetchFn, calls } = backend(() => json(401, { code: SUPPORT_SESSION_ENDED }));
    const session = new Session(cookies, fetchFn);
    await session.endSupport();
    await session.endSupport();
    expect(calls).toEqual([{ path: "/support/session/end", auth: `Bearer ${support}` }]);
    expect(jar.has(COOKIES.support)).toBe(false);
    expect(session.hasSupportSession()).toBe(false);
  });

  it("a new sign-in drops a view and a support session left by the last one", () => {
    const { cookies, jar } = fakeCookies({
      [COOKIES.impersonate]: viewed,
      [COOKIES.support]: support,
    });
    new Session(cookies, fetch).storeLogin({
      access_token: token(3600),
      refresh_token: "r9",
      token_type: "bearer",
    });
    expect(jar.has(COOKIES.impersonate)).toBe(false);
    expect(jar.has(COOKIES.support)).toBe(false);
  });
});
