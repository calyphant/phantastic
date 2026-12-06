import { beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { AlterSequenceBody, CreateSequenceBody } from "#lib/api/index.ts";
import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { epochsOf, sequencesBySchema } from "#lib/testing/api/fixtures/schema.ts";
import { SCHEMA_EPOCH } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { recordWrites } from "#lib/testing/api/schema-writes.ts";
import { structureReads } from "#lib/testing/api/structure.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import { nav } from "#lib/testing/nav.svelte.ts";
import { viewOf } from "#lib/testing/schema-structure.ts";
import Fixture from "../page.fixture.svelte";
import SequenceList from "./SequenceList.svelte";

// Phase 5 task 71 (D25): sequence numbers are digit strings end to end, shown exactly, checked
// against the bigint range with BigInt, and an alter sends only what changed.

vi.mock("$app/state", async () => ({
  page: (await import("#lib/testing/nav.svelte.ts")).nav.page,
}));
vi.mock("$app/navigation", async () => ({
  goto: (await import("#lib/testing/nav.svelte.ts")).nav.goto,
}));

const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;
const MAX = "9223372036854775807";
const input = {
  workspaceId: WS,
  connection: readWriteConnection,
  role: "owner",
  guest: false,
  impersonating: false,
  schema: "public",
  seed: null,
};
type Sent<B> = B & { dry_run: boolean; base_schema_epoch: number };

beforeEach(async () => {
  nav.reset(`/w/${WS}/c/${CONN}/schema/public/sequences`);
  worker.use(
    sessionFresh(),
    handle(op.getSchemaEpochsApiV1SchemaConnectionIdSchemaEpochsGet, () => epochsOf("public")),
    handle(op.listSequencesApiV1SchemaConnectionIdSequencesGet, () =>
      structuredClone(sequencesBySchema.public!)
    ),
    ...structureReads({ policy: { review_required_risk_levels: [] } })
  );
  await page.viewport(1280, 900);
});

const side = () => page.getByRole("complementary");
const button = (name: string | RegExp) => side().getByRole("button", { name });

async function show() {
  const screen = await render(Fixture, viewOf(SequenceList, input));
  await expect.element(page.getByTestId("sequences-table")).toBeVisible();
  return screen;
}

describe("sequences", () => {
  it("shows the bigint maximum exactly, digit for digit", async () => {
    const screen = await show();
    const max = page.getByTestId("sequence-max").first();
    // 2^63 - 1 is past Number.MAX_SAFE_INTEGER; a JS number would show …5808.
    await expect.element(max).toHaveTextContent(new Intl.NumberFormat("en").format(BigInt(MAX)));
    expect(max.element().textContent).toContain("775,807");
    await expectNoAxeViolations(screen.container);
  });

  it("alters only the changed fields, as digit strings", async () => {
    const alter = recordWrites(
      op.alterSequenceApiV1SchemaConnectionIdSequencesSequenceNamePatch,
      "ALTER SEQUENCE …"
    );
    worker.use(alter.handler);
    await show();
    await page.getByTestId("sequence-actions-invoice_no_seq").click();
    await page.getByRole("menuitem", { name: "Edit" }).click();
    await side().getByLabelText("Increment").fill("25");
    await side().getByLabelText("Restart at").fill("5000");
    await button("Preview change").click();
    await expect.element(side().getByText("ALTER SEQUENCE …")).toBeVisible();
    const sent = alter.sent[0]!;
    // The route names the schema in its query, not the body.
    expect(sent.body).toEqual({
      restart: "5000",
      increment: "25",
      dry_run: true,
      base_schema_epoch: SCHEMA_EPOCH,
    } satisfies Sent<AlterSequenceBody>);
    expect(sent.params.sequence_name).toBe("invoice_no_seq");
    expect(sent.url.searchParams.get("schema_name")).toBe("public");
  });

  it("takes the bigint maximum, refuses one past it, and refuses an increment of zero", async () => {
    const create = recordWrites(
      op.createSequenceApiV1SchemaConnectionIdSequencesPost,
      "CREATE SEQUENCE …"
    );
    worker.use(create.handler);
    const screen = await show();
    await page.getByTestId("new-sequence").click();
    await side().getByLabelText("Sequence name").fill("big_seq");
    const max = side().getByLabelText("Maximum");

    await max.fill("9223372036854775808");
    await expect.element(side().getByTestId("invalid-max")).toBeVisible();
    await expect.element(max).toHaveAttribute("aria-invalid", "true");
    await expect.element(button("Preview change")).toBeDisabled();
    await expectNoAxeViolations(screen.container);

    await side().getByLabelText("Increment").fill("0");
    await expect.element(side().getByTestId("increment-zero")).toBeVisible();
    await max.fill(MAX);
    await expect.element(button("Preview change")).toBeDisabled();
    await side().getByLabelText("Increment").fill("1");
    await max.fill(MAX);
    await expect.element(side().getByTestId("invalid-max")).not.toBeInTheDocument();
    await button("Preview change").click();
    await expect.element(side().getByText("CREATE SEQUENCE …")).toBeVisible();
    expect(create.sent).toHaveLength(1);
    expect(create.sent[0]!.body).toEqual({
      schema_name: "public",
      name: "big_seq",
      data_type: "bigint",
      start_value: "1",
      increment: "1",
      min_value: null,
      max_value: MAX,
      cycle: false,
      dry_run: true,
      base_schema_epoch: SCHEMA_EPOCH,
    } satisfies Sent<CreateSequenceBody>);
  });
});
