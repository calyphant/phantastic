import type { Cookies } from "@sveltejs/kit";
import { describe, expect, it } from "vitest";
import { createApiClient } from "#lib/api/index.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, problem } from "#lib/testing/api/handlers.ts";
import { server } from "#lib/testing/api/server.ts";
import { landingPath } from "./landing.ts";
import { COOKIES } from "./session.ts";

// Where sign-in lands (task 15, D5): `next`, then the remembered workspace while it is still in
// the person's list, then `/workspaces`.

const session = { client: () => createApiClient({ baseUrl: "http://api.test" }) };
const jar = (value?: string): Pick<Cookies, "get"> => ({
  get: (name: string) => (name === COOKIES.lastWorkspace ? value : undefined),
});
const listing = () =>
  server.use(
    handle(op.listWorkspacesApiV1TeamsWorkspacesGet, () => ({
      workspaces: Object.values(workspaces),
    }))
  );

describe("landingPath", () => {
  it("follows a safe next first, without reading the list", async () => {
    expect(await landingPath(session, jar(workspaces.owner.id), "/invite/abc")).toBe("/invite/abc");
  });

  it("ignores an unsafe next", async () => {
    listing();
    expect(await landingPath(session, jar(), "//evil.example")).toBe("/workspaces");
  });

  it("lands on the remembered workspace while it is in the list", async () => {
    listing();
    expect(await landingPath(session, jar(workspaces.editor.id), null)).toBe(
      `/w/${workspaces.editor.id}`
    );
  });

  it("goes to /workspaces for a stale id", async () => {
    listing();
    expect(await landingPath(session, jar("ffffffff-ffff-4fff-8fff-ffffffffffff"), null)).toBe(
      "/workspaces"
    );
  });

  it("goes to /workspaces with no cookie", async () => {
    expect(await landingPath(session, jar(), undefined)).toBe("/workspaces");
  });

  it("goes to /workspaces when the list cannot be read", async () => {
    server.use(
      handle(op.listWorkspacesApiV1TeamsWorkspacesGet, () => problem(503, { code: "unavailable" }))
    );
    expect(await landingPath(session, jar(workspaces.owner.id), null)).toBe("/workspaces");
  });
});
