import { afterEach, describe, expect, it, vi } from "vitest";
import { createProxyFetch } from "./proxy-fetch";

const reply = (status: number, body: unknown = null) =>
  new Response(body === null ? null : JSON.stringify(body), { status });

afterEach(() => vi.unstubAllGlobals());

describe("createProxyFetch", () => {
  it("passes a normal response through without ending the session", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(200)));
    const onEnd = vi.fn();
    const response = await createProxyFetch(onEnd)(new Request("https://app.test/api/v1/users/me"));
    expect(response.status).toBe(200);
    expect(onEnd).not.toHaveBeenCalled();
  });

  it("ends the session on session_ended and does not retry", async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply(401, { code: "session_ended" }));
    vi.stubGlobal("fetch", fetchMock);
    const onEnd = vi.fn();
    const response = await createProxyFetch(onEnd)(new Request("https://app.test/api/v1/users/me"));
    expect(response.status).toBe(401);
    expect(onEnd).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("leaves other 401s to the caller", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(401, { code: "invalid_credentials" })));
    const onEnd = vi.fn();
    await createProxyFetch(onEnd)(new Request("https://app.test/x"));
    expect(onEnd).not.toHaveBeenCalled();
  });
});
