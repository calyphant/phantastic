import { describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { CONNECTION_ID, column } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { UNTOUCHED } from "#lib/features/values/field-value.ts";
import type { RowDraft } from "./row-draft.ts";
import type { RowLock } from "./row-lock.svelte.ts";
import type { SaveContext, SaveRow } from "./save-row.svelte.ts";
import Fixture from "./save-row.fixture.svelte";

// A save that sends nothing hands the row's lock back (D12): a hold with no edit behind it would
// be renewed every 15 seconds for as long as the page stays open.

const read = { id: "1", email: "ada@example.com" };
const draft: RowDraft = {
  identity: "lock:1",
  mode: "existing",
  read,
  fields: { id: UNTOUCHED, email: UNTOUCHED },
};

const context = (over: Partial<SaveContext>): SaveContext => ({
  workspaceId: workspaces.owner.id,
  ref: { connectionId: CONNECTION_ID, schema: "public", table: "users" },
  pkColumns: ["id"],
  sensitive: [],
  epochs: { base_schema_epoch: 7 },
  specs: {},
  table: {
    columns: [column("id", "bigint"), column("email", "text")],
    checks: [],
    foreignKeys: [],
  },
  ...over,
});

async function saverWith(over: Partial<SaveContext>) {
  let saver!: SaveRow;
  await render(Fixture, { saveContext: context(over), onready: (s: SaveRow) => (saver = s) });
  return saver;
}

describe("createSaveRow", () => {
  it.each([
    ["the epochs are not known", { epochs: null }],
    ["the key is masked", { sensitive: ["id"] }],
    ["nothing changed", {}],
  ] as const)("releases the lock when %s", async (_why, over) => {
    const saver = await saverWith(over);
    const release = vi.fn(() => Promise.resolve());
    const outcome = await saver.save(draft, { release } as unknown as RowLock);
    expect(outcome).toEqual({ kind: "nothing" });
    expect(release).toHaveBeenCalledOnce();
  });
});
