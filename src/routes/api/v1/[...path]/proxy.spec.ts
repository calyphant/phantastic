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

async function proxy(
  path: string,
  cookies: Record<string, string>,
  workspaceId?: string,
  answer: () => Response = () => new Response("{}", { status: 200 })
) {
  const jar = new Map(Object.entries(cookies));
  const fake = {
    get: (name: string) => jar.get(name),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  } as unknown as Cookies;
  const sent: (string | null)[] = [];
  const urls: string[] = [];
  const upstream = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const outgoing = new Request(input, init);
    sent.push(outgoing.headers.get("authorization"));
    urls.push(new URL(outgoing.url).pathname);
    return answer();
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
  return { response, sent, urls };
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

describe("/api/v1 proxy: the path that goes upstream (task 83)", () => {
  // SvelteKit decodes the path before the proxy sees it, so these are what `%5C` and `%252e`
  // in a request turn into. A URL parser reads both as separators and dot segments.
  it.each([
    ["users/x\\..\\..\\auth/login", "/api/v1/users/x%5C..%5C..%5Cauth/login"],
    ["users/%2e%2e/auth/login", "/api/v1/users/%252e%252e/auth/login"],
    ["users/.%2e/internal/x", "/api/v1/users/.%252e/internal/x"],
    ["admin/%2E%2E/%2e%2e/auth/refresh", "/api/v1/admin/%252E%252E/%252e%252e/auth/refresh"],
  ])("sends %s upstream as the segments it checked", async (path, expected) => {
    const { urls } = await proxy(path, staffOnly);
    expect(urls).toEqual([expected]);
    expect(urls[0]).not.toMatch(/^\/api\/v1\/(auth|internal)\//);
  });

  it("keeps an ordinary path and its query as they were", async () => {
    const { urls } = await proxy("users/me", staffOnly);
    expect(urls).toEqual(["/api/v1/users/me"]);
  });

  it.each(["auth/login", "internal/sync/x", "users/../auth/login", "users//me"])(
    "refuses %s before anything is sent",
    async (path) => {
      const { response, urls } = await proxy(path, staffOnly);
      expect(response.status).toBe(404);
      expect(urls).toEqual([]);
    }
  );
});

describe("/api/v1 proxy: response headers (task 4)", () => {
  it("passes the notification paging headers and still drops set-cookie", async () => {
    const { response } = await proxy("notifications", staffOnly, undefined, () => {
      const headers = new Headers({ "x-total-count": "120", "x-has-more": "true" });
      headers.append("set-cookie", "upstream=1");
      return new Response("[]", { status: 200, headers });
    });
    expect(response.headers.get("x-total-count")).toBe("120");
    expect(response.headers.get("x-has-more")).toBe("true");
    expect(response.headers.get("set-cookie")).toBeNull();
  });
});

describe("/api/v1 proxy: Phase 2 workspace paths (task 13)", () => {
  const withWorkspace = { ...staffOnly, [workspaceCookie(WS)]: WS_TOKEN };
  const GRANT = "66666666-6666-4666-8666-666666666661";

  it.each([
    `teams/workspaces/${WS}/members`,
    "audit",
    `workspaces/${WS}/support-access/${GRANT}/revoke`,
    "users/me/api-keys",
    "backups/storage/summary",
    `billing/limits/${WS}`,
    `billing/workspace/${WS}/ai-credits`,
  ])("sends the workspace token on %s", async (path) => {
    const { response, sent, urls } = await proxy(path, withWorkspace, WS);
    expect(response.status).toBe(200);
    expect(sent).toEqual([`Bearer ${WS_TOKEN}`]);
    expect(urls).toEqual([`/api/v1/${path}`]);
  });

  it("sends the account token to accept an invite", async () => {
    const { sent, urls } = await proxy("teams/invites/tok/accept", staffOnly);
    expect(sent).toEqual([`Bearer ${STAFF}`]);
    expect(urls).toEqual(["/api/v1/teams/invites/tok/accept"]);
  });

  it("refuses a path outside the allowlist under a workspace scope", async () => {
    const { response, urls } = await proxy("internal/audit/export", withWorkspace, WS);
    expect(response.status).toBe(404);
    expect(urls).toEqual([]);
  });
});

describe("/api/v1 proxy: the Phase 3 connection routes (task 10)", () => {
  const C = "44444444-4444-4444-8444-444444444444";
  const scoped = { [COOKIES.refresh]: "r1", [workspaceCookie(WS)]: WS_TOKEN };

  it.each([
    "connections/test",
    `connections/${C}/ping`,
    `connections/${C}/heartbeat`,
    `connections/${C}/ssl-mode`,
    `connections/${C}/ca-bundle`,
    `connections/${C}/baseline/reonboard`,
  ])("sends %s upstream with the workspace token", async (path) => {
    const { sent, urls } = await proxy(path, scoped, WS);
    expect(urls).toEqual([`/api/v1/${path}`]);
    expect(sent).toEqual([`Bearer ${WS_TOKEN}`]);
  });

  it("refuses a dot segment under connections before anything is sent", async () => {
    const { response, urls } = await proxy(`connections/${C}/../../auth/login`, scoped, WS);
    expect(response.status).toBe(404);
    expect(urls).toEqual([]);
  });
});
