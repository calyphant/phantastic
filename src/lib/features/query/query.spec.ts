import { afterEach, describe, expect, it, vi } from "vitest";
import { ACCOUNT, ApiError, workspace } from "#lib/api/index.ts";
import { createQueryClient, retryRead } from "./client.ts";
import { scopedKey } from "./keys.ts";
import { seedFromLoad } from "./seed.ts";

const apiError = (status: number) => new ApiError({ status, code: "X" });

describe("retryRead", () => {
  it.each([400, 401, 403, 404, 409, 422, 429])("does not retry a %i", (status) => {
    expect(retryRead(0, apiError(status))).toBe(false);
  });

  it("retries a 5xx and a lost request, at most twice", () => {
    expect(retryRead(0, apiError(503))).toBe(true);
    expect(retryRead(1, new TypeError("Failed to fetch"))).toBe(true);
    expect(retryRead(2, apiError(503))).toBe(false);
  });
});

describe("createQueryClient", () => {
  it("never retries a mutation and makes a new cache each time", () => {
    const a = createQueryClient();
    const b = createQueryClient();
    expect(a).not.toBe(b);
    expect(a.getDefaultOptions().mutations?.retry).toBe(0);
    expect(a.getDefaultOptions().queries?.retry).toBe(retryRead);
  });

  it("does not fetch on the server", () => {
    // The node project is the server: `browser` is false there.
    expect(createQueryClient().getDefaultOptions().queries?.enabled).toBe(false);
  });
});

describe("scopedKey", () => {
  it("starts with the scope, so two workspaces never share a key", () => {
    const a = scopedKey(workspace("11111111-1111-4111-8111-111111111111"), "schema", "tables");
    const b = scopedKey(workspace("22222222-2222-4222-8222-222222222222"), "schema", "tables");
    expect(a[0]).toBe("11111111-1111-4111-8111-111111111111");
    expect(a).not.toEqual(b);
    expect(scopedKey(ACCOUNT, "account", "me", { page: 2 })).toEqual([
      "account",
      "account",
      "me",
      { page: 2 },
    ]);
  });
});

describe("seedFromLoad", () => {
  afterEach(() => vi.useRealTimers());

  it("dates the data at the server's read", () => {
    vi.useFakeTimers({ now: 10_000 });
    expect(seedFromLoad({ id: 1 }, 9_000)).toEqual({
      initialData: { id: 1 },
      initialDataUpdatedAt: 9_000,
    });
  });

  it("caps a server clock that runs ahead at now", () => {
    vi.useFakeTimers({ now: 10_000 });
    expect(seedFromLoad([], 60_000).initialDataUpdatedAt).toBe(10_000);
  });
});
