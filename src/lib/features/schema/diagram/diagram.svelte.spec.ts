import { describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { SchemaSnapshotOutput } from "#lib/api/index.ts";
import { schemaBlueprints, snapshotOf } from "#lib/testing/api/fixtures/schema.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./diagram.fixture.svelte";

// Phase 5 task 25 (D6, C28): the diagram through the real ELK worker, its relations as links in
// list order, the stub into another schema, Unknown for what could not be read, the filter prompt
// above 200 relations, and a layout failure offering a retry.

const order = schemaBlueprints.public!.map((t) => t.name);
const drawn = schemaBlueprints.public!.filter((t) => !t.partition_of).map((t) => t.name);
const props = { workspaceId: workspaces.owner.id, connectionId: CONNECTION_ID, order };

const answering = (snapshot: SchemaSnapshotOutput) => [
  sessionFresh(),
  handle(op.getFullSnapshotApiV1SchemaConnectionIdGet, () => snapshot),
];

describe("SchemaDiagram", () => {
  it("draws every relation as a link in list order, with stubs and Unknown entities", async () => {
    worker.use(...answering(snapshotOf("public")));
    await render(Fixture, props);
    const diagram = page.getByRole("group", { name: "Diagram of public" });
    await expect.element(diagram, { timeout: 15_000 }).toHaveAttribute("aria-busy", "false");
    await expect
      .element(page.getByText(/The List view shows the same relations as a table\./))
      .toHaveTextContent("Partitions are not drawn (12)");
    const links = diagram.getByRole("link").elements();
    expect(links.map((a) => a.textContent?.trim())).toEqual(drawn);
    expect(links[0]!.getAttribute("href")).toBe(`/tables/${order[0]}`);
    await expect
      .element(page.getByTestId("diagram-node-sales.customers"))
      .toHaveTextContent("sales.customers");
    // Every key follows ELK's route; the self reference bends back into its own node. Svelte Flow
    // draws edges only after it has measured the nodes, so the paths are waited for, not read once.
    const routeOf = (edge: string) =>
      document.querySelector(`[data-id="${edge}"] path.svelte-flow__edge-path`)?.getAttribute("d");
    await expect
      .poll(() => routeOf("public.employees:employees_manager_fk")?.split(" L ").length ?? 0)
      .toBeGreaterThan(2);
    await expect.poll(() => routeOf("public.orders:orders_user_fk")).toMatch(/^M [\d.]+ [\d.]+ L /);

    // Focusing a table (or pointing at it) marks its keys and dims the others.
    (diagram.getByRole("link", { name: "users", exact: true }).element() as HTMLElement).focus();
    const styleOf = (edge: string) =>
      document
        .querySelector(`[data-id="${edge}"] path.svelte-flow__edge-path`)
        ?.getAttribute("style") ?? "";
    await expect.poll(() => styleOf("public.orders:orders_user_fk")).toContain("var(--primary)");
    expect(styleOf("public.employees:employees_manager_fk")).toContain("opacity");
    await expect
      .element(page.getByTestId("diagram-unreadable"))
      .toHaveTextContent("audit_log.audit_stamp: Unknown");

    // Tab reaches the first relation after the filter and its own controls.
    (links[0] as HTMLElement).focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(links[1]);
    await expectNoAxeViolations(document.body);
  });

  it("asks for a filter above 200 relations, and draws once the filter narrows it", async () => {
    const many = snapshotOf("public");
    many.tables = Array.from({ length: 250 }, (_, i) => ({
      name: `t_${String(i).padStart(3, "0")}`,
      schema: "public",
      kind: "table" as const,
    }));
    worker.use(...answering(many));
    await render(Fixture, { ...props, order: [] });
    await expect
      .element(page.getByTestId("diagram-too-many"))
      .toHaveTextContent("250 relations match");
    await expect
      .element(page.getByRole("group", { name: "Diagram of public" }))
      .not.toBeInTheDocument();
    await page.getByLabelText("Filter relations by name").fill("t_00");
    await expect
      .element(page.getByRole("group", { name: "Diagram of public" }), { timeout: 15_000 })
      .toHaveAttribute("aria-busy", "false");
    expect(page.getByRole("link").elements()).toHaveLength(10);
  });

  it("offers a retry when the layout fails", async () => {
    worker.use(...answering(snapshotOf("public")));
    // Fails the first request, then answers with every node at the origin.
    let fail = true;
    const fake = {
      onmessage: null as ((e: MessageEvent) => void) | null,
      onerror: null,
      postMessage(message: { id: number; cmd: string }) {
        if (message.cmd === "register") return;
        const data = fail
          ? { id: message.id, error: "no" }
          : { id: message.id, data: { id: "root", children: [] } };
        queueMicrotask(() => fake.onmessage?.({ data } as MessageEvent));
      },
      terminate() {},
    };
    await render(Fixture, { ...props, createWorker: () => fake as unknown as Worker });
    await expect.element(page.getByTestId("diagram-failed")).toBeVisible();
    fail = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect
      .element(page.getByRole("group", { name: "Diagram of public" }))
      .toHaveAttribute("aria-busy", "false");
  });

  it("says when the schema has nothing to draw", async () => {
    worker.use(...answering(snapshotOf("Weird-Schema")));
    await render(Fixture, props);
    await expect.element(page.getByTestId("diagram-empty")).toBeVisible();
  });
});
