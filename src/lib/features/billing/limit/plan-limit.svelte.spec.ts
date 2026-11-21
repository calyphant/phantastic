import { describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { PlanLimits } from "#lib/api/index.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import PlanLimitPrompt from "./PlanLimitPrompt.svelte";

const limits = { connections: 3, workspace_members: 5 } as PlanLimits;

describe("PlanLimitPrompt", () => {
  it("shows the limit, the use and a link to the plans for someone who can change it", async () => {
    const screen = await render(PlanLimitPrompt, {
      limit: "connections",
      limits,
      used: 3,
      workspaceId: "ws_1",
      canChangePlan: true,
    });
    await expect.element(page.getByText("Your plan's limit is reached: Connections")).toBeVisible();
    const figures = [...screen.container.querySelectorAll("dd")].map((dd) =>
      dd.textContent?.trim()
    );
    expect(figures).toEqual(["3", "3"]);
    const link = page.getByRole("link", { name: "Compare plans" });
    await expect.element(link).toHaveAttribute("href", "/w/ws_1/settings/billing/plans");
    await expectNoAxeViolations(screen.container);
  });

  it("tells everyone else who can change the plan, with no link they cannot open", async () => {
    await render(PlanLimitPrompt, {
      limit: "workspace_members",
      limits,
      workspaceId: "ws_1",
      canChangePlan: false,
    });
    await expect
      .element(page.getByText("A workspace owner or admin can change the plan."))
      .toBeVisible();
    expect(page.getByRole("link").elements()).toHaveLength(0);
    await expect.element(page.getByText("In use")).not.toBeInTheDocument();
  });

  it("shows Unknown when the limits have not been read", async () => {
    await render(PlanLimitPrompt, {
      limit: "connections",
      limits: undefined,
      used: null,
      workspaceId: "ws_1",
      canChangePlan: true,
    });
    expect(page.getByText("Unknown").elements()).toHaveLength(2);
  });
});
