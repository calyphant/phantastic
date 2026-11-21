import { describe, expect, it } from "vitest";
import { createApiClient, getMe, isApiError } from "#lib/api/index.ts";
import {
  baselineRequiredConnection,
  readOnlyConnection,
  readWriteConnection,
} from "./fixtures/connections";
import { workspaces } from "./fixtures/teams";
import { onboardingIncomplete, signedInUser, superadmin } from "./fixtures/users";
import { frame, handle, op, problem } from "./handlers";
import { server } from "./server";
import { assertNoUnhandled } from "./unhandled";

const client = createApiClient({ baseUrl: "http://api.test" });

describe("msw in the node project", () => {
  it("fails on a request that no handler answers", async () => {
    const response = await fetch("http://api.test/api/v1/unmocked");
    expect(response.status).toBe(500);
    // The setup file runs this after every test; called here, it consumes the failure under test.
    expect(() => assertNoUnhandled()).toThrow(
      /Unhandled request[\s\S]*api\.test\/api\/v1\/unmocked/
    );
  });
});

describe("handle()", () => {
  it("answers the operation's own method and path with the typed body", async () => {
    server.use(handle(op.getCurrentUserProfileApiV1UsersMeGet, () => signedInUser));
    await expect(getMe(client)).resolves.toEqual(signedInUser);
  });

  it("fills path parameters from the generated route", async () => {
    const byId = new Map(
      [readWriteConnection, readOnlyConnection, baselineRequiredConnection].map((c) => [c.id, c])
    );
    server.use(
      handle(op.getConnectionApiV1ConnectionsConnectionIdGet, ({ params }) => {
        const connection = byId.get(String(params.connection_id));
        return connection ?? problem(404, { code: "CONNECTION_NOT_FOUND" });
      })
    );
    const read = async (id: string) =>
      (
        await op.getConnectionApiV1ConnectionsConnectionIdGet({
          client,
          throwOnError: true,
          path: { connection_id: id },
        })
      ).data;
    expect((await read(readWriteConnection.id)).capabilities.privileges?.is_read_only).toBe(false);
    expect((await read(readOnlyConnection.id)).capabilities.privileges?.is_read_only).toBe(true);
    expect((await read(baselineRequiredConnection.id)).lifecycle_state).toBe("baseline_required");
  });

  it("passes a problem() answer through as the client's ApiError", async () => {
    server.use(
      handle(op.listWorkspacesApiV1TeamsWorkspacesGet, () =>
        problem(429, { code: "RATE_LIMITED", error: "Slow down" }, { retryAfter: 7 })
      )
    );
    const error = await op
      .listWorkspacesApiV1TeamsWorkspacesGet({ client, throwOnError: true })
      .catch((e: unknown) => e);
    expect(isApiError(error) && [error.status, error.code, error.retryAfter]).toEqual([
      429,
      "RATE_LIMITED",
      7,
    ]);
  });

  it("types the resolver by the generated responses", () => {
    // Type-level only: `pnpm check` fails if a wrong body is accepted.
    handle(op.listWorkspacesApiV1TeamsWorkspacesGet, () => ({
      workspaces: Object.values(workspaces),
    }));
    handle(op.getCurrentUserProfileApiV1UsersMeGet, () => ({
      ...superadmin,
      // @ts-expect-error `is_superadmin` is a boolean in UserResponse
      is_superadmin: "yes",
    }));
    // @ts-expect-error the body of GET /users/me, not of GET /teams/workspaces
    handle(op.listWorkspacesApiV1TeamsWorkspacesGet, () => onboardingIncomplete);
    expect(true).toBe(true);
  });
});

describe("frame()", () => {
  it("builds a socket frame typed by WorkspaceEvent", () => {
    const deleted = frame("workspace_deleted", {
      entity_id: workspaces.owner.id,
      workspace_id: workspaces.owner.id,
    });
    expect(deleted).toMatchObject({ event: "workspace_deleted", emitted_at: expect.any(String) });
    // @ts-expect-error member_left requires entity_id
    frame("member_left", { workspace_id: workspaces.owner.id });
  });
});
