import type { Cookies } from "@sveltejs/kit";
import { describe, expect, it, vi } from "vitest";
import { expiryCookie, workspace } from "#lib/api/index.ts";
import { COOKIES, Session, guestCookie, workspaceCookie } from "#lib/server/session.ts";
import { DELETE } from "./+server.ts";

vi.stubEnv("VITE_API_URL", "https://api.test");

const WS_A = "0f3c1c7e-5a21-4c0e-9d49-2b1a6f9d8e10";
const WS_B = "7d2a4b86-1c53-4f7e-8a90-3e6d5c1b9f22";
const ORIGIN = "https://app.test";

function call(
  cookies: Record<string, string>,
  options: { origin?: string; workspaceId?: string } = {}
) {
  const jar = new Map(Object.entries(cookies));
  const fake = {
    get: (name: string) => jar.get(name),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  } as unknown as Cookies;
  const workspaceId = options.workspaceId ?? WS_A;
  const url = new URL(`${ORIGIN}/api/session/workspace/${workspaceId}`);
  const request = new Request(url, {
    method: "DELETE",
    headers: { origin: options.origin ?? ORIGIN },
  });
  const event = {
    request,
    url,
    params: { workspaceId },
    locals: { session: new Session(fake, fetch) },
  };
  const response = DELETE(event as unknown as Parameters<typeof DELETE>[0]) as Response;
  return { response, jar };
}

describe("DELETE /api/session/workspace/[workspaceId]", () => {
  const held = {
    [COOKIES.account]: "account-token",
    [COOKIES.refresh]: "refresh-token",
    [workspaceCookie(WS_A)]: "ws-a-token",
    [expiryCookie(workspace(WS_A))]: "1900000000",
    [guestCookie(WS_A)]: "guest-a",
    caly_share_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa: WS_A,
    [workspaceCookie(WS_B)]: "ws-b-token",
    caly_share_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb: WS_B,
  };

  it("drops only that workspace's token, guest session and share mapping", () => {
    const { response, jar } = call(held);
    expect(response.status).toBe(204);
    expect([...jar.keys()].sort()).toEqual(
      [
        COOKIES.account,
        COOKIES.refresh,
        workspaceCookie(WS_B),
        "caly_share_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      ].sort()
    );
  });

  it("is idempotent", () => {
    expect(call({}).response.status).toBe(204);
  });

  it("refuses another origin and a malformed id", () => {
    expect(call(held, { origin: "https://evil.test" }).response.status).toBe(403);
    expect(call(held, { workspaceId: "not-a-uuid" }).response.status).toBe(400);
  });
});
