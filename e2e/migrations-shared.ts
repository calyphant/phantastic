import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";

// Shared setup for the split migrations e2e files (Phase 6 tasks 82 to 87): the owner
// workspace and its read-write connection, the migrations page, the screenshot directory,
// and the helpers the timeline, apply and promotion files all use. Each file still declares
// its own `test.use` and `beforeEach(resetMock)` so it runs on its own.

export const WS = workspaces.owner.id;
export const CONN = readWriteConnection.id;
export const page_ = `/w/${WS}/c/${CONN}/migrations`;
export const SHOTS = process.env.MIGRATION_SHOTS;

export type E2EPage = Page;

export const centre = (page: Page, id: string) =>
  page
    .getByTestId(id)
    .evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));

// The slide panel is a docked aside on a wide screen and a bottom sheet on a phone
// (below 768 px, SlidePanelHost): the aside carries data-slot="slide-panel" and the
// sheet carries data-side="bottom". Locate whichever frame is showing, so a test
// that opens a panel works at every width.
export const slidePanel = (page: Page) =>
  page.locator('[data-slot="slide-panel"], [data-side="bottom"]');

export async function socketOpen(request: APIRequestContext) {
  await expect
    .poll(async () => {
      const snapshot = (await (
        await request.get(`http://localhost:4174/__mock/ws/${WS}`)
      ).json()) as {
        open: number;
      };
      return snapshot.open;
    })
    .toBeGreaterThan(0);
}
