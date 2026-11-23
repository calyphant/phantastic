import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import type { RouteId } from "#lib/features/shell/routes.ts";
import Fixture from "./list.fixture.svelte";

// Enter on `/workspaces` (task 28): shown only once the workspace home exists (D6), and a 403 on
// entry removes the workspace, whose membership ended meanwhile.

const goto = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("$app/navigation", () => ({ goto }));

const HOME = new Set<RouteId>(["/w/[workspaceId]"]);
const NONE = new Set<RouteId>();
const list = Object.values(workspaces);

beforeEach(() => goto.mockClear());

describe("WorkspaceList", () => {
  it("offers no Enter while the workspace home does not exist", async () => {
    render(Fixture, { workspaces: list, pages: NONE });
    await expect.element(page.getByText(workspaces.owner.name)).toBeVisible();
    expect(page.getByRole("button", { name: /^Enter/ }).elements()).toHaveLength(0);
  });

  it("enters a workspace and goes to it", async () => {
    worker.use(http.post("*/api/session/refresh", () => new HttpResponse(null, { status: 204 })));
    const { container } = render(Fixture, { workspaces: list, pages: HOME });
    await expectNoAxeViolations(container);
    await page.getByRole("button", { name: `Enter ${workspaces.owner.name}` }).click();
    await expect.poll(() => goto.mock.calls.length).toBe(1);
    expect(goto.mock.calls[0]).toEqual([`/w/${workspaces.owner.id}`]);
  });

  it("removes a workspace whose entry is refused with 403", async () => {
    worker.use(
      http.post("*/api/session/refresh", () =>
        HttpResponse.json({ code: "forbidden", error: "Not a member" }, { status: 403 })
      )
    );
    render(Fixture, { workspaces: list, pages: HOME });
    await page.getByRole("button", { name: `Enter ${workspaces.viewer.name}` }).click();
    await expect.element(page.getByText(workspaces.viewer.name)).not.toBeInTheDocument();
    await expect.element(page.getByText(workspaces.owner.name)).toBeVisible();
    expect(goto).not.toHaveBeenCalled();
  });
});
