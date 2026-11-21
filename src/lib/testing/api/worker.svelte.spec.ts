import { describe, expect, it } from "vitest";
import { signedInUser } from "./fixtures/users";
import { handle, op } from "./handlers";
import { assertNoUnhandled } from "./unhandled";
import { worker } from "./worker";

describe("msw in the browser project", () => {
  it("fails on a request that no handler answers", async () => {
    const response = await fetch("/api/v1/unmocked");
    expect(response.status).toBe(500);
    // The setup file runs this after every test; called here, it consumes the failure under test.
    expect(() => assertNoUnhandled()).toThrow(/Unhandled request[\s\S]*\/api\/v1\/unmocked/);
  });

  it("answers a request a spec handles", async () => {
    worker.use(handle(op.getCurrentUserProfileApiV1UsersMeGet, () => signedInUser));
    const response = await fetch("/api/v1/users/me");
    await expect(response.json()).resolves.toEqual(signedInUser);
  });
});
