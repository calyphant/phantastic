import { isRedirect } from "@sveltejs/kit";
import { beforeEach, describe, expect, it, vi } from "vitest";

// "Sign out everywhere" (account.md, "Security"; auth.md `POST /logout/all`). Only a 204 or a
// 401 ends this session: any other failure left every token alive, and saying otherwise would
// leave a stolen device signed in while the person believes it is not (C12, D2).

const api = vi.hoisted(() => ({ logoutAll: vi.fn() }));
vi.mock("#lib/api/index.ts", async (original) => ({
  ...(await original<typeof import("#lib/api/index.ts")>()),
  logoutAll: api.logoutAll,
}));
vi.mock("#paraglide/runtime.js", async (original) => ({
  ...(await original<object>()),
  localizeHref: (href: string) => href,
}));

const { ApiError } = await import("#lib/api/index.ts");
const { actions } = await import("./+page.server.ts");

async function signOutEverywhere(impersonating = false) {
  const endLocally = vi.fn();
  const locals = {
    session: {
      impersonation: () => (impersonating ? { expiresAt: "", serverNow: "" } : null),
      client: () => ({}),
      endLocally,
    },
  };
  const request = new Request("http://console.test/account/security?/logoutAll", {
    method: "POST",
    body: new FormData(),
  });
  try {
    const result = await actions.logoutAll({ request, locals } as never);
    return { endLocally, result, redirectTo: null as string | null };
  } catch (thrown) {
    if (!isRedirect(thrown)) throw thrown;
    return { endLocally, result: null, redirectTo: thrown.location };
  }
}

const statusOf = (result: unknown) => (result as { status?: number } | null)?.status;
const kindOf = (result: unknown) =>
  (result as { data?: { form?: { message?: { kind?: string } } } } | null)?.data?.form?.message
    ?.kind;

beforeEach(() => vi.clearAllMocks());

describe("logoutAll action", () => {
  it("ends the session and goes to sign-in when the API agreed", async () => {
    api.logoutAll.mockResolvedValueOnce(undefined);
    const { endLocally, redirectTo } = await signOutEverywhere();
    expect(endLocally).toHaveBeenCalledOnce();
    expect(redirectTo).toBe("/login");
  });

  it("ends the session when this token was already dead (401)", async () => {
    api.logoutAll.mockRejectedValueOnce(new ApiError({ status: 401, code: "unknown" }));
    const { endLocally, redirectTo } = await signOutEverywhere();
    expect(endLocally).toHaveBeenCalledOnce();
    expect(redirectTo).toBe("/login");
  });

  it.each([
    ["a 429", new ApiError({ status: 429, code: "unknown" }), 429, "rate-limited"],
    ["no connection", new ApiError({ status: 0, code: "network_error" }), 400, "network"],
  ])("keeps the session and says it failed on %s", async (_label, error, status, kind) => {
    api.logoutAll.mockRejectedValueOnce(error);
    const { endLocally, redirectTo, result } = await signOutEverywhere();
    expect(endLocally).not.toHaveBeenCalled();
    expect(redirectTo).toBeNull();
    expect(statusOf(result)).toBe(status);
    expect(kindOf(result)).toBe(kind);
  });

  it("sends nothing while a staff member views as the person (D7)", async () => {
    const { endLocally, result } = await signOutEverywhere(true);
    expect(api.logoutAll).not.toHaveBeenCalled();
    expect(endLocally).not.toHaveBeenCalled();
    expect(kindOf(result)).toBe("read-only");
  });
});
