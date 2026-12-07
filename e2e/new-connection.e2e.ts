import type { Page } from "@playwright/test";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { signedInUser } from "#lib/testing/api/fixtures/users.ts";
import { expectAxeClean, expectNoSidewaysScroll, WIDTHS } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

// The new-connection form (task 24): one case per test and create answer of D2, each choice of
// D4, the scheme fix, one request per double press, and the URL kept out of the address, the
// page and the query cache. Then the /welcome connection step (task 23).

const MOCK = "http://localhost:4174";
const WS = workspaces.owner.id;
const NEW = `/w/${WS}/connections/new`;
const PASSWORD = "s3cret-Pa55";
const url = (host: string, query = "?sslmode=verify-full") =>
  `postgresql://app:${PASSWORD}@${host}:5432/app${query}`;
const files = "e2e/fixtures/files";

test.beforeEach(async ({ request }) => resetMock(request));

async function fill(page: Page, value: string, name = "Billing") {
  await page.getByTestId("url").fill(value);
  await page.getByTestId("name").fill(name);
}

/** Nothing the browser keeps or shows may hold the password (D16). */
async function expectNoSecret(page: Page) {
  expect(page.url()).not.toContain(PASSWORD);
  expect(await page.title()).not.toContain(PASSWORD);
  const meta = await page.locator("head").innerHTML();
  expect(meta).not.toContain(PASSWORD);
  const storage = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(storage).not.toContain(PASSWORD);
}

test("a test passes, Save creates the connection and lands on its overview", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(NEW);
  await fill(page, url("db.neon.tech"));
  await page.getByTestId("test").click();
  const result = page.getByTestId("test-result");
  await expect(result).toHaveAttribute("data-success", "true");
  await expect(result.getByTestId("effective-sslmode")).toContainText("verify-full");
  await page.getByTestId("save").click();
  await page.waitForURL(new RegExp(`/w/${WS}/c/[0-9a-f-]{36}$`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Billing");
  await expect(page.getByTestId("baseline-panel")).toHaveAttribute("data-state", "in-flight");
  await expectNoSecret(page);
  // The query cache never held the URL either.
  const cached = await page.evaluate(() => document.documentElement.outerHTML);
  expect(cached).not.toContain(PASSWORD);
});

test("a failed test turns Save off until the URL changes", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(NEW);
  await fill(page, url("db.down.example.com"));
  await page.getByTestId("test").click();
  await expect(page.getByTestId("test-error")).toContainText("Connection refused");
  await expect(page.getByTestId("save")).toBeDisabled();
  await page.getByTestId("url").fill(url("db.neon.tech"));
  await expect(page.getByTestId("test-result")).toHaveCount(0);
  await expect(page.getByTestId("save")).toBeEnabled();
});

test("a postgres:// URL gets a fix button that rewrites only the scheme", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(NEW);
  await fill(page, `postgres://app:${PASSWORD}@db.neon.tech:5432/app?sslmode=require`);
  await page.getByTestId("test").click();
  await expect(page.getByTestId("url-error")).toContainText("postgresql://");
  await page.getByTestId("fix-scheme").click();
  await expect(page.getByTestId("url")).toHaveValue(
    `postgresql://app:${PASSWORD}@db.neon.tech:5432/app?sslmode=require`
  );
});

test("verify-full fails: a fallback retests with the mode written into the URL", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(NEW);
  await fill(page, url("db.private-ca.example.com", ""));
  await page.getByTestId("test").click();
  await expect(page.getByTestId("tls-fallback")).toBeVisible();
  // `require` comes last, after the server's other fallback.
  const buttons = page.getByTestId("tls-fallback").getByRole("button", { name: /^Test with/ });
  await expect(buttons.last()).toHaveAttribute("data-testid", "fallback-require");
  await page.getByTestId("fallback-verify-ca").click();
  await expect(page.getByTestId("url")).toHaveValue(
    url("db.private-ca.example.com", "?sslmode=verify-ca")
  );
  await expect(page.getByTestId("test-result")).toHaveAttribute("data-success", "true");
  await expect(page.getByTestId("ssl-advisory")).toHaveAttribute("data-severity", "info");
});

test("an owner adds a private CA in one step and its fingerprint shows on the overview", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(NEW);
  await fill(page, url("db.private-ca.example.com"));
  await page.getByTestId("test").click();
  await page.getByTestId("add-ca").click();
  await page
    .getByTestId("tls-fallback")
    .getByTestId("ca-file")
    .setInputFiles(`${files}/not-a-cert.pem`);
  await page.getByTestId("test-with-ca").click();
  await expect(page.getByTestId("tls-fallback").getByTestId("ca-error")).toContainText(
    "not a PEM-encoded CA certificate"
  );
  await page.getByTestId("tls-fallback").getByTestId("ca-file").setInputFiles(`${files}/ca.pem`);
  await page.getByTestId("test-with-ca").click();
  await expect(page.getByTestId("test-result")).toHaveAttribute("data-success", "true");
  await page.getByTestId("save").click();
  await page.waitForURL(new RegExp(`/w/${WS}/c/[0-9a-f-]{36}$`));
  await expect(page.getByTestId("tls-card").getByTestId("fingerprint")).toHaveText(/^sha256:/);
  await expectNoSecret(page);
});

test("a CA kept from a test is not sent once the URL stops verifying", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  const creates: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && new URL(r.url()).pathname.endsWith("/api/v1/connections"))
      creates.push(r.url());
  });
  await page.goto(NEW);
  await fill(page, url("db.private-ca.example.com"));
  await page.getByTestId("test").click();
  await page.getByTestId("add-ca").click();
  await page.getByTestId("tls-fallback").getByTestId("ca-file").setInputFiles(`${files}/ca.pem`);
  await page.getByTestId("test-with-ca").click();
  await expect(page.getByTestId("test-result")).toHaveAttribute("data-success", "true");
  await page.getByTestId("url").fill(url("db.private-ca.example.com", "?sslmode=require"));
  await page.getByTestId("save").click();
  await expect(page.getByText("A CA bundle is used only with sslmode=verify-ca")).toBeVisible();
  await expect(page.getByTestId("form-error")).toHaveCount(0);
  expect(creates).toHaveLength(0);
});

test("a fallback mode this build does not know gets no button", async ({ page, signedIn }) => {
  void signedIn;
  await page.route("**/api/v1/connections/test", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { available_fallbacks?: string[] };
    body.available_fallbacks = [...(body.available_fallbacks ?? []), "verify-quantum"];
    await route.fulfill({ response, json: body });
  });
  await page.goto(NEW);
  await fill(page, url("db.private-ca.example.com", ""));
  await page.getByTestId("test").click();
  await expect(page.getByTestId("fallback-verify-ca")).toBeVisible();
  await expect(page.getByTestId("fallback-verify-quantum")).toHaveCount(0);
});

test("a 429 on Test holds the buttons for Retry-After", async ({ page, signedIn }) => {
  void signedIn;
  await page.route("**/api/v1/connections/test", (route) =>
    route.fulfill({
      status: 429,
      contentType: "application/json",
      headers: { "retry-after": "30" },
      body: JSON.stringify({ detail: "Too many requests" }),
    })
  );
  await page.goto(NEW);
  await fill(page, url("db.example.com"));
  await page.getByTestId("test").click();
  await expect(page.getByTestId("form-error")).toContainText(/Try again in \d+ s/);
  await expect(page.getByTestId("test")).toBeDisabled();
});

test("a non-owner is told to ask the owner instead of adding a CA", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`/w/${workspaces.admin.id}/connections/new`);
  await fill(page, url("db.private-ca.example.com"));
  await page.getByTestId("test").click();
  await expect(page.getByTestId("ask-owner")).toBeVisible();
  await expect(page.getByTestId("add-ca")).toHaveCount(0);
});

test("no sslmode: the server's recommendation is offered, and the choice is saved", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  let posts = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/api/v1/connections")) posts += 1;
  });
  await page.goto(NEW);
  await fill(page, url("db.neon.tech", ""));
  await page.getByTestId("save").click();
  const choice = page.getByTestId("ssl-mode-choice");
  await expect(choice.getByTestId("recommended")).toBeVisible();
  await expect(choice.getByRole("radio", { name: /verify-full/ })).toBeChecked();
  await choice.getByRole("radio", { name: /verify-ca/ }).click();
  await choice.getByTestId("choose-mode").click();
  // The URL and `acknowledged_sslmode` carry the same choice; the mock refuses a mismatch.
  await page.waitForURL(new RegExp(`/w/${WS}/c/[0-9a-f-]{36}$`));
  await expect(page.getByTestId("tls-card").getByTestId("tls-mode")).toContainText("verify-ca");
  expect(posts).toBe(2);
});

test("the verify-full policy blocks, and Use verify-full rewrites the URL", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  await request.post(`${MOCK}/__mock/policy`, {
    data: { workspaceId: WS, require_verify_full_on_connections: true },
  });
  await page.goto(NEW);
  await fill(page, url("db.neon.tech", "?sslmode=require"));
  await page.getByTestId("save").click();
  const banner = page.getByTestId("policy-verify-full");
  await expect(banner).toContainText("requires verify-full");
  await expect(banner.getByRole("link", { name: "Security settings" })).toBeVisible();
  await banner.getByTestId("use-verify-full").click();
  await expect(page.getByTestId("url")).toHaveValue(url("db.neon.tech"));
  await page.getByTestId("save").click();
  await page.waitForURL(new RegExp(`/w/${WS}/c/[0-9a-f-]{36}$`));
});

test("the pinning policy opens the CA field for the owner", async ({ page, request, signedIn }) => {
  void signedIn;
  await request.post(`${MOCK}/__mock/policy`, {
    data: { workspaceId: WS, require_ca_bundle_pinned: true },
  });
  await page.goto(NEW);
  await fill(page, url("db.neon.tech"));
  await page.getByTestId("save").click();
  await expect(page.getByTestId("policy-pinning")).toBeVisible();
  await page.getByTestId("ca-section").getByTestId("ca-file").setInputFiles(`${files}/ca.pem`);
  await page.getByTestId("save").click();
  await page.waitForURL(new RegExp(`/w/${WS}/c/[0-9a-f-]{36}$`));
});

test("a CA the handshake refuses lands on the file field", async ({ page, request, signedIn }) => {
  void signedIn;
  await request.post(`${MOCK}/__mock/policy`, {
    data: { workspaceId: WS, require_ca_bundle_pinned: true },
  });
  await page.goto(NEW);
  await fill(page, url("db.neon.tech"));
  await page.getByTestId("save").click();
  await page
    .getByTestId("ca-section")
    .getByTestId("ca-file")
    .setInputFiles(`${files}/ca-rejected.pem`);
  await page.getByTestId("save").click();
  await expect(page.getByTestId("ca-section").getByTestId("ca-error")).toContainText("handshake");
});

test("a duplicate name lands on the name field; the test failure shows its reason", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(NEW);
  await fill(page, url("db2.neon.tech"), "Production");
  await page.getByTestId("save").click();
  await expect(page.getByTestId("name-error")).toContainText("already exists");
  await fill(page, url("db.down.example.com"), "Other");
  await page.getByTestId("save").click();
  await expect(page.getByTestId("form-error")).toContainText("Reason: Connection test failed");
});

test("a blocked or unresolvable host is said on the URL field", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(NEW);
  await fill(page, url("db.blocked.example.com"));
  await page.getByTestId("test").click();
  await expect(page.getByTestId("url-error")).toContainText("private or local address");
  await expect(page.getByTestId("test-result")).toHaveAttribute("data-success", "false");
  await expect(page.getByTestId("save")).toBeDisabled();
  await fill(page, url("db.nowhere.example.com"));
  await page.getByTestId("test").click();
  await expect(page.getByTestId("url-error")).toHaveText(
    "This host name did not resolve. Check it for typos."
  );
});

test("a double press on Save sends one request", async ({ page, signedIn }) => {
  void signedIn;
  let posts = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/api/v1/connections")) posts += 1;
  });
  await page.goto(NEW);
  await fill(page, url("db.neon.tech"));
  await page.getByTestId("save").dblclick();
  await page.waitForURL(new RegExp(`/w/${WS}/c/[0-9a-f-]{36}$`));
  expect(posts).toBe(1);
});

test("keep-alive is off the table when the plan has none", async ({ page, request, signedIn }) => {
  void signedIn;
  await request.post(`${MOCK}/__mock/limits`, { data: { can_keep_alive: false } });
  await page.goto(NEW);
  await expect(page.getByTestId("keep-alive")).toBeDisabled();
  await expect(page.getByText("Keep-alive is not part of the Team plan.")).toBeVisible();
});

for (const width of WIDTHS) {
  test(`the form is axe clean with no sideways scroll at ${width} px`, async ({
    page,
    signedIn,
  }) => {
    void signedIn;
    await page.setViewportSize({ width, height: 900 });
    await page.goto(NEW);
    await fill(page, url("db.private-ca.example.com"));
    await page.getByTestId("test").click();
    await expect(page.getByTestId("tls-fallback")).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectAxeClean(page);
  });
}

test("the /welcome connection step opens the form and shows done after a save", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  await request.post(`${MOCK}/__mock/onboarding`, {
    data: { userId: signedInUser.id, name: true, connection: false },
  });
  await page.goto("/welcome");
  await expect(page.locator('[data-step="connection"]')).toHaveAttribute("data-done", "false");
  await page
    .getByRole("link", { name: /connection/i })
    .first()
    .click();
  await page.waitForURL(`**${NEW}`);
  await fill(page, url("db.neon.tech"));
  await page.getByTestId("save").click();
  await page.waitForURL(new RegExp(`/w/${WS}/c/[0-9a-f-]{36}$`));
  await page.goto("/welcome");
  await expect(page.locator('[data-step="connection"]')).toHaveAttribute("data-done", "true");
});
