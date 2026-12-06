import { beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { accessMatrixBySchema } from "#lib/testing/api/fixtures/schema.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import { nav } from "#lib/testing/nav.svelte.ts";
import { viewOf } from "#lib/testing/schema-structure.ts";
import Fixture from "../page.fixture.svelte";
import AccessMatrix from "./AccessMatrix.svelte";

// Phase 5 task 75 (D27, C43): the summary as returned and never recounted, each exposure level in
// words beside its icon, the findings, Unknown where RLS or grants could not be read, and each
// table leading to its Security tab.

vi.mock("$app/state", async () => ({
  page: (await import("#lib/testing/nav.svelte.ts")).nav.page,
}));
vi.mock("$app/navigation", async () => ({
  goto: (await import("#lib/testing/nav.svelte.ts")).nav.goto,
}));

const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;
const matrix = accessMatrixBySchema.public!;

beforeEach(async () => {
  nav.reset(`/w/${WS}/c/${CONN}/schema/public?view=access`);
  worker.use(
    sessionFresh(),
    // A summary that disagrees with the rows: the console shows it as returned.
    handle(op.getAccessMatrixApiV1SchemaConnectionIdAccessMatrixGet, () => ({
      ...structuredClone(matrix),
      summary: { ok: 7, warning: 1, critical: 1, unknown: 1 },
    }))
  );
  await page.viewport(1280, 900);
});

async function show() {
  const screen = await render(
    Fixture,
    viewOf(AccessMatrix, { workspaceId: WS, connectionId: CONN, schema: "public" })
  );
  await expect.element(page.getByTestId("access-matrix")).toBeVisible();
  return screen;
}

const row = (table: string) => page.getByRole("row").filter({ hasText: table });

describe("the access matrix", () => {
  it("shows the summary as returned, not counted from the rows", async () => {
    const screen = await show();
    const summary = page.getByRole("region", { name: "Exposure summary" });
    await expect.element(summary).toHaveTextContent("Critical1Warning1Unknown1OK7");
    await expectNoAxeViolations(screen.container);
  });

  it("names each exposure level in words, with the roles and findings", async () => {
    await show();
    await expect.element(row("orders")).toHaveTextContent(/Critical/);
    await expect.element(row("orders")).toHaveTextContent(/Exposed to anon/);
    await expect.element(row("orders")).toHaveTextContent(/anon can read every row: RLS is off\./);
    await expect.element(row("audit_log")).toHaveTextContent(/Warning/);
    await expect
      .element(row("audit_log"))
      .toHaveTextContent(/RLS is on with no policy, so no row is visible\./);
    await expect.element(row("users")).toHaveTextContent(/OK/);
    await expect.element(row("users")).toHaveTextContent(/authenticated: SELECT/);
  });

  it("says Unknown for RLS, policies and grants it could not read, never off, zero or empty", async () => {
    await show();
    const legacy = row("legacy");
    const unknown = legacy.getByRole("button", { name: "Unknown" });
    // RLS, the policy count and the grants; the exposure level says Unknown as its badge.
    expect(unknown.elements()).toHaveLength(3);
    await expect.element(legacy).toHaveTextContent(/Unknown/);
    expect(legacy.element().textContent).not.toMatch(/\bOff\b/);
    expect(legacy.element().textContent).not.toMatch(/\b0\b/);
  });

  it("leads each table to its Security tab", async () => {
    await show();
    await expect
      .element(page.getByRole("link", { name: "orders", exact: true }))
      .toHaveAttribute("href", `/w/${WS}/c/${CONN}/schema/public/tables/orders?tab=security`);
  });
});
