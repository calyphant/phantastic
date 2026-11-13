import { describe, expect, it, vi } from "vitest";

// ApiClient reads `$app/env/public` for its default base URL. Stub it so no SvelteKit runtime is needed.
vi.mock("$app/env/public", () => ({ PUBLIC_API_BASE_URL: "" }));

import { ApiClient } from "./client";
import { BillingApi, numericPlanLimits } from "./platform/billing";
import { toApiResult } from "./transport";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function clientWith(fetchImpl: typeof fetch, onAuthFailure?: () => Promise<string | null>) {
  return new ApiClient({ baseUrl: "https://api.test", fetch: fetchImpl, onAuthFailure });
}

describe("generated client transport", () => {
  it("calls the versioned path on the root URL and sends no token on a public read", async () => {
    const seen: Request[] = [];
    const api = clientWith(async (input) => {
      seen.push(input as Request);
      return json([]);
    });

    const result = await new BillingApi(api).listPlans();

    expect(result.ok).toBe(true);
    expect(new URL(seen[0].url).pathname).toBe("/api/v1/billing/plans");
    expect(seen[0].headers.has("Authorization")).toBe(false);
  });

  it("sends the product routes to their versioned paths, encoding the path segments", async () => {
    const urls: string[] = [];
    const api = clientWith(async (input) => {
      urls.push(new URL((input as Request).url).pathname);
      return json({});
    });
    const billing = new BillingApi(api);

    await billing.listProducts();
    await billing.getProduct("ai_credit_pack" as never, "pack 10");

    expect(urls).toEqual([
      "/api/v1/billing/products",
      "/api/v1/billing/products/ai_credit_pack/pack%2010",
    ]);
  });

  it("retries a 401 once, pinned to the token the refresh minted (C5, C6)", async () => {
    const calls: { auth: string | null; body: string }[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const request = input as Request;
      calls.push({
        auth: request.headers.get("Authorization"),
        body: await request.clone().text(),
      });
      return calls.length === 1 ? json({ detail: "Token has expired." }, 401) : json({ ok: true });
    });
    const recover = vi.fn(async () => "minted-token");
    const api = clientWith(fetchImpl as unknown as typeof fetch, recover);

    const result = await toApiResult(
      api.generated.post({
        url: "/api/v1/billing/checkout",
        headers: { Authorization: "Bearer stale-token" },
        body: { plan: "team" },
      }) as never
    );

    expect(result.ok).toBe(true);
    expect(recover).toHaveBeenCalledTimes(1);
    expect(calls.map((c) => c.auth)).toEqual(["Bearer stale-token", "Bearer minted-token"]);
    expect(calls[1].body).toBe(calls[0].body);
    expect(calls[1].body).toContain("team");
  });

  it("does not retry a 403 that is not the account-scope failure", async () => {
    const fetchImpl = vi.fn(async () => json({ detail: "workspace_forbidden" }, 403));
    const recover = vi.fn(async () => "minted-token");
    const api = clientWith(fetchImpl as unknown as typeof fetch, recover);

    const result = await toApiResult(
      api.generated.get({ url: "/api/v1/x", headers: { Authorization: "Bearer t" } }) as never
    );

    expect(result.ok).toBe(false);
    expect(recover).not.toHaveBeenCalled();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("retries the account-scope 403", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json({ detail: "Interactive account access token required." }, 403))
      .mockResolvedValueOnce(json({ ok: true }));
    const recover = vi.fn(async () => "account-token");
    const api = clientWith(fetchImpl as unknown as typeof fetch, recover);

    const result = await toApiResult(
      api.generated.get({ url: "/api/v1/x", headers: { Authorization: "Bearer ws" } }) as never
    );

    expect(result.ok).toBe(true);
    expect(recover).toHaveBeenCalledTimes(1);
  });

  it("returns the original failure when the refresh cannot recover (no loop)", async () => {
    const fetchImpl = vi.fn(async () => json({ detail: "Token has been revoked." }, 401));
    const recover = vi.fn(async () => null);
    const api = clientWith(fetchImpl as unknown as typeof fetch, recover);

    const result = await toApiResult(
      api.generated.get({ url: "/api/v1/x", headers: { Authorization: "Bearer t" } }) as never
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.status).toBe(401);
    expect(recover).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("never retries an unauthenticated request", async () => {
    const fetchImpl = vi.fn(async () => json({ detail: "nope" }, 401));
    const recover = vi.fn(async () => "x");
    const api = clientWith(fetchImpl as unknown as typeof fetch, recover);

    await toApiResult(api.generated.get({ url: "/api/v1/x" }) as never);

    expect(recover).not.toHaveBeenCalled();
  });
});

describe("toApiResult", () => {
  it("normalises an error body into the shared ApiError", async () => {
    const response = json({ detail: "Not found." }, 404);
    const result = await toApiResult(
      Promise.resolve({ data: undefined, error: { detail: "Not found." }, response })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.status).toBe(404);
      expect(result.error.error).toBe("Not found.");
    }
  });

  it("treats a listed non-2xx status as an answer with a body", async () => {
    const body = { status: "degraded" };
    const result = await toApiResult(
      Promise.resolve({ data: undefined, error: body, response: json(body, 503) }),
      { acceptStatuses: [503] }
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data).toEqual(body);
  });
});

describe("numericPlanLimits", () => {
  it("keeps finite numbers and drops everything else", () => {
    expect(
      numericPlanLimits({ connections: 3, name: "x", bad: Number.NaN, unlimited: null })
    ).toEqual({ connections: 3 });
    expect(numericPlanLimits(undefined)).toEqual({});
  });
});
