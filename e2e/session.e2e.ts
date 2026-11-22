import { signedInUser } from "#lib/testing/api/fixtures/users.ts";
import { expect, test } from "./fixtures/session.ts";

// The smoke test for the mocked API (task 79): sign in through our endpoint, then read the
// signed-in user through the token-attaching proxy, as the browser would.

test("signs in and reads /users/me from the mock through the proxy", async ({ page, signedIn }) => {
  void signedIn;
  const response = await page.request.get("/api/v1/users/me");
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ id: signedInUser.id, email: signedInUser.email });
  const cookies = await page.context().cookies();
  const access = cookies.find((c) => c.name === "caly_account_access");
  expect(access?.httpOnly).toBe(true);
});

test("a wrong password is refused and sets no session", async ({ page, baseURL }) => {
  const response = await page.request.post("/api/session/login", {
    data: { email: signedInUser.email, password: "nope" },
    headers: { origin: baseURL! },
  });
  expect(response.status()).toBe(401);
  const cookies = await page.context().cookies();
  expect(cookies.some((c) => c.name.startsWith("caly_"))).toBe(false);
});
