import type { Cookies } from "@sveltejs/kit";
import { describe, expect, it, vi } from "vitest";
import { WORKSPACE_HEADER } from "#lib/api/index.ts";
import { COOKIES, Session, workspaceCookie } from "#lib/server/session.ts";
import { GET } from "./+server.ts";

// Which token the proxy attaches, by path and scope (task 66, validation task 91).

vi.stubEnv("VITE_API_URL", "https://api.test");

const ORIGIN = "https://app.test";
const WS = "0f3c1c7e-5a21-4c0e-9d49-2b1a6f9d8e10";

let counter = 0;
const token = (claims: Record<string, unknown> = {}) => {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "none" })}.${part({
    exp: Math.floor(Date.now() / 1000) + 900,
    workspace_id: null,
    jti: ++counter,
    ...claims,
  })}.sig`;
};

const STAFF = token();
const VIEWED = token();
const SUPPORT = token({ type: "support" });
const WS_TOKEN = token({ workspace_id: WS });

async function proxy(path: string, cookies: Record<string, string>, workspaceId?: string) {
  const jar = new Map(Object.entries(cookies));
  const fake = {
    get: (name: string) => jar.get(name),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  } as unknown as Cookies;
  const sent: (string | null)[] = [];
  const upstream = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    sent.push(new Request(input, init).headers.get("authorization"));
    return new Response("{}", { status: 200 });
  }) as unknown as typeof fetch;
  const url = new URL(`${ORIGIN}/api/v1/${path}`);
  const headers = new Headers();
  if (workspaceId) headers.set(WORKSPACE_HEADER, workspaceId);
  const event = {
    request: new Request(url, { headers }),
    url,
    params: { path },
    locals: { session: new Session(fake, upstream) },
  };
  const response = await GET(event as unknown as Parameters<typeof GET>[0]);
  return { response, sent };
}

const staffOnly = { [COOKIES.account]: STAFF, [COOKIES.refresh]: "r1" };

describe("/api/v1 proxy: which token goes", () => {
  it("never sends the support token outside support/session", async () => {
    const { sent } = await proxy("teams/x", { ...staffOnly, [COOKIES.support]: SUPPORT });
    expect(sent).toEqual([`Bearer ${STAFF}`]);
  });

  it("refuses support/session without a support token", async () => {
    const { response, sent } = await proxy("support/session", staffOnly);
    expect(response.status).toBe(401);
    expect(sent).toEqual([]);
  });

  it("sends only the support token to support/session", async () => {
    const { sent } = await proxy("support/session/connections", {
      ...staffOnly,
      [COOKIES.support]: SUPPORT,
    });
    expect(sent).toEqual([`Bearer ${SUPPORT}`]);
  });

  it("allows admin/* with the account token", async () => {
    const { response, sent } = await proxy("admin/users", staffOnly);
    expect(response.status).toBe(200);
    expect(sent).toEqual([`Bearer ${STAFF}`]);
  });

  it("sends the impersonation token on users/me while viewing as someone", async () => {
    const { sent } = await proxy("users/me", { ...staffOnly, [COOKIES.impersonate]: VIEWED });
    expect(sent).toEqual([`Bearer ${VIEWED}`]);
  });

  it("sends the staff token on admin/* while viewing as someone", async () => {
    const { sent } = await proxy("admin/users", { ...staffOnly, [COOKIES.impersonate]: VIEWED });
    expect(sent).toEqual([`Bearer ${STAFF}`]);
  });

  it("never sends the impersonation token on a workspace path", async () => {
    const { response, sent } = await proxy(
      "connections",
      { ...staffOnly, [COOKIES.impersonate]: VIEWED, [workspaceCookie(WS)]: WS_TOKEN },
      WS
    );
    expect(response.status).toBe(403);
    expect(sent).toEqual([]);
  });

  it("refuses staff and support paths under a workspace scope", async () => {
    for (const path of ["admin/users", "support/session"]) {
      const { response, sent } = await proxy(path, staffOnly, WS);
      expect(response.status).toBe(404);
      expect(sent).toEqual([]);
    }
  });
});
