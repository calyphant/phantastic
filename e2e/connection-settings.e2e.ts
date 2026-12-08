import type { APIRequestContext, Page } from "@playwright/test";
import type { ConnectionResponse } from "#lib/api/index.ts";
import { readOnlyConnection, readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expectAxeClean, expectNoSidewaysScroll, WIDTHS } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

// Connection settings (task 37): rename with a 409, the default schema, keep-alive with and
// without the plan (and paused), each TLS switch with both policy refusals, the CA bundle, re-
// onboard, delete, and the controls an editor and a viewer do not get.

const MOCK = "http://localhost:4174";
const WS = workspaces.owner.id;
const settings = (id: string, ws = WS) => `/w/${ws}/c/${id}/settings`;
const files = "e2e/fixtures/files";

const patch = (request: APIRequestContext, id: string, data: object) =>
  request.post(`${MOCK}/__mock/connections/${id}/patch`, { data });
const policy = (request: APIRequestContext, data: object) =>
  request.post(`${MOCK}/__mock/policy`, { data: { workspaceId: WS, ...data } });

const confirmIn = (page: Page) => page.getByRole("alertdialog");

/** Answer one browser call with a fixed status, for the answers the mock never gives. */
const answer = (
  page: Page,
  path: string,
  method: string,
  status: number,
  body: object,
  headers: Record<string, string> = {}
) =>
  page.route(`**/api/v1${path}`, (route) =>
    route.request().method() === method
      ? route.fulfill({
          status,
          contentType: "application/json",
          headers,
          body: JSON.stringify(body),
        })
      : route.fallback()
  );
const codedBody = (code: string, message: string) => ({
  code,
  error: message,
  detail: { code, message },
  request_id: "e2e",
});
const BLOCKED = "This host cannot be reached from Calyphant.";

test.beforeEach(async ({ request }) => resetMock(request));

test("rename refuses a duplicate on the name field, then saves", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(settings(readWriteConnection.id));
  await page.getByTestId("settings-name").fill("Replica");
  await page.getByTestId("settings-general-save").click();
  await expect(page.getByTestId("settings-name-error")).toContainText("already exists");
  await page.getByTestId("settings-name").fill("Primary");
  await page.getByTestId("settings-general-save").click();
  // The answer reaches the sidebar and the breadcrumb at once (D17).
  await expect(page.getByRole("navigation", { name: "Main" })).toContainText("Primary");
  await expect(page.getByTestId("settings-general-save")).toBeDisabled();
});

test("a default schema the server refuses shows its reason", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(settings(readWriteConnection.id));
  await page.getByTestId("settings-schema").fill("missing");
  await page.getByTestId("settings-general-save").click();
  await expect(page.getByTestId("settings-general-error")).toContainText(
    'Reason: Schema "missing" does not exist.'
  );
});

test("keep-alive saves when the plan has it", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(settings(readWriteConnection.id));
  await page.getByTestId("settings-keep-alive").click();
  await page.getByTestId("keep-alive-save").click();
  await expect(page.getByTestId("keep-alive-status")).toHaveText("On, every 5 min");
});

test("keep-alive is locked without the plan, and paused when it was on", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  await request.post(`${MOCK}/__mock/limits`, { data: { can_keep_alive: false } });
  await page.goto(settings(readWriteConnection.id));
  await expect(page.getByTestId("settings-keep-alive")).toBeDisabled();
  await expect(page.getByTestId("keep-alive-section")).toContainText("not part of the Team plan");
  await patch(request, readWriteConnection.id, { keep_alive_enabled: true });
  await page.goto(settings(readWriteConnection.id));
  await expect(page.getByTestId("keep-alive-status")).toHaveText("Paused on this plan");
});

test("TLS switches up directly and down after a confirmation", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(settings(readWriteConnection.id));
  await expect(page.getByTestId("switch-verify-full")).toHaveCount(0);
  await page.getByTestId("switch-require").click();
  await expect(confirmIn(page)).toContainText("no longer verified");
  await confirmIn(page).getByRole("button", { name: "Switch to require" }).click();
  await expect(page.getByTestId("settings-tls-mode")).toContainText("require");
  await expect(page.getByTestId("ssl-advisory")).toHaveAttribute("data-severity", "warning");
  await page.getByTestId("switch-verify-full").click();
  await expect(page.getByTestId("settings-tls-mode")).toContainText("verify-full");
});

test("the verify-full policy refuses a weaker mode", async ({ page, request, signedIn }) => {
  void signedIn;
  await policy(request, { require_verify_full_on_connections: true });
  await page.goto(settings(readWriteConnection.id));
  await page.getByTestId("switch-verify-ca").click();
  await confirmIn(page).getByRole("button", { name: "Switch to verify-ca" }).click();
  await expect(confirmIn(page)).toContainText("requires verify-full");
  await confirmIn(page).getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByTestId("tls-problem")).toHaveAttribute("data-kind", "policy");
});

test("the pinning policy refuses verify-full without a CA, and a refused switch says why", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  await patch(request, readWriteConnection.id, { ssl_mode: "require" });
  await policy(request, { require_ca_bundle_pinned: true });
  await page.goto(settings(readWriteConnection.id));
  await page.getByTestId("switch-verify-full").click();
  await expect(page.getByTestId("tls-problem")).toHaveAttribute("data-kind", "pinning");
  await policy(request, { require_ca_bundle_pinned: false });
  await patch(request, readWriteConnection.id, { host: "db.private-ca.example.com" });
  // `goto` waits for hydration (fixtures/session.ts); a bare reload would click a dead button.
  await page.goto(settings(readWriteConnection.id));
  await page.getByTestId("switch-verify-full").click();
  await expect(page.getByTestId("tls-problem")).toHaveAttribute("data-kind", "refused");
  await expect(page.getByTestId("tls-problem")).toContainText("Reason: TLS verification failed");
});

test("the CA bundle refuses a bad file and a large one, pins a good one, and removes it", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(settings(readWriteConnection.id));
  const section = page.getByTestId("ca-bundle-section");
  await section.getByTestId("ca-file").setInputFiles(`${files}/not-a-cert.pem`);
  await page.getByTestId("ca-upload").click();
  await expect(section.getByTestId("ca-error")).toContainText("not a PEM-encoded");
  await section.getByTestId("ca-file").setInputFiles({
    name: "big.pem",
    mimeType: "application/x-pem-file",
    buffer: Buffer.alloc(33 * 1024, "a"),
  });
  await expect(section.getByTestId("ca-error")).toHaveText("The file is larger than 32 KiB.");
  await expect(page.getByTestId("ca-upload")).toBeDisabled();
  await section.getByTestId("ca-file").setInputFiles(`${files}/ca.pem`);
  await page.getByTestId("ca-upload").click();
  await expect(page.getByTestId("ca-current").getByTestId("fingerprint")).toHaveText(/^sha256:/);
  await page.getByTestId("ca-remove").click();
  await expect(confirmIn(page)).toContainText("falls back to the system and provider");
  await confirmIn(page).getByRole("button", { name: "Remove" }).click();
  await expect(page.getByTestId("ca-current")).toContainText("No CA bundle");
});

test("a host that became blocked: refresh says unreachable, TLS and CA are refused with the reason", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  // connections.md (2026-12-07): the test these routes run catches a blocked or unresolvable host.
  // Refresh stays a `200` with `status: "unreachable"`; `ssl-mode` and `ca-bundle` answer their
  // own 422 with the fixed reason, never an uncoded 500. Refresh's reason is `connectivity_error`
  // (2026-12-08), shown in its result and on the status card until a check succeeds.
  await patch(request, readWriteConnection.id, {
    host: "db.blocked.example.com",
    ssl_mode: "require",
  });
  await page.goto(`/w/${WS}/c/${readWriteConnection.id}`);
  await page.getByTestId("refresh").click();
  await expect(page.getByTestId("refresh-result")).toHaveText(
    "The database could not be reached. Reason: The host resolves to a private or internal address."
  );
  await expect(page.getByTestId("connectivity-error")).toHaveText(
    "The last check failed: The host resolves to a private or internal address."
  );

  await page.goto(settings(readWriteConnection.id));
  await page.getByTestId("switch-verify-full").click();
  const tls = page.getByTestId("tls-problem");
  await expect(tls).toHaveAttribute("data-kind", "refused");
  await expect(tls).toContainText(
    "The database refused the new TLS mode. Reason: The host resolves to a private or internal address."
  );

  const section = page.getByTestId("ca-bundle-section");
  await section.getByTestId("ca-file").setInputFiles(`${files}/ca.pem`);
  await page.getByTestId("ca-upload").click();
  await expect(section.getByTestId("ca-problem")).toContainText(
    "The database did not accept a TLS handshake with this CA bundle. Reason: The host resolves to a private or internal address."
  );
  await expect(page.getByTestId("ca-current")).toContainText("No CA bundle");
});

test("removing the CA under the pinning policy is refused with the policy", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  await patch(request, readWriteConnection.id, {
    ca_bundle_fingerprint: "sha256:" + "ab".repeat(32),
  });
  await policy(request, { require_ca_bundle_pinned: true });
  await page.goto(settings(readWriteConnection.id));
  await page.getByTestId("ca-remove").click();
  await confirmIn(page).getByRole("button", { name: "Remove" }).click();
  await expect(confirmIn(page).getByTestId("ca-remove-problem")).toContainText(
    "requires a pinned CA"
  );
});

test("re-onboard checks the reason, shows the 409 connection's error, and succeeds", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  await page.goto(settings(readWriteConnection.id));
  await page.getByTestId("reonboard-reason").fill("short");
  await page.getByTestId("reonboard-open").click();
  await expect(page.getByTestId("reonboard-error")).toContainText("8 to 2000");
  await page.getByTestId("reonboard-reason").fill("        ");
  await page.getByTestId("reonboard-open").click();
  await expect(page.getByTestId("reonboard-error")).toBeVisible();

  await patch(request, readWriteConnection.id, { host: "db.broken.example.com" });
  await page.getByTestId("reonboard-reason").fill("The DBA team migrated it by hand.");
  await page.getByTestId("reonboard-open").click();
  await confirmIn(page).getByRole("textbox").fill("Production");
  await confirmIn(page).getByRole("button", { name: "Re-onboard" }).click();
  await expect(page.getByTestId("reonboard-failure")).toContainText(
    "the schema changed during the read"
  );

  await patch(request, readWriteConnection.id, { host: "db.example.com" });
  await page.getByTestId("reonboard-open").click();
  await confirmIn(page).getByRole("textbox").fill("Production");
  await confirmIn(page).getByRole("button", { name: "Re-onboard" }).click();
  await expect(page.locator("[data-sonner-toast]").first()).toContainText("fresh baseline");
});

test("delete needs the exact name, then the connection leaves the list", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(settings(readOnlyConnection.id));
  await page.getByTestId("delete-open").click();
  const dialog = confirmIn(page);
  const action = dialog.getByRole("button", { name: "Delete connection" });
  await dialog.getByRole("textbox").fill("replica");
  await expect(action).toBeDisabled();
  await dialog.getByRole("textbox").fill("Replica");
  await action.click();
  await page.waitForURL(`**/w/${WS}/connections`);
  await expect(page.getByTestId("connection-card")).toHaveCount(2);
  await expect(page.getByText("Replica")).toHaveCount(0);
});

test("a rename saved elsewhere replaces the draft and is never sent back", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  const id = readWriteConnection.id;
  await page.goto(settings(id));
  await expect(page.getByTestId("settings-name")).toHaveValue(readWriteConnection.name);
  // Member B renames it; A's keep-alive save reads the record back into the shared query.
  await patch(request, id, { name: "Renamed by B" });
  await page.getByTestId("settings-keep-alive").click();
  await page.getByTestId("keep-alive-save").click();
  await expect(page.getByTestId("keep-alive-status")).toHaveText("On, every 5 min");
  await expect(page.getByTestId("settings-name")).toHaveValue("Renamed by B");
  await expect(page.getByTestId("settings-general-save")).toBeDisabled();
  await expect(page.getByTestId("settings-general-overwritten")).toHaveCount(0);
  // A changes only the schema: B's name stays.
  await page.getByTestId("settings-schema").fill("analytics");
  await page.getByTestId("settings-general-save").click();
  await expect(page.getByText("Saved.").first()).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("settings-name")).toHaveValue("Renamed by B");
  await expect(page.getByTestId("settings-schema")).toHaveValue("analytics");
});

test("an edit replaced by a save elsewhere says so", async ({ page, request, signedIn }) => {
  void signedIn;
  const id = readWriteConnection.id;
  await page.goto(settings(id));
  await page.getByTestId("settings-name").fill("Mine");
  await patch(request, id, { name: "Theirs" });
  await page.getByTestId("settings-keep-alive").click();
  await page.getByTestId("keep-alive-save").click();
  await expect(page.getByTestId("settings-name")).toHaveValue("Theirs");
  await expect(page.getByTestId("settings-general-overwritten")).toContainText(
    "Someone else saved a change"
  );
});

test("a server failure on delete is not blamed on the host", async ({ page, signedIn }) => {
  void signedIn;
  const id = readWriteConnection.id;
  await answer(page, `/connections/${id}`, "DELETE", 500, { detail: "Internal Server Error" });
  await page.goto(settings(id));
  await page.getByTestId("delete-open").click();
  const dialog = confirmIn(page);
  await dialog.getByRole("textbox").fill(readWriteConnection.name);
  await dialog.getByRole("button", { name: "Delete connection" }).click();
  const alert = dialog.getByRole("alert");
  await expect(alert).toHaveText("Something went wrong.");
  await expect(alert).not.toContainText(BLOCKED);
});

test("the TLS switch's coded 500 is noted for support, and a new attempt starts clean", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  const id = readWriteConnection.id;
  await answer(
    page,
    `/connections/${id}/ssl-mode`,
    "POST",
    500,
    codedBody("CONNECTION_URL_IDENTITY_MISMATCH", "rewrite changed more than sslmode")
  );
  await page.goto(settings(id));
  await page.getByTestId("switch-require").click();
  await confirmIn(page).getByRole("button", { name: "Switch to require" }).click();
  await expect(confirmIn(page).getByRole("alert")).toBeVisible();
  await page.keyboard.press("Escape");
  const problem = page.getByTestId("tls-problem");
  await expect(problem).toHaveAttribute("data-kind", "reported");
  await expect(problem).toContainText("noted for support");
  await expect(problem).not.toContainText(BLOCKED);
  await page.getByTestId("switch-require").click();
  await expect(confirmIn(page).getByRole("alert")).toHaveCount(0);
});

test("a 429 on the TLS switch holds the confirmation for Retry-After", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  const id = readWriteConnection.id;
  await answer(
    page,
    `/connections/${id}/ssl-mode`,
    "POST",
    429,
    { detail: "Too many requests" },
    { "retry-after": "30" }
  );
  await page.goto(settings(id));
  await page.getByTestId("switch-require").click();
  const action = confirmIn(page).getByRole("button", { name: "Switch to require" });
  await action.click();
  await expect(confirmIn(page).getByRole("alert")).toContainText(/Try again in \d+ s\./);
  await expect(action).toBeDisabled();
});

test("a 429 on CA removal waits out Retry-After", async ({ page, request, signedIn }) => {
  void signedIn;
  const id = readWriteConnection.id;
  await patch(request, id, { ca_bundle_fingerprint: "sha256:" + "ab".repeat(32) });
  await answer(
    page,
    `/connections/${id}/ca-bundle`,
    "DELETE",
    429,
    { detail: "Too many requests" },
    { "retry-after": "30" }
  );
  await page.goto(settings(id));
  await page.getByTestId("ca-remove").click();
  const action = confirmIn(page).getByRole("button", { name: "Remove" });
  await action.click();
  await expect(confirmIn(page).getByTestId("ca-remove-problem")).toContainText(
    /Try again in \d+ s\./
  );
  await expect(action).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("ca-remove")).toBeDisabled();
});

test("an oversized CA bundle the server refuses (413) lands on the file field", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  const id = readWriteConnection.id;
  await answer(
    page,
    `/connections/${id}/ca-bundle`,
    "POST",
    413,
    codedBody("CA_BUNDLE_TOO_LARGE", "CA bundle exceeds 32768 bytes.")
  );
  await page.goto(settings(id));
  const section = page.getByTestId("ca-bundle-section");
  await section.getByTestId("ca-file").setInputFiles(`${files}/ca.pem`);
  await page.getByTestId("ca-upload").click();
  await expect(section.getByTestId("ca-error")).toBeVisible();
  await expect(page.getByTestId("ca-problem")).toHaveCount(0);
});

test("the plan's keep-alive refusal (403) offers the plans", async ({ page, signedIn }) => {
  void signedIn;
  const id = readWriteConnection.id;
  await answer(page, `/connections/${id}`, "PATCH", 403, {
    code: "ENTITLEMENT_EXCEEDED",
    error: "Keep-alive is not available on this plan.",
  });
  await page.goto(settings(id));
  await page.getByTestId("settings-keep-alive").click();
  await page.getByTestId("keep-alive-save").click();
  await expect(page.getByTestId("keep-alive-refused")).toContainText(
    "Keep-alive is not part of this workspace's plan."
  );
});

test("a role refusal (403) and a 429 on rename are worded, and the 429 holds Save", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  const id = readWriteConnection.id;
  await answer(page, `/connections/${id}`, "PATCH", 403, {
    code: "INSUFFICIENT_ROLE",
    error: "Requires editor role.",
    detail: { code: "INSUFFICIENT_ROLE", message: "Requires editor role." },
  });
  await page.goto(settings(id));
  await page.getByTestId("settings-name").fill("Renamed");
  await page.getByTestId("settings-general-save").click();
  await expect(page.getByTestId("settings-general-error")).toContainText(/role/);
  await page.unroute(`**/api/v1/connections/${id}`);
  await answer(
    page,
    `/connections/${id}`,
    "PATCH",
    429,
    { detail: "Too many requests" },
    { "retry-after": "30" }
  );
  await page.getByTestId("settings-general-save").click();
  await expect(page.getByTestId("settings-general-error")).toContainText(/Try again in \d+ s\./);
  await expect(page.getByTestId("settings-general-save")).toBeDisabled();
});

test("an editor gets no CA, re-onboard or delete; a viewer changes nothing", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  const make = (ws: string, id: string): Partial<ConnectionResponse> => ({ id, workspace_id: ws });
  const editor = make(workspaces.editor.id, "77777777-0000-4000-8000-0000000000e2");
  const viewer = make(workspaces.viewer.id, "77777777-0000-4000-8000-0000000000d2");
  await request.post(`${MOCK}/__mock/connections/add`, { data: editor });
  await request.post(`${MOCK}/__mock/connections/add`, { data: viewer });

  await page.goto(settings(editor.id!, workspaces.editor.id));
  await expect(page.getByTestId("settings-general-save")).toBeVisible();
  await expect(page.getByTestId("ca-bundle-section")).toHaveCount(0);
  await expect(page.getByTestId("reonboard-section")).toHaveCount(0);
  await expect(page.getByTestId("delete-open")).toHaveCount(0);
  await expect(page.getByTestId("trust-owner-note")).toBeVisible();

  await page.goto(settings(viewer.id!, workspaces.viewer.id));
  await expect(page.getByTestId("settings-general-save")).toHaveCount(0);
  await expect(page.getByTestId("keep-alive-save")).toHaveCount(0);
  await expect(page.getByTestId("switch-require")).toHaveCount(0);
  await expect(page.getByTestId("delete-open")).toHaveCount(0);
});

for (const width of WIDTHS) {
  test(`settings are axe clean with no sideways scroll at ${width} px`, async ({
    page,
    signedIn,
  }) => {
    void signedIn;
    await page.setViewportSize({ width, height: 900 });
    await page.goto(settings(readWriteConnection.id));
    await expect(page.getByTestId("tls-section")).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectAxeClean(page);
  });
}
