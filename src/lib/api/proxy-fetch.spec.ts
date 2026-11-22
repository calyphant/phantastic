import { afterEach, describe, expect, it, vi } from "vitest";
import {
  IMPERSONATION_ENDED,
  INSUFFICIENT_ROLE,
  REFRESH_REQUIRED,
  SESSION_ENDED,
  createProxyFetch,
} from "./proxy-fetch";
import { ACCOUNT, workspace } from "./scope";

const reply = (status: number, body: unknown = null) =>
  new Response(body === null ? null : JSON.stringify(body), { status });

const request = (init?: RequestInit) => new Request("https://app.test/api/v1/users/me", init);

function setup(fresh = true, refresh = () => Promise.resolve(reply(204))) {
  const hooks = {
    onEnd: vi.fn(),
    onImpersonationEnd: vi.fn(),
    onRoleRefused: vi.fn(),
    isFresh: vi.fn(() => fresh),
    refresh: vi.fn(refresh),
  };
  return { hooks, proxyFetch: createProxyFetch(hooks) };
}

afterEach(() => vi.unstubAllGlobals());

describe("createProxyFetch", () => {
  it("passes a normal response through without refreshing or ending the session", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(200)));
    const { hooks, proxyFetch } = setup();
    const response = await proxyFetch(request(), ACCOUNT);
    expect(response.status).toBe(200);
    expect(hooks.refresh).not.toHaveBeenCalled();
    expect(hooks.onEnd).not.toHaveBeenCalled();
  });

  it("refreshes first when the token is not known to be fresh", async () => {
    const order: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        order.push("call");
        return reply(200);
      })
    );
    const { proxyFetch } = setup(false, async () => {
      order.push("refresh");
      return reply(204);
    });
    await proxyFetch(request(), ACCOUNT);
    expect(order).toEqual(["refresh", "call"]);
  });

  it("still sends the call when the early refresh fails", async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply(200));
    vi.stubGlobal("fetch", fetchMock);
    const { proxyFetch } = setup(false, () => Promise.reject(new TypeError("offline")));
    expect((await proxyFetch(request(), ACCOUNT)).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("refreshes and sends the call again, body included, when the proxy asks for a refresh", async () => {
    const bodies: string[] = [];
    const fetchMock = vi.fn(async (input: Request) => {
      bodies.push(await input.text());
      return bodies.length === 1 ? reply(401, { code: REFRESH_REQUIRED }) : reply(200);
    });
    vi.stubGlobal("fetch", fetchMock);
    const { hooks, proxyFetch } = setup();
    const response = await proxyFetch(request({ method: "POST", body: "payload" }), ACCOUNT);
    expect(response.status).toBe(200);
    expect(hooks.refresh).toHaveBeenCalledOnce();
    expect(bodies).toEqual(["payload", "payload"]);
  });

  it("asks for a refresh once only", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(async () => reply(401, { code: REFRESH_REQUIRED }));
    vi.stubGlobal("fetch", fetchMock);
    const { hooks, proxyFetch } = setup();
    const response = await proxyFetch(request(), ACCOUNT);
    expect(response.status).toBe(401);
    expect(hooks.refresh).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("answers with the refusal and ends the session when the refresh says it is over", async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply(401, { code: REFRESH_REQUIRED }));
    vi.stubGlobal("fetch", fetchMock);
    const { hooks, proxyFetch } = setup(true, async () => reply(401, { code: SESSION_ENDED }));
    const response = await proxyFetch(request(), ACCOUNT);
    expect(((await response.json()) as { code: string }).code).toBe(SESSION_ENDED);
    expect(hooks.onEnd).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("answers with the refusal, session intact, when the workspace cannot be entered", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(401, { code: REFRESH_REQUIRED })));
    const { hooks, proxyFetch } = setup(true, async () =>
      reply(403, { code: "workspace_unavailable" })
    );
    const response = await proxyFetch(request(), ACCOUNT);
    expect(response.status).toBe(403);
    expect(hooks.onEnd).not.toHaveBeenCalled();
  });

  it("ends the session on session_ended and does not retry", async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply(401, { code: SESSION_ENDED }));
    vi.stubGlobal("fetch", fetchMock);
    const { hooks, proxyFetch } = setup();
    const response = await proxyFetch(request(), ACCOUNT);
    expect(response.status).toBe(401);
    expect(hooks.onEnd).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("leaves other 401s to the caller", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(401, { code: "invalid_credentials" })));
    const { hooks, proxyFetch } = setup();
    await proxyFetch(request(), ACCOUNT);
    expect(hooks.onEnd).not.toHaveBeenCalled();
    expect(hooks.refresh).not.toHaveBeenCalled();
  });

  it("reports an ended impersonation without ending the session or refreshing", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(401, { code: IMPERSONATION_ENDED })));
    const { hooks, proxyFetch } = setup();
    const response = await proxyFetch(request(), ACCOUNT);
    expect(response.status).toBe(401);
    expect(hooks.onImpersonationEnd).toHaveBeenCalledOnce();
    expect(hooks.onEnd).not.toHaveBeenCalled();
    expect(hooks.refresh).not.toHaveBeenCalled();
  });

  describe("role refusals", () => {
    const WS = "0f3c1c7e-5a21-4c0e-9d49-2b1a6f9d8e10";
    const refused = (code: string) =>
      reply(403, { code, error: "Requires editor role.", detail: { code } });

    it("reports INSUFFICIENT_ROLE on a workspace call, with the workspace, and passes the answer on", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(refused(INSUFFICIENT_ROLE)));
      const { hooks, proxyFetch } = setup();
      const response = await proxyFetch(request(), workspace(WS));
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ code: INSUFFICIENT_ROLE });
      expect(hooks.onRoleRefused).toHaveBeenCalledExactlyOnceWith(WS);
    });

    it("stays quiet for any other 403, and for an account call", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(refused("READ_ONLY_CONNECTION")));
      const { hooks, proxyFetch } = setup();
      await proxyFetch(request(), workspace(WS));
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(refused(INSUFFICIENT_ROLE)));
      await proxyFetch(request(), ACCOUNT);
      expect(hooks.onRoleRefused).not.toHaveBeenCalled();
    });
  });
});
