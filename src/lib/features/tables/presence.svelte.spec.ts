import type { QueryClient } from "@tanstack/svelte-query";
import { describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { LockHolder } from "#lib/api/index.ts";
import { createInvalidator } from "#lib/features/realtime/invalidation.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { signedInUser } from "#lib/testing/api/fixtures/users.ts";
import { CONNECTION_ID, otherHolder } from "#lib/testing/api/fixtures/tables.ts";
import { frame, handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import Fixture from "./presence.fixture.svelte";

// Phase 4 task 26: presence from the server's lock keys, kept fresh by the lock frames.

const WS = workspaces.owner.id;
const ref = { connectionId: CONNECTION_ID, schema: "public", table: "line_items" };
const named = {
  connection_id: CONNECTION_ID,
  schema_name: "public",
  workspace_id: WS,
  entity_id: "x",
};

async function mount(locks: LockHolder[], keys: (string | null)[]) {
  worker.use(
    sessionFresh(),
    handle(op.listRowLocksEndpointApiV1TablesConnectionIdTableNameLocksGet, () => ({ locks }))
  );
  let client!: QueryClient;
  await render(Fixture, {
    workspaceId: WS,
    ref,
    userId: signedInUser.id,
    keys,
    onclient: (c: QueryClient) => (client = c),
  });
  return { invalidator: createInvalidator(client, WS) };
}

describe("createPresence", () => {
  it("marks a row by its lock key, a composite key included, and names the holder", async () => {
    const composite = '["10", "A/1"]';
    await mount(
      [
        { ...otherHolder, pk_value: composite },
        { ...otherHolder, pk_value: '["10", "B-2"]', user_email: null },
      ],
      [composite, '["10", "B-2"]', null]
    );
    await expect.element(page.getByTestId("row-0")).toHaveTextContent("grace@example.com");
    await expect.element(page.getByTestId("row-1")).toHaveTextContent("Another member");
    // A row with no lock key carries no marker (D7).
    await expect.element(page.getByTestId("row-2")).toHaveTextContent("clean");
  });

  it("matches a timestamptz key by the server's string, never a rebuilt one", async () => {
    // The server writes timestamptz keys in UTC (`+00:00`); the console compares its strings.
    const key = "2026-03-04T05:06:07+00:00";
    await mount([{ ...otherHolder, pk_value: key }], [key, "2026-03-04T06:06:07+01:00"]);
    await expect.element(page.getByTestId("row-0")).toHaveTextContent("grace@example.com");
    // The same instant spelled another way is not matched: only the server's lock key counts.
    await expect.element(page.getByTestId("row-1")).toHaveTextContent("clean");
  });

  it("marks the viewer's own hold as theirs", async () => {
    await mount([{ ...otherHolder, user_id: signedInUser.id, pk_value: "1" }], ["1"]);
    await expect.element(page.getByTestId("row-0")).toHaveTextContent("mine");
  });

  it("marks a row on a claimed frame and clears it on a released frame", async () => {
    const locks: LockHolder[] = [];
    const { invalidator } = await mount(locks, ["3"]);
    await expect.element(page.getByTestId("row-0")).toHaveTextContent("clean");
    locks.push({ ...otherHolder, pk_value: "3" });
    invalidator.event(
      "row_lock_claimed",
      frame("row_lock_claimed", {
        ...named,
        table_name: "line_items",
        pk_value: "3",
        holder: {
          user_id: otherHolder.user_id,
          user_email: "grace@example.com",
          claimed_at: "2026-03-07T09:00:00Z",
          pk_value: "3",
        },
      })
    );
    await expect.element(page.getByTestId("row-0")).toHaveTextContent("grace@example.com");
    locks.length = 0;
    invalidator.event(
      "row_lock_released",
      frame("row_lock_released", { ...named, table_name: "line_items", pk_value: "3" })
    );
    await expect.element(page.getByTestId("row-0")).toHaveTextContent("clean");
    invalidator.dispose();
  });

  it("does nothing on a frame for another table", async () => {
    const locks: LockHolder[] = [];
    let reads = 0;
    worker.use(
      sessionFresh(),
      handle(op.listRowLocksEndpointApiV1TablesConnectionIdTableNameLocksGet, () => {
        reads += 1;
        return { locks };
      })
    );
    let client!: QueryClient;
    await render(Fixture, {
      workspaceId: WS,
      ref,
      userId: signedInUser.id,
      keys: ["3"],
      onclient: (c: QueryClient) => (client = c),
    });
    await expect.poll(() => reads).toBe(1);
    const invalidator = createInvalidator(client, WS);
    locks.push({ ...otherHolder, pk_value: "3" });
    invalidator.event(
      "row_lock_released",
      frame("row_lock_released", { ...named, table_name: "users", pk_value: "3" })
    );
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(reads).toBe(1);
    await expect.element(page.getByTestId("row-0")).toHaveTextContent("clean");
    invalidator.dispose();
  });
});
