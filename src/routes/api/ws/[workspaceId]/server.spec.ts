import type { Cookies } from "@sveltejs/kit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Session, guestCookie, workspaceCookie } from "#lib/server/session.ts";
import { GET } from "./+server.ts";

vi.stubEnv("VITE_API_URL", "https://api.test");

const WS_A = "0f3c1c7e-5a21-4c0e-9d49-2b1a6f9d8e10";
const ORIGIN = "https://app.test";

const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const memberToken = `${part({ alg: "none" })}.${part({
  exp: Math.floor(Date.now() / 1000) + 3600,
  workspace_id: WS_A,
})}.sig`;

function call(options: {
  cookies?: Record<string, string>;
  headers?: Record<string, string>;
  workspaceId?: string;
}) {
  const jar = new Map(Object.entries(options.cookies ?? {}));
  const cookies = {
    get: (name: string) => jar.get(name),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  } as unknown as Cookies;
  const workspaceId = options.workspaceId ?? WS_A;
  const url = new URL(`${ORIGIN}/api/ws/${workspaceId}`);
  const request = new Request(url, {
    headers: { upgrade: "websocket", origin: ORIGIN, ...options.headers },
  });
  const event = {
    request,
    url,
    params: { workspaceId },
    cookies,
    locals: { session: new Session(cookies, fetch) },
  };
  return GET(event as unknown as Parameters<typeof GET>[0]);
}

const codeOf = async (response: Response) => ((await response.json()) as { code: string }).code;

afterEach(() => vi.unstubAllGlobals());

describe("GET /api/ws/[workspaceId]", () => {
  it("refuses a plain request", async () => {
    const response = await call({ headers: { upgrade: "" } });
    expect(response.status).toBe(426);
  });

  it("refuses another origin before looking at any cookie", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await call({
      headers: { origin: "https://evil.test" },
      cookies: { [workspaceCookie(WS_A)]: memberToken },
    });
    expect(response.status).toBe(403);
    expect(await codeOf(response)).toBe("forbidden_origin");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses a workspace id that is not a uuid", async () => {
    expect((await call({ workspaceId: "nope" })).status).toBe(400);
  });

  it("asks for a refresh, or a sign in, when there is no token to attach", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await codeOf(await call({ cookies: { caly_refresh: "r1" } }))).toBe(
      "token_refresh_required"
    );
    expect(await codeOf(await call({}))).toBe("session_ended");
    // Browser-facing: it must never spend the refresh token.
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forwards the upgrade with the member token in the query", async () => {
    const fetchMock = vi.fn(
      async (_url: URL, _init: RequestInit) => new Response(null, { status: 403 })
    );
    vi.stubGlobal("fetch", fetchMock);
    const response = await call({ cookies: { [workspaceCookie(WS_A)]: memberToken } });
    const [target, init] = fetchMock.mock.calls[0];
    expect(target.origin + target.pathname).toBe(
      `https://api.test/api/v1/teams/workspaces/${WS_A}/ws`
    );
    expect(target.searchParams.get("token")).toBe(memberToken);
    expect(new Headers(init.headers).get("upgrade")).toBe("websocket");
    // A refused handshake is reported without the token or the upstream URL.
    expect(response.status).toBe(403);
    const body = await response.text();
    expect(body).toContain("socket_unavailable");
    expect(body).not.toContain(memberToken);
  });

  it("attaches a guest session when that is all the browser has", async () => {
    const fetchMock = vi.fn(async (_url: URL) => new Response(null, { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await call({ cookies: { [guestCookie(WS_A)]: "guest-1" } });
    expect(fetchMock.mock.calls[0][0].searchParams.get("token")).toBe("guest-1");
    expect(response.status).toBe(502);
  });

  it("reports an unreachable backend", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    const response = await call({ cookies: { [workspaceCookie(WS_A)]: memberToken } });
    expect(response.status).toBe(502);
  });
});
