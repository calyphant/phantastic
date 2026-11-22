import { test as base, expect, type APIRequestContext } from "@playwright/test";
import { PASSWORD } from "../mock-api/handlers.ts";
import { signedInUser } from "#lib/testing/api/fixtures/users.ts";

// Signs in through the console's own session endpoint against the mocked API (F15), so the
// cookies land the way they do for a person: httpOnly, set by the server.

export async function signIn(
  request: APIRequestContext,
  baseURL: string,
  email: string = signedInUser.email
): Promise<void> {
  const response = await request.post("/api/session/login", {
    data: { email, password: PASSWORD },
    // The endpoint refuses a write without a same-origin `Origin` (our CSRF guard).
    headers: { origin: baseURL },
  });
  expect(response.status(), await response.text()).toBe(204);
}

export const test = base.extend<{ signedIn: void }>({
  // Every navigation waits for the page's script, so a test types into a live form, as a person
  // does once the page is interactive. A form sent earlier still works (the actions handle it).
  page: async ({ page }, use) => {
    const goto = page.goto.bind(page);
    page.goto = async (url, options) => {
      const response = await goto(url, options);
      await page.locator("html[data-hydrated]").waitFor({ state: "attached" });
      return response;
    };
    await use(page);
  },
  signedIn: async ({ page, baseURL }, use) => {
    await signIn(page.request, baseURL!);
    await use();
  },
});

export { expect };

/** Every spec that writes starts from the fixtures: the mock keeps state between requests. */
export async function resetMock(request: APIRequestContext): Promise<void> {
  const response = await request.post("http://localhost:4174/__mock/reset");
  expect(response.status()).toBe(204);
}
