import { request as httpRequest } from "node:http";
import { readOnlyConnection } from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { onboardingIncomplete, superadmin } from "#lib/testing/api/fixtures/users.ts";
import { expect, signIn, test } from "./fixtures/session.ts";

// Every layout guard (F13) against the production build and the mocked API (task 93). Each runs
// in a server `load`, so the browser lands where the guard sends it before any page code runs.

const OWNER = workspaces.owner.id;
/** A well-formed workspace id the signed-in user does not belong to. */
const STRANGER = "99999999-9999-4999-8999-999999999999";
const MISSING_CONNECTION = "77777777-7777-4777-8777-777777777777";

const pathOf = (url: string) => {
  const parsed = new URL(url);
  return `${parsed.pathname}${parsed.search}`;
};

test("a signed-out visitor goes to sign in, carrying the path only", async ({ page }) => {
  await page.goto("/workspaces");
  expect(pathOf(page.url())).toBe(`/login?next=${encodeURIComponent("/workspaces")}`);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("no path shape redirects off the site", async ({ baseURL }) => {
  // Sent raw: a browser or request client would read `//evil.example` as another host. The router
  // answers these 404 today; the guard also collapses the slashes in `next` (guards.spec.ts), so a
  // router change could not turn one into an off-site redirect either.
  const origin = new URL(baseURL!);
  const fetchRaw = (path: string) =>
    new Promise<{ status: number; location: string | undefined }>((resolve, reject) => {
      const request = httpRequest(
        { host: origin.hostname, port: origin.port, path },
        (response) => {
          response.resume();
          resolve({ status: response.statusCode!, location: response.headers.location });
        }
      );
      request.on("error", reject);
      request.end();
    });
  for (const path of [
    "//evil.example/workspaces",
    "///evil.example/workspaces",
    "/\\evil.example/workspaces",
  ]) {
    const { status, location } = await fetchRaw(path);
    const target = location === undefined ? null : new URL(location, baseURL);
    expect({ path, status, offSite: target !== null && target.origin !== origin.origin }).toEqual({
      path,
      status: 404,
      offSite: false,
    });
  }
});

test("an unfinished first run goes to /welcome", async ({ page, baseURL }) => {
  await signIn(page.request, baseURL!, onboardingIncomplete.email);
  await page.goto("/workspaces");
  expect(pathOf(page.url())).toBe("/welcome");
  await expect(page.getByRole("heading", { name: "Welcome" })).toBeVisible();
});

test("a non-member goes back to the workspaces, told why", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`/w/${STRANGER}/connections`);
  expect(pathOf(page.url())).toBe("/workspaces");
  await expect(
    page.getByText("You can't open that workspace. You may not be a member of it.")
  ).toBeVisible();
});

test("a malformed workspace id is a 404", async ({ page, signedIn }) => {
  void signedIn;
  const response = await page.goto("/w/not-a-workspace/connections");
  expect(response?.status()).toBe(404);
});

test("a missing connection goes to the workspace's connections, told why", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`/w/${OWNER}/c/${MISSING_CONNECTION}`);
  expect(pathOf(page.url())).toBe(`/w/${OWNER}/connections`);
  await expect(
    page.getByText("That connection no longer exists, or you can't see it.")
  ).toBeVisible();
});

test("a connection that exists opens", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`/w/${OWNER}/c/${readOnlyConnection.id}`);
  await expect(page.getByRole("heading", { name: "Connection overview" })).toBeVisible();
});

test("the staff console is a 404 to anyone who is not staff", async ({ page, signedIn }) => {
  void signedIn;
  const response = await page.goto("/admin");
  expect(response?.status()).toBe(404);
});

test("a support session page without the support cookie goes to support access", async ({
  page,
  baseURL,
}) => {
  await signIn(page.request, baseURL!, superadmin.email);
  await page.goto("/admin/support/session");
  expect(pathOf(page.url())).toBe("/admin/support/access");
  await expect(page.getByRole("heading", { name: "Support access" })).toBeVisible();
});

test("the proxy sends upstream exactly the segments it checked (task 83)", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  // `%5C` and `%252e` decode to `\` and `%2e`, which a URL parser would read as `/` and `.`.
  for (const path of ["users/x%5C..%5C..%5Cauth/login", "users/%252e%252e/auth/login"]) {
    const response = await page.request.get(`/api/v1/${path}`);
    // The mock answers 501 for any route it does not know, naming the path it received.
    expect(response.status()).toBe(501);
    const { error } = (await response.json()) as { error: string };
    expect(error).not.toMatch(/\/api\/v1\/auth\//);
    expect(error).toMatch(/^GET \/api\/v1\/users\//);
  }
});
