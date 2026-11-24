import { request as httpRequest } from "node:http";
import { onboardingIncomplete } from "#lib/testing/api/fixtures/users.ts";
import { expect, resetMock, signIn, test } from "./fixtures/session.ts";

// Every layout guard (F13) that has a page to guard, against the production build and the mocked
// API (task 93, restored in Phase 1 task 30). The workspace guard is in board.e2e.ts, the
// connection guard in connections.e2e.ts (Phase 3 task 16), and the staff guard comes back with its
// pages (phase-1.md, "Deferred closures").

const pathOf = (url: string) => {
  const parsed = new URL(url);
  return `${parsed.pathname}${parsed.search}`;
};

test.beforeEach(async ({ request }) => resetMock(request));

test("a signed-out visitor goes to sign in, carrying the path only", async ({ page }) => {
  await page.goto("/workspaces");
  expect(pathOf(page.url())).toBe(`/login?next=${encodeURIComponent("/workspaces")}`);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("no path shape redirects off the site", async ({ baseURL }) => {
  // Sent raw: a browser or request client would read `//evil.example` as another host.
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
  await expect(page.getByRole("heading", { name: "Welcome to Calyphant" })).toBeVisible();
});

test("a finished first run is sent from /welcome to the workspaces", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto("/welcome");
  expect(pathOf(page.url())).toBe("/workspaces");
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

// Phase 2 closes the workspace guard legs (phase-1.md, "Deferred closures").
test("a non-member is turned away from a workspace with a notice", async ({ page, signedIn }) => {
  void signedIn;
  const { invitedWorkspace } = await import("#lib/testing/api/fixtures/teams.ts");
  await page.goto(`/w/${invitedWorkspace.id}`);
  await expect(page).toHaveURL(/\/workspaces$/);
});

test("a malformed workspace id is a 404", async ({ page, signedIn }) => {
  void signedIn;
  const response = await page.goto("/w/not-a-uuid");
  expect(response?.status()).toBe(404);
});
