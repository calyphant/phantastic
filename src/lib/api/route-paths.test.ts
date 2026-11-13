import { describe, expect, it, vi } from "vitest";

// ApiClient reads `$app/env/public` for its default base URL. Stub it so no SvelteKit runtime is needed.
vi.mock("$app/env/public", () => ({ PUBLIC_API_BASE_URL: "" }));

import { ApiClient } from "./client";
import { BillingApi } from "./platform/billing";
import { NotificationsApi } from "./platform/notifications";
import { ConnectionApi } from "./engine/connection";
import { MigrationsApi } from "./engine/migrations";
import { SchemaApi } from "./engine/schema";

// One behaviour test per route that has no source-matching contract script of its own: the request
// goes through a fake fetch, and the verb, path, query and body are what the contract says. The
// ids are real-looking so id validators let the call through.
const ID = "3f2b8a52-6f0d-4d6c-9a43-2f6c0f5d7a10";

interface Seen {
  method: string;
  path: string;
  body: string;
}

function harness(status = 200) {
  const seen: Seen[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const method = input instanceof Request ? input.method : (init?.method ?? "GET");
    const body = input instanceof Request ? await input.clone().text() : String(init?.body ?? "");
    seen.push({ method, path: `${url.pathname}${url.search}`, body });
    return status === 204
      ? new Response(null, { status })
      : new Response("{}", { status, headers: { "content-type": "application/json" } });
  });
  const client = new ApiClient({
    baseUrl: "https://api.test",
    fetch: fetchImpl as unknown as typeof fetch,
    getAccessToken: () => "token",
  });
  return { client, seen };
}

type Case = {
  name: string;
  status?: number;
  run: (client: ApiClient) => Promise<unknown>;
  method: string;
  path: string;
  body?: unknown;
};

const cases: Case[] = [
  {
    name: "billing.authorizeCheckout",
    run: (c) => new BillingApi(c).authorizeCheckout("chk 1", { kind: "pin", pin: "1234" }),
    method: "POST",
    path: "/api/v1/billing/checkout/chk%201/authorize",
    body: { kind: "pin", pin: "1234" },
  },
  {
    name: "billing.getInvoice",
    run: (c) => new BillingApi(c).getInvoice("inv/1"),
    method: "GET",
    path: "/api/v1/billing/invoices/inv%2F1",
  },
  {
    name: "billing.getInvoicePdf",
    run: (c) => new BillingApi(c).getInvoicePdf("inv-1"),
    method: "GET",
    path: "/api/v1/billing/invoices/inv-1/pdf",
  },
  {
    name: "billing.listInvoices",
    run: (c) => new BillingApi(c).listInvoices({ limit: 5, offset: 10 }),
    method: "GET",
    path: "/api/v1/billing/invoices?limit=5&offset=10",
  },
  {
    name: "billing.getPersonalBillingAccount",
    run: (c) => new BillingApi(c).getPersonalBillingAccount(),
    method: "GET",
    path: "/api/v1/billing/billing-account",
  },
  {
    name: "billing.updatePersonalBillingAccount",
    run: (c) => new BillingApi(c).updatePersonalBillingAccount({ legal_name: "Ada Ltd" }),
    method: "PATCH",
    path: "/api/v1/billing/billing-account",
    body: { legal_name: "Ada Ltd" },
  },
  {
    name: "billing.getWorkspaceBillingAccount",
    run: (c) => new BillingApi(c).getWorkspaceBillingAccount(ID),
    method: "GET",
    path: `/api/v1/billing/workspace/${ID}/billing-account`,
  },
  {
    name: "billing.updateWorkspaceBillingAccount",
    run: (c) => new BillingApi(c).updateWorkspaceBillingAccount(ID, { city: "Lagos" }),
    method: "PATCH",
    path: `/api/v1/billing/workspace/${ID}/billing-account`,
    body: { city: "Lagos" },
  },
  {
    name: "notifications.markUnread",
    run: (c) => new NotificationsApi(c).markUnread("n 1"),
    method: "PATCH",
    path: "/api/v1/notifications/n%201/unread",
  },
  {
    name: "notifications.markAllRead (scoped)",
    run: (c) => new NotificationsApi(c).markAllRead({ workspace_id: ID }),
    method: "PATCH",
    path: `/api/v1/notifications/read-all?workspace_id=${ID}`,
  },
  {
    name: "notifications.markAllRead (everything)",
    run: (c) => new NotificationsApi(c).markAllRead(),
    method: "PATCH",
    path: "/api/v1/notifications/read-all",
  },
  {
    name: "notifications.emptyTrash",
    run: (c) => new NotificationsApi(c).emptyTrash(),
    method: "DELETE",
    path: "/api/v1/notifications/trash",
  },
  {
    name: "connections.switchSslMode",
    run: (c) => new ConnectionApi(c).switchSslMode(ID, { sslmode: "verify-full" }),
    method: "POST",
    path: `/api/v1/connections/${ID}/ssl-mode`,
    body: { sslmode: "verify-full" },
  },
  {
    name: "connections.uploadCaBundle",
    run: (c) =>
      new ConnectionApi(c).uploadCaBundle(ID, {
        pem: "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----",
      }),
    method: "POST",
    path: `/api/v1/connections/${ID}/ca-bundle`,
  },
  {
    name: "connections.deleteCaBundle",
    run: (c) => new ConnectionApi(c).deleteCaBundle(ID),
    method: "DELETE",
    path: `/api/v1/connections/${ID}/ca-bundle`,
  },
  {
    name: "migrations.deleteEnvironment",
    status: 204,
    run: (c) => new MigrationsApi(c).deleteEnvironment(ID),
    method: "DELETE",
    path: `/api/v1/migrations/environments/${ID}`,
  },
  {
    name: "schema.schemas",
    run: (c) => new SchemaApi(c).schemas(ID),
    method: "GET",
    path: `/api/v1/schema/${ID}/schemas`,
  },
];

describe("route paths, verbs and bodies", () => {
  it.each(cases)("$name", async ({ run, method, path, body, status }) => {
    const { client, seen } = harness(status);

    const result = (await run(client)) as { ok: boolean };

    expect(result.ok).toBe(true);
    expect(seen).toHaveLength(1);
    expect(seen[0].method).toBe(method);
    expect(seen[0].path).toBe(path);
    if (body !== undefined) expect(JSON.parse(seen[0].body)).toEqual(body);
  });
});
