import type { ErrorEvent } from "@sentry/sveltekit";
import { describe, expect, it } from "vitest";
import {
  redactUrl,
  scrubBreadcrumb,
  scrubEvent,
  scrubTransaction,
  type TransactionEvent,
} from "./sentry-scrub.ts";

describe("redactUrl", () => {
  it("drops the query string and fragment", () => {
    expect(redactUrl("https://app.test/verify-email?token=abc123#x")).toBe(
      "https://app.test/verify-email"
    );
    expect(redactUrl("wss://api.test/api/v1/teams/workspaces/w1/ws?token=eyJhbGciOi")).toBe(
      "wss://api.test/api/v1/teams/workspaces/w1/ws"
    );
  });

  it("redacts share and invite tokens in the path", () => {
    expect(redactUrl("https://app.test/share/raw-share-token")).toBe(
      "https://app.test/share/[redacted]"
    );
    expect(redactUrl("POST /api/v1/teams/invites/inv-secret/accept")).toBe(
      "POST /api/v1/teams/invites/[redacted]/accept"
    );
    expect(redactUrl("/api/v1/teams/workspaces/w1/share-links/tok/redeem?x=1")).toBe(
      "/api/v1/teams/workspaces/w1/share-links/[redacted]/redeem"
    );
  });

  it("leaves an ordinary path alone", () => {
    expect(redactUrl("GET /api/v1/connections/c1")).toBe("GET /api/v1/connections/c1");
  });
});

describe("scrubEvent", () => {
  const event = (): ErrorEvent => ({
    type: undefined,
    transaction: "POST /share/raw-share-token",
    user: { id: "u1", email: "ada@example.com", ip_address: "203.0.113.9", username: "ada" },
    request: {
      url: "https://app.test/api/v1/billing/checkout?debug=1",
      method: "POST",
      data: { card_number: "4242424242424242", cvv: "123" },
      cookies: { caly_refresh: "secret" },
      query_string: "token=abc",
      headers: {
        Cookie: "caly_refresh=secret",
        Authorization: "Bearer eyJ",
        "X-Workspace-Id": "w1",
        "User-Agent": "test",
        "content-type": "application/json",
      },
    },
    breadcrumbs: [
      { category: "console", message: "rows", data: { arguments: [{ ssn: "1" }] } },
      {
        category: "fetch",
        data: { url: "/api/v1/query/c1/execute?x=1", method: "POST", status_code: 200 },
      },
    ],
  });

  it("removes the request payload, cookies, query and credentials", () => {
    const text = JSON.stringify(scrubEvent(event()));
    for (const secret of ["4242424242424242", "123", "secret", "eyJ", "token=abc", "debug=1"]) {
      expect(text).not.toContain(secret);
    }
  });

  it("keeps what is needed to find the failure", () => {
    const clean = scrubEvent(event());
    expect(clean.request).toEqual({
      method: "POST",
      url: "https://app.test/api/v1/billing/checkout",
      headers: { "User-Agent": "test", "content-type": "application/json" },
    });
    expect(clean.user).toEqual({ id: "u1" });
    expect(clean.transaction).toBe("POST /share/[redacted]");
    expect(clean.breadcrumbs).toEqual([
      {
        category: "fetch",
        message: undefined,
        data: { url: "/api/v1/query/c1/execute", method: "POST", status_code: 200 },
      },
    ]);
  });

  it("copes with an event that has none of those parts", () => {
    expect(scrubEvent({ type: undefined })).toEqual({ type: undefined });
  });
});

describe("scrubBreadcrumb", () => {
  it("drops console output", () => {
    expect(scrubBreadcrumb({ category: "console", message: "SELECT * FROM users" })).toBeNull();
  });

  it("redacts navigation targets and drops bodies", () => {
    expect(
      scrubBreadcrumb({
        category: "navigation",
        data: { from: "/login", to: "/reset-password?token=abc", request_body: "sql" },
      })
    ).toEqual({
      category: "navigation",
      message: undefined,
      data: { from: "/login", to: "/reset-password" },
    });
  });
});

describe("scrubTransaction", () => {
  it("redacts span descriptions and span data", () => {
    const transaction = {
      type: "transaction",
      transaction: "GET /share/raw-share-token",
      spans: [
        {
          description: "GET https://api.test/api/v1/teams/workspaces/w1/ws?token=eyJ",
          data: {
            "http.url": "https://api.test/x?token=eyJ",
            "http.query": "token=eyJ",
            "http.request.body": "card",
            "http.method": "GET",
          },
        },
      ],
      contexts: {
        trace: { data: { "url.full": "https://app.test/share/tok", "http.query": "a=1" } },
      },
    } as unknown as TransactionEvent;
    const clean = scrubTransaction(transaction);
    const text = JSON.stringify(clean);
    expect(text).not.toContain("eyJ");
    expect(text).not.toContain("card");
    expect(text).not.toContain("raw-share-token");
    expect(clean.spans?.[0].data).toEqual({
      "http.url": "https://api.test/x",
      "http.method": "GET",
    });
    expect(clean.contexts?.trace?.data).toEqual({
      "url.full": "https://app.test/share/[redacted]",
    });
  });
});
