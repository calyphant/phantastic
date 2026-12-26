import { isHttpError, isRedirect, type Cookies } from "@sveltejs/kit";
import { describe, expect, it, vi } from "vitest";
import { load as accountLoad } from "../../routes/(account)/+layout.server.ts";
import { load as adminLoad } from "../../routes/admin/+layout.server.ts";
import { load as supportSessionLoad } from "../../routes/admin/support/session/+layout.server.ts";
import { load as connectionLoad } from "../../routes/w/[workspaceId]/c/[connectionId]/+layout.server.ts";
import { load as workspaceLoad } from "../../routes/w/[workspaceId]/+layout.server.ts";
import { WORKSPACE_ROLE } from "#lib/features/access/freshness.ts";
import { COOKIES, Session, guestCookie, workspaceCookie } from "./session.ts";

// Every layout guard in F13, run as SvelteKit runs it: a server `load` with the real Session over
// fake cookies and a fake backend (tasks 70 to 73, verification task 86).

vi.stubEnv("VITE_API_URL", "https://api.test");

const ORIGIN = "https://app.test";
const WS = "0f3c1c7e-5a21-4c0e-9d49-2b1a6f9d8e10";
const CONN = "3a9e1f20-6b7c-4d8e-9f01-a2b3c4d5e6f7";

let counter = 0;
const jwt = (claims: Record<string, unknown> = {}) => {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "none" })}.${part({
    exp: Math.floor(Date.now() / 1000) + 900,
    workspace_id: null,
    jti: ++counter,
    ...claims,
  })}.sig`;
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const user = (extra: Record<string, unknown> = {}) => ({
  id: "u1",
  email: "ada@example.com",
  full_name: "Ada",
  avatar: null,
  avatar_url: null,
  created_at: "2026-01-01T00:00:00Z",
  is_verified: true,
  onboarded: true,
  onboarded_at: "2026-01-01T00:00:00Z",
  onboarding_completed_at: "2026-01-01T00:00:00Z",
  onboarding_started_at: "2026-01-01T00:00:00Z",
  workspace_slots_total: 1,
  is_superadmin: false,
  ...extra,
});

type Backend = (path: string, auth: string | null) => Response;

function event(options: {
  path: string;
  cookies?: Record<string, string>;
  backend?: Backend;
  params?: Record<string, string>;
  routeId?: string;
}) {
  const jar = new Map(Object.entries(options.cookies ?? {}));
  const cookies = {
    get: (name: string) => jar.get(name),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  } as unknown as Cookies;
  const backend = options.backend ?? (() => json(500, {}));
  const upstream = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    return backend(
      new URL(request.url).pathname.replace("/api/v1", ""),
      request.headers.get("authorization")
    );
  }) as unknown as typeof fetch;
  const url = new URL(`${ORIGIN}${options.path}`);
  const depends = vi.fn();
  return {
    jar,
    depends,
    event: {
      depends,
      fetch: upstream,
      url,
      cookies,
      params: options.params ?? {},
      route: { id: options.routeId ?? null },
      locals: { session: new Session(cookies, upstream) },
      parent: async () => ({}),
    } as never,
  };
}

/** Run a load and say how it ended: data, a redirect, or an error status. */
async function outcome(run: () => unknown) {
  try {
    return { data: await run() };
  } catch (thrown) {
    if (isRedirect(thrown)) return { redirect: thrown.location };
    if (isHttpError(thrown)) return { status: thrown.status };
    throw thrown;
  }
}

const signedIn = { [COOKIES.account]: jwt(), [COOKIES.refresh]: "r1" };

describe("(account) guard", () => {
  it("sends a signed-out visitor to sign in with the path only", async () => {
    const { event: e } = event({ path: "/workspaces?tab=all" });
    expect(await outcome(() => accountLoad(e))).toEqual({
      redirect: `/login?next=${encodeURIComponent("/workspaces?tab=all")}`,
    });
  });

  it("never carries an origin in next, even for a path that starts with two slashes", async () => {
    const { event: e } = event({ path: "//evil.example/workspaces" });
    const result = await outcome(() => accountLoad(e));
    expect(result).toEqual({
      redirect: `/login?next=${encodeURIComponent("/evil.example/workspaces")}`,
    });
    const next = new URL(result.redirect!, ORIGIN).searchParams.get("next")!;
    expect(new URL(next, ORIGIN).origin).toBe(ORIGIN);
  });

  it("sends an unfinished first run to /welcome, but lets /welcome itself render", async () => {
    const backend: Backend = () => json(200, user({ onboarding_completed_at: null }));
    const away = event({ path: "/workspaces", cookies: signedIn, backend });
    expect(await outcome(() => accountLoad(away.event))).toEqual({ redirect: "/welcome" });
    const here = event({
      path: "/welcome",
      cookies: signedIn,
      backend,
      routeId: "/(account)/welcome",
    });
    expect(await outcome(() => accountLoad(here.event))).toHaveProperty("data.user.id", "u1");
  });

  it("answers 503 rather than signing out when the API fails a live session", async () => {
    const { event: e } = event({ path: "/workspaces", cookies: signedIn });
    expect(await outcome(() => accountLoad(e))).toEqual({ status: 503 });
  });
});

describe("w/[workspaceId] guard", () => {
  it("answers 404 for an id that is not a uuid, before any request", async () => {
    const backend = vi.fn<Backend>(() => json(200, {}));
    const { event: e } = event({ path: "/w/nope", params: { workspaceId: "nope" }, backend });
    expect(await outcome(() => workspaceLoad(e))).toEqual({ status: 404 });
    expect(backend).not.toHaveBeenCalled();
  });

  it("sends a non-member back to /workspaces with a notice", async () => {
    const { event: e, jar } = event({
      path: `/w/${WS}`,
      params: { workspaceId: WS },
      cookies: signedIn,
      backend: (path) =>
        path === "/auth/refresh" ? json(403, { detail: "Not a member" }) : json(500, {}),
    });
    expect(await outcome(() => workspaceLoad(e))).toEqual({ redirect: "/workspaces" });
    expect(jar.get("notice")).toBe("workspace_unavailable");
  });

  it("lets a member in with the workspace token it holds", async () => {
    const { event: e } = event({
      path: `/w/${WS}`,
      params: { workspaceId: WS },
      cookies: { ...signedIn, [workspaceCookie(WS)]: jwt({ workspace_id: WS }) },
      backend: () => json(200, user()),
    });
    expect(await outcome(() => workspaceLoad(e))).toMatchObject({
      data: { workspaceId: WS, access: "member", user: { id: "u1" } },
    });
  });

  it("declares the role dependency, so a role refusal can reload the role alone (task 27)", async () => {
    const { event: e, depends } = event({
      path: `/w/${WS}`,
      params: { workspaceId: WS },
      cookies: { ...signedIn, [workspaceCookie(WS)]: jwt({ workspace_id: WS }) },
      backend: () => json(200, user()),
    });
    await outcome(() => workspaceLoad(e));
    expect(depends).toHaveBeenCalledWith(WORKSPACE_ROLE);
  });

  it("lets a share-link guest in without an account", async () => {
    const { event: e } = event({
      path: `/w/${WS}`,
      params: { workspaceId: WS },
      cookies: { [guestCookie(WS)]: "guest-token" },
    });
    expect(await outcome(() => workspaceLoad(e))).toEqual({
      data: {
        workspaceId: WS,
        access: "guest",
        user: null,
        name: null,
        role: null,
        impersonating: false,
        aiStatus: null,
      },
    });
  });

  it("sends a signed-out visitor to sign in", async () => {
    const { event: e } = event({ path: `/w/${WS}/connections`, params: { workspaceId: WS } });
    expect(await outcome(() => workspaceLoad(e))).toEqual({
      redirect: `/login?next=${encodeURIComponent(`/w/${WS}/connections`)}`,
    });
  });

  it("keeps workspaces closed while viewing as another user", async () => {
    const { event: e, jar } = event({
      path: `/w/${WS}`,
      params: { workspaceId: WS },
      cookies: { ...signedIn, [COOKIES.impersonate]: jwt() },
    });
    expect(await outcome(() => workspaceLoad(e))).toEqual({ redirect: "/workspaces" });
    expect(jar.get("notice")).toBe("workspace_closed_while_viewing");
  });
});

describe("c/[connectionId] guard", () => {
  const params = { workspaceId: WS, connectionId: CONN };
  const wsToken = jwt({ workspace_id: WS });
  const cookies = { ...signedIn, [workspaceCookie(WS)]: wsToken };

  it("sends a missing connection to the workspace's connections with a notice", async () => {
    const { event: e, jar } = event({
      path: `/w/${WS}/c/${CONN}`,
      params,
      cookies,
      backend: () => json(404, { detail: { code: "CONNECTION_NOT_FOUND" } }),
    });
    expect(await outcome(() => connectionLoad(e))).toEqual({ redirect: `/w/${WS}/connections` });
    expect(jar.get("notice")).toBe("connection_not_found");
  });

  it("returns the connection and the plan's keep-alive, read with the workspace token", async () => {
    const seen: string[] = [];
    const { event: e } = event({
      path: `/w/${WS}/c/${CONN}`,
      params,
      cookies,
      backend: (path, auth) => {
        seen.push(`${path} ${auth}`);
        return path.includes("/billing/limits/")
          ? json(200, { tier: "team", limits: { can_keep_alive: false } })
          : json(200, { id: CONN, name: "main" });
      },
    });
    expect(await outcome(() => connectionLoad(e))).toMatchObject({
      data: { connection: { id: CONN }, canKeepAlive: false, tier: "team" },
    });
    expect(seen.every((line) => line.endsWith(`Bearer ${wsToken}`))).toBe(true);
    expect(seen).toHaveLength(2);
  });

  it("leaves keep-alive unknown when the limits cannot be read", async () => {
    const { event: e } = event({
      path: `/w/${WS}/c/${CONN}`,
      params,
      cookies,
      backend: (path) =>
        path.includes("/billing/limits/") ? json(503, {}) : json(200, { id: CONN, name: "main" }),
    });
    expect(await outcome(() => connectionLoad(e))).toMatchObject({
      data: { connection: { id: CONN }, canKeepAlive: null, tier: null },
    });
  });
});

describe("admin guards", () => {
  it("answers 404 to anyone who is not a superadmin, and to a signed-out visitor", async () => {
    const member = event({ path: "/admin", cookies: signedIn, backend: () => json(200, user()) });
    expect(await outcome(() => adminLoad(member.event))).toEqual({ status: 404 });
    const out = event({ path: "/admin" });
    expect(await outcome(() => adminLoad(out.event))).toEqual({ status: 404 });
  });

  it("checks the staff member themselves while they view as another user", async () => {
    const staffToken = signedIn[COOKIES.account];
    const { event: e } = event({
      path: "/admin",
      cookies: { ...signedIn, [COOKIES.impersonate]: jwt() },
      backend: (_path, auth) => json(200, user({ is_superadmin: auth === `Bearer ${staffToken}` })),
    });
    expect(await outcome(() => adminLoad(e))).toMatchObject({
      data: { staff: { is_superadmin: true } },
    });
  });

  it("sends support back to its requests without a live support session", async () => {
    const { event: e } = event({ path: "/admin/support/session", cookies: signedIn });
    expect(await outcome(() => supportSessionLoad(e))).toEqual({
      redirect: "/admin/support/access",
    });
    const live = event({
      path: "/admin/support/session",
      cookies: { ...signedIn, [COOKIES.support]: jwt({ type: "support" }) },
    });
    expect(await outcome(() => supportSessionLoad(live.event))).toEqual({ data: {} });
  });
});
