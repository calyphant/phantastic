import { beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { AdoptDriftResponse } from "#lib/api/index.ts";
import {
  driftClean,
  driftDetected,
  driftFailing,
  driftNeverScanned,
  migrationRow,
} from "#lib/testing/api/fixtures/migrations.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./drift-banner.fixture.svelte";

// Phase 6 tasks 53 and 54 (D22): the four drift states, Adopt for an editor opening the dialog,
// both adopt answers, and a 409 saying another schema operation is running.

const WS = workspaces.owner.id;
const EDITOR = { allowed: true } as const;
const VIEWER = {
  allowed: false,
  blocker: { code: "role_required", label: "Requires the editor role" },
  presentation: "hidden",
} as const;
type Body = Record<string, unknown>;
let bodies: Body[] = [];
const adopted = (): AdoptDriftResponse => ({
  status: "adopted",
  message: "Drift successfully adopted as migration record.",
  drift_operations_count: 1,
  migration: migrationRow(301),
});

let answer: AdoptDriftResponse | { status: number; body: unknown } = adopted();

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(async () => {
  bodies = [];
  answer = adopted();
  worker.use(
    sessionFresh(),
    handle(op.adoptLiveDriftApiV1MigrationsConnectionIdDriftAdoptPost, async ({ request }) => {
      bodies.push((await request.json()) as Body);
      return "status" in answer && typeof answer.status === "number"
        ? json(answer.status, answer.body)
        : json(200, answer);
    })
  );
  await page.viewport(900, 700);
});

const show = (drift: typeof driftDetected, access: typeof EDITOR | typeof VIEWER = EDITOR) =>
  render(Fixture, { workspaceId: WS, connectionId: CONNECTION_ID, drift, access });

describe("drift banner", () => {
  it("says a scan never ran, with no Adopt", async () => {
    const screen = await show(driftNeverScanned);
    await expect
      .element(page.getByTestId("drift-banner"))
      .toHaveTextContent("Drift has never been scanned.");
    await expect.element(page.getByTestId("drift-adopt")).not.toBeInTheDocument();
    await expectNoAxeViolations(screen.container);
  });

  it("says a failing scan is not being checked, naming the TLS failure", async () => {
    await show(driftFailing);
    await expect
      .element(page.getByTestId("drift-banner"))
      .toHaveTextContent("Drift isn't being checked.");
    await expect
      .element(page.getByTestId("drift-banner"))
      .toHaveTextContent("The TLS check failed.");
    await expect.element(page.getByTestId("drift-adopt")).not.toBeInTheDocument();
  });

  it("shows nothing for a clean recent scan", async () => {
    await show(driftClean);
    await expect.element(page.getByTestId("drift-banner")).not.toBeInTheDocument();
  });

  it("shows detected drift to a viewer, without Adopt", async () => {
    await show(driftDetected, VIEWER);
    await expect
      .element(page.getByTestId("drift-banner"))
      .toHaveTextContent("Changes were made outside Calyphant.");
    await expect.element(page.getByTestId("drift-adopt")).not.toBeInTheDocument();
  });

  it("adopts with a label and custom SQL, then links the new migration", async () => {
    const screen = await show(driftDetected);
    await page.getByTestId("drift-adopt").click();
    await expect.element(page.getByRole("dialog")).toHaveTextContent("Adopt outside changes");
    // The banner and the open dialog, before the success toast joins the page.
    await expectNoAxeViolations(screen.container);
    await page.getByTestId("drift-adopt-label").fill("Emergency index");
    await page.getByTestId("drift-adopt-sql").fill("CREATE INDEX CONCURRENTLY idx ON t (c);");
    await page.getByTestId("drift-adopt-submit").click();
    await expect
      .element(page.getByTestId("drift-adopt-result"))
      .toHaveTextContent("Drift adopted as a migration.");
    await expect
      .element(page.getByTestId("drift-adopt-open"))
      .toHaveTextContent("Open the adopted migration");
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toEqual({
      label: "Emergency index",
      custom_sql: "CREATE INDEX CONCURRENTLY idx ON t (c);",
    });
    await page.getByTestId("drift-adopt-done").click();
    await expect.element(page.getByTestId("adopted-called")).toBeVisible();
  });

  it("reports no drift when the server finds none", async () => {
    answer = { status: "no_drift", message: "No drift found.", drift_operations_count: 0 };
    await show(driftDetected);
    await page.getByTestId("drift-adopt").click();
    await page.getByTestId("drift-adopt-submit").click();
    await expect
      .element(page.getByTestId("drift-adopt-result"))
      .toHaveTextContent("No drift was found.");
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toEqual({});
  });

  it("says another schema operation is running on a 409, and stays open", async () => {
    answer = {
      status: 409,
      body: { code: "APPLY_LOCK_CONTENTION", error: "Another operation is in progress." },
    };
    await show(driftDetected);
    await page.getByTestId("drift-adopt").click();
    await page.getByTestId("drift-adopt-submit").click();
    await expect
      .element(page.getByTestId("drift-adopt-error"))
      .toHaveTextContent("Another schema operation is running. Try again when it finishes.");
    await expect.element(page.getByTestId("drift-adopt-submit")).toBeEnabled();
    expect(bodies).toHaveLength(1);
  });
});
