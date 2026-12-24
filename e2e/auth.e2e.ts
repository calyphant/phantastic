import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures/session.ts";
import { INACTIVE_EMAIL, PASSWORD, PENDING_EMAIL } from "./mock-api/handlers.ts";

// The public auth pages in a real browser, against the mocked API (F15).

const GOOD = "good" + "x".repeat(30);
const SPENT = "spent" + "x".repeat(30);

// The mock keeps what earlier specs wrote; every test here starts from the fixtures.
test.beforeEach(async ({ request }) => {
  expect((await request.post("http://localhost:4174/__mock/reset")).status()).toBe(204);
});

async function noAxeViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
}

test.describe("sign in", () => {
  test("a wrong password and an unknown address read the same (C11)", async ({ page }) => {
    await page.goto("/login");
    await page.fill("#f-email", "ada@example.com");
    await page.fill("#pw-password", "wrong-password-1");
    await page.click("button[type=submit]");
    const alert = page.getByRole("alert");
    await expect(alert).toHaveText("Invalid email or password.");

    await page.fill("#f-email", "nobody@example.com");
    await page.fill("#pw-password", "another-wrong-1");
    await page.click("button[type=submit]");
    await expect(alert).toHaveText("Invalid email or password.");
    // Nothing is kept on screen, and no session was set.
    await expect(page.locator("#pw-password")).toHaveValue("");
    expect((await page.context().cookies()).some((c) => c.name.startsWith("caly_"))).toBe(false);
  });

  test("checks the fields before it sends anything", async ({ page }) => {
    let sent = 0;
    page.on("request", (r) => r.url().includes("/api/session/login") && sent++);
    await page.goto("/login");
    await page.fill("#f-email", "ada@@example");
    await page.fill("#pw-password", "short");
    await page.click("button[type=submit]");
    await expect(page.getByTestId("email-error")).toHaveText(/valid email address/);
    await expect(page.getByTestId("password-error")).toHaveText("Use at least 8 characters.");
    expect(sent).toBe(0);
  });

  test("an unverified account gets the same generic error as a wrong password", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.fill("#f-email", PENDING_EMAIL);
    await page.fill("#pw-password", PASSWORD);
    await page.click("button[type=submit]");
    await expect(page.getByText("Invalid email or password.")).toBeVisible();
    await expect(page.getByText("Verify your email first")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Resend verification email" })).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe("/login");
  });

  test("a disabled account is told so, with the right password", async ({ page }) => {
    await page.goto("/login");
    await page.fill("#f-email", INACTIVE_EMAIL);
    await page.fill("#pw-password", PASSWORD);
    await page.click("button[type=submit]");
    await expect(page.getByText("This account is disabled. Contact support.")).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/login");
  });

  test("signs in and goes to the workspaces", async ({ page }) => {
    await page.goto("/login?next=" + encodeURIComponent("/workspaces"));
    await page.fill("#f-email", "ada@example.com");
    await page.fill("#pw-password", PASSWORD);
    await page.click("button[type=submit]");
    await page.waitForURL("**/workspaces");
    expect((await page.context().cookies()).some((c) => c.name === "caly_account_access")).toBe(
      true
    );
  });

  test("signs in without the page's script, keeping next", async ({ browser, baseURL }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
    const page = await context.newPage();
    await page.goto("/login?next=%2Faccount%2Fprofile");
    await page.fill("#f-email", "ada@example.com");
    await page.fill("#pw-password", "wrong-password-1");
    await page.click("button[type=submit]");
    await expect(page.getByRole("alert")).toHaveText("Invalid email or password.");
    await expect(page.locator("#f-email")).toHaveValue("ada@example.com");
    await page.fill("#pw-password", PASSWORD);
    await page.click("button[type=submit]");
    await page.waitForURL("**/account/profile");
    await context.close();
  });

  test("a next that points off the site is ignored", async ({ page }) => {
    await page.goto("/login?next=" + encodeURIComponent("//evil.test/x"));
    await page.fill("#f-email", "ada@example.com");
    await page.fill("#pw-password", PASSWORD);
    await page.click("button[type=submit]");
    await page.waitForURL("**/workspaces");
    expect(new URL(page.url()).hostname).toBe("localhost");
  });

  test("passes axe", async ({ page }) => {
    await page.goto("/login");
    await noAxeViolations(page);
  });
});

test.describe("create an account", () => {
  test("the password field shows requirements and a strength bar, and blocks a weak one", async ({
    page,
  }) => {
    // The check runs in the browser: nothing is posted while a field fails it.
    let posted = 0;
    page.on("request", (r) => r.method() === "POST" && r.url().includes("/register") && posted++);
    await page.goto("/register");
    await page.fill("#f-full_name", "Ada Lovelace");
    await page.fill("#f-email", "ada@example.com");
    await page.fill("#pw-password", "abcdefgh");
    await expect(page.getByTestId("strength").getByRole("meter")).toHaveAttribute(
      "aria-valuenow",
      "1"
    );
    await expect(page.locator('[data-rule="upper"]')).toHaveAttribute("data-met", "false");
    await page.click("button[type=submit]");
    await expect(page.getByTestId("password-error")).toHaveText(/does not meet every requirement/);
    await expect(page.getByText("Check your email")).toHaveCount(0);
    await expect(page.locator("#pw-password")).toBeFocused();
    expect(posted).toBe(0);
  });

  test("the generator makes a 12 character Aa1# password and uses it", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("/register");
    await page.fill("#f-email", "ada@example.com");
    await page.getByRole("button", { name: "Generate a strong password" }).click();
    const generated = (await page.getByTestId("generated").textContent())!;
    expect(generated).toHaveLength(12);
    expect(generated).toMatch(/[a-z]/);
    expect(generated).toMatch(/[A-Z]/);
    expect(generated).toMatch(/[0-9]/);
    expect(generated).toMatch(/[^A-Za-z0-9]/);
    await page.getByRole("button", { name: "Use this password" }).click();
    // Applying also copies it, as the old generator did.
    await expect(page.getByRole("button", { name: "Applied and copied" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(generated);
    await expect(page.locator("#pw-password")).toHaveValue(generated);
    await expect(page.locator("#pw-password")).toHaveAttribute("type", "text");
    await expect(page.getByTestId("strength").getByRole("meter")).toHaveAttribute(
      "aria-valuenow",
      "4"
    );
  });

  test("shows one check-your-email screen, and Resend waits", async ({ page }) => {
    await page.goto("/register");
    await page.fill("#f-full_name", "Ada Lovelace");
    await page.fill("#f-email", "ada@example.com");
    await page.fill("#pw-password", "Tr1cky#Horse9");
    await page.click("button[type=submit]");
    await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
    await expect(page.getByText(/ada@example\.com/)).toBeVisible();
    await page.getByRole("button", { name: "Resend email" }).click();
    await expect(page.getByText("Sent again.")).toBeVisible();
    await expect(page.getByRole("button", { name: /Resend in \d+ s/ })).toBeDisabled();
  });

  test("a rate limit is worded with its wait", async ({ page }) => {
    await page.goto("/register");
    await page.fill("#f-full_name", "Ada Lovelace");
    await page.fill("#f-email", "ratelimited@example.com");
    await page.fill("#pw-password", "Tr1cky#Horse9");
    await page.click("button[type=submit]");
    await expect(page.getByRole("alert")).toHaveText(/Try again in 30 s/);
  });

  test("passes axe with the requirements and the generator open", async ({ page }) => {
    await page.goto("/register");
    await page.fill("#pw-password", "abc");
    await page.getByRole("button", { name: "Generate a strong password" }).click();
    await noAxeViolations(page);
  });
});

test.describe("password reset", () => {
  test("a malformed address is caught before anything is sent", async ({ page }) => {
    let posted = 0;
    page.on("request", (r) => r.method() === "POST" && posted++);
    await page.goto("/forgot-password");
    await page.fill("#f-email", "ada@@example");
    await page.click("button[type=submit]");
    await expect(page.getByText(/valid email address/)).toBeVisible();
    expect(posted).toBe(0);
  });

  test("any address gets the same answer", async ({ page }) => {
    await page.goto("/forgot-password");
    await page.fill("#f-email", "nobody@example.com");
    await page.click("button[type=submit]");
    await expect(page.getByText(/If an account exists/)).toBeVisible();
  });

  test("a link without a token, or with a bad one, asks for a new link", async ({ page }) => {
    await page.goto("/reset-password");
    await expect(page.getByRole("heading", { name: "This link no longer works" })).toBeVisible();
    await page.goto("/reset-password?token=bad.token");
    await expect(page.getByRole("heading", { name: "This link no longer works" })).toBeVisible();
  });

  test("takes the token out of the address bar and checks the two passwords match", async ({
    page,
  }) => {
    await page.goto(`/reset-password?token=${GOOD}`);
    await expect.poll(() => new URL(page.url()).search).toBe("");
    let posted = 0;
    page.on("request", (r) => r.method() === "POST" && posted++);
    await page.fill("#pw-new_password", "Tr1cky#Horse9");
    await page.fill("#pw-confirm", "Tr1cky#Horse8");
    await page.click("button[type=submit]");
    await expect(page.getByTestId("confirm-error")).toHaveText("The passwords do not match.");
    expect(posted).toBe(0);
    await page.fill("#pw-confirm", "Tr1cky#Horse9");
    await page.click("button[type=submit]");
    await expect(page.getByRole("heading", { name: "Password updated" })).toBeVisible();
  });

  test("a spent token shows the link-expired state", async ({ page }) => {
    await page.goto(`/reset-password?token=${SPENT}`);
    await page.fill("#pw-new_password", "Tr1cky#Horse9");
    await page.fill("#pw-confirm", "Tr1cky#Horse9");
    await page.click("button[type=submit]");
    await expect(page.getByRole("heading", { name: "This link no longer works" })).toBeVisible();
  });
});

test.describe("verify email", () => {
  test("opening the link calls nothing; the button signs in as an account", async ({ page }) => {
    let calls = 0;
    page.on("request", (r) => r.method() === "POST" && r.url().includes("verify") && calls++);
    await page.goto(`/verify-email?token=${GOOD}`);
    await expect(page.getByRole("heading", { name: "Verify your email" })).toBeVisible();
    expect(calls).toBe(0);
    await page.getByRole("button", { name: "Verify my email" }).click();
    // A new account has not finished its first run, so the account guard sends it to /welcome.
    await page.waitForURL("**/welcome");
    // The verify answer is scoped to a workspace; the session must hold an account token.
    const response = await page.request.get("/api/v1/users/me");
    expect(response.status()).toBe(200);
    expect((await response.json()).email).toBe("new@example.com");
  });

  test("a spent link offers a new one, and a busy one can be retried", async ({ page }) => {
    await page.goto(`/verify-email?token=${SPENT}`);
    await page.getByRole("button", { name: "Verify my email" }).click();
    await expect(page.getByRole("heading", { name: "This link no longer works" })).toBeVisible();
    await page.goto(`/verify-email?token=busy${"x".repeat(30)}`);
    await page.getByRole("button", { name: "Verify my email" }).click();
    await expect(page.getByRole("alert")).toHaveText(/already in progress/);
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  });

  test("without a link it asks for the address", async ({ page }) => {
    await page.goto("/verify-email");
    await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
    await page.fill("#f-email", "ada@example.com");
    await expect(page.getByRole("button", { name: "Send the link again" })).toBeVisible();
  });
});

test.describe("confirm a new email", () => {
  test("confirms on a click and then asks to sign in again", async ({ page }) => {
    await page.goto(`/change-email/confirm?token=${GOOD}`);
    await page.getByRole("button", { name: "Confirm email change" }).click();
    await expect(page.getByRole("heading", { name: "Email address changed" })).toBeVisible();
  });

  test("a spent link says to start again", async ({ page }) => {
    await page.goto(`/change-email/confirm?token=${SPENT}`);
    await page.getByRole("button", { name: "Confirm email change" }).click();
    await expect(page.getByRole("heading", { name: "This link no longer works" })).toBeVisible();
  });
});

test.describe("one-time links (task 17, D3)", () => {
  test("the three token pages send no referrer, and other pages keep the default", async ({
    request,
  }) => {
    for (const path of ["/verify-email", "/reset-password", "/change-email/confirm"]) {
      const response = await request.get(`${path}?token=${GOOD}`);
      expect(response.headers()["referrer-policy"], path).toBe("no-referrer");
    }
    for (const path of ["/login", "/register", "/forgot-password"]) {
      const response = await request.get(path);
      expect(response.headers()["referrer-policy"], path).not.toBe("no-referrer");
    }
  });
});
