import { afterEach, describe, expect, it, vi } from "vitest";
import { ACCOUNT, expiryCookie, workspace } from "./scope";
import { refreshSession, secondsLeft } from "./session-refresh";

const WS = workspace("0f3c1c7e-5a21-4c0e-9d49-2b1a6f9d8e10");
const at = (seconds: number) => Math.floor(Date.now() / 1000 + seconds);

afterEach(() => vi.unstubAllGlobals());

describe("secondsLeft", () => {
  it("reads the scope's own expiry cookie", () => {
    const cookies = `theme=dark; ${expiryCookie(ACCOUNT)}=${at(600)}; ${expiryCookie(WS)}=${at(30)}`;
    expect(secondsLeft(ACCOUNT, cookies)).toBeGreaterThan(590);
    expect(secondsLeft(WS, cookies)).toBeLessThanOrEqual(30);
    expect(secondsLeft(WS, cookies)).toBeGreaterThan(20);
  });

  it("is 0 when the cookie is missing, past or not a number", () => {
    expect(secondsLeft(ACCOUNT, "")).toBe(0);
    expect(secondsLeft(ACCOUNT, `${expiryCookie(ACCOUNT)}=${at(-5)}`)).toBe(0);
    expect(secondsLeft(ACCOUNT, `${expiryCookie(ACCOUNT)}=soon`)).toBe(0);
  });
});

describe("refreshSession", () => {
  const stubFetch = () => {
    let running = 0;
    let most = 0;
    const bodies: unknown[] = [];
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      running += 1;
      most = Math.max(most, running);
      bodies.push(JSON.parse(String(init.body)));
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", fetchMock);
    return { fetchMock, bodies, most: () => most };
  };

  it("names the workspace, or nothing for the account", async () => {
    const { fetchMock, bodies } = stubFetch();
    await refreshSession(ACCOUNT);
    await refreshSession(WS);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/session/refresh");
    expect(bodies).toEqual([{}, { workspace_id: WS.kind === "workspace" && WS.workspaceId }]);
  });

  it("runs one refresh at a time without the Web Locks API", async () => {
    vi.stubGlobal("navigator", {});
    const { most, fetchMock } = stubFetch();
    await Promise.all([refreshSession(ACCOUNT), refreshSession(WS), refreshSession(ACCOUNT)]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(most()).toBe(1);
  });

  it("keeps the queue moving after a failed refresh", async () => {
    vi.stubGlobal("navigator", {});
    vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(new TypeError("offline")));
    await expect(refreshSession(ACCOUNT)).rejects.toThrow("offline");
    const { fetchMock } = stubFetch();
    await refreshSession(ACCOUNT);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("uses the Web Locks API when the browser has it", async () => {
    const request = vi.fn((_name: string, run: () => Promise<unknown>) => run());
    vi.stubGlobal("navigator", { locks: { request } });
    stubFetch();
    await refreshSession(ACCOUNT);
    expect(request).toHaveBeenCalledWith("caly-session-refresh", expect.any(Function));
  });
});
