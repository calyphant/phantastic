import type { Page } from "@playwright/test";
import {
  readOnlyConnection,
  readWriteConnection,
  unverifiedConnection,
} from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expectAxeClean, expectNoSidewaysScroll } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

// Phase 4 task 61: the grid against the mocked API, end to end.

const MOCK = "http://localhost:4174";
const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;
const gridPath = (table: string, conn = CONN, ws = WS) =>
  `/w/${ws}/c/${conn}/tables/public/${table}`;

test.beforeEach(async ({ request }) => resetMock(request));

const grid = (page: Page) => page.getByRole("grid", { name: /^Rows of / });
const cell = (page: Page, name: string) =>
  page.getByRole("gridcell", { name, exact: true }).first();
/** A body row by its position, 1-based as the row numbers show it (the header is row 1 of the grid). */
const rowAt = (page: Page, row: number) => page.locator(`[role="row"][aria-rowindex="${row + 1}"]`);

/** Wait until this many of the workspace's sockets are open, so a frame has somewhere to go. */
async function socketsOpen(request: Page["request"], count = 1) {
  await expect
    .poll(
      async () =>
        ((await (await request.get(`${MOCK}/__mock/ws/${WS}`)).json()) as { open: number }).open
    )
    .toBeGreaterThanOrEqual(count);
}

async function open(page: Page, table = "users") {
  await page.goto(gridPath(table));
  await expect(grid(page)).toBeVisible();
}

async function openRowPanel(page: Page, row = 1) {
  await page.getByRole("row").nth(row).hover();
  await page.getByRole("button", { name: `Open row ${row}` }).click();
  await expect(page.getByTestId("row-panel")).toBeVisible();
}

const another = (request: Page["request"], path: string, data: object) =>
  request.post(`${MOCK}/__mock/tables/${path}`, { data });

test("reads, sorts and filters", async ({ page, signedIn }) => {
  void signedIn;
  await open(page);
  await expect(rowAt(page, 1)).toContainText("ada@example.com");
  const header = page.getByRole("columnheader", { name: /^email\s*text/ });
  await header.click();
  await header.click();
  await expect(rowAt(page, 1)).toContainText("linus@example.com");

  await page.getByRole("button", { name: "Add filter" }).click();
  await page.getByLabel("Column", { exact: true }).click();
  await page.getByRole("option", { name: "email", exact: true }).click();
  await page.getByLabel("Value", { exact: true }).fill("grace@example.com");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByRole("gridcell", { name: "ada@example.com" })).toHaveCount(0);
  await expect(cell(page, "grace@example.com")).toBeVisible();
  await expectAxeClean(page);
});

test("edits a cell in place, claiming the row's lock and releasing it", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  const locks: string[] = [];
  page.on("request", (request) => {
    if (/\/rows\/1\/lock/.test(request.url())) locks.push(request.method());
  });
  await open(page);
  await cell(page, "ada@example.com").dblclick();
  await expect(page.getByTestId("mark-mine")).toBeVisible();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("ada@calyphant.dev");
  await page.keyboard.press("Enter");
  await expect(cell(page, "ada@calyphant.dev")).toBeVisible();
  await expect.poll(() => locks).toEqual(["POST", "DELETE"]);
  await expect(page.getByTestId("mark-mine")).toHaveCount(0);
});

test("names another member editing a row and does not edit it", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  await open(page);
  await socketsOpen(request);
  await another(request, "hold", {
    connectionId: CONN,
    workspaceId: WS,
    table: "users",
    pkValue: "1",
  });
  await expect(page.getByTestId("mark-other")).toBeVisible();
  await cell(page, "ada@example.com").dblclick();
  await expect(page.getByText(/grace@example\.com/).first()).toBeVisible();
  await expect(page.getByTestId("mark-mine")).toHaveCount(0);
});

test("shows a row changed by someone else side by side, and saves against it", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  await open(page);
  await openRowPanel(page);
  await another(request, "write", {
    connectionId: CONN,
    workspaceId: WS,
    table: "users",
    match: { id: "1" },
    set: { age: 40 },
    notify: false,
  });
  await page.getByLabel("age", { exact: true }).fill("37");
  await page.getByTestId("row-save").click();
  await expect(page.getByTestId("conflict-view")).toContainText("40");
  await page.getByRole("button", { name: "Keep mine" }).click();
  await page.getByRole("button", { name: "Use these values" }).click();
  await page.getByTestId("row-save").click();
  await expect(page.getByText("Row saved")).toBeVisible();
});

test("keeps the page still: the panel, its conflict and a JSON field scroll in place", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  await openRowPanel(page);
  // A long value, so the field and then the panel's body run past their boxes.
  await page.locator(".cm-content").first().click();
  await page.keyboard.press("ControlOrMeta+a");
  const keys = Array.from({ length: 40 }, (_, i) => `  "k${i}": ${i},`).join("\n");
  await page.keyboard.insertText(`{\n${keys}\n  "end": 1\n}`);
  await another(request, "write", {
    connectionId: CONN,
    workspaceId: WS,
    table: "users",
    match: { id: "1" },
    set: { age: 40 },
    notify: false,
  });
  await page.getByTestId("row-save").click();
  await expect(page.getByTestId("conflict-view")).toBeInViewport();
  const layout = await page.evaluate(() => {
    const panel = document.querySelector<HTMLElement>("[data-slot=slide-panel]")!;
    const field = document.querySelector<HTMLElement>(
      "[data-testid=field-profile] .overflow-auto"
    )!;
    return {
      pageScroll: window.scrollY,
      pageOverflow: document.documentElement.scrollHeight - window.innerHeight,
      panelBottom: panel.getBoundingClientRect().bottom,
      save: document.querySelector("[data-testid=row-save]")!.getBoundingClientRect().bottom,
      fieldScroll: field.scrollTop,
      window: window.innerHeight,
    };
  });
  expect(layout.pageScroll).toBe(0);
  expect(layout.pageOverflow).toBeLessThanOrEqual(0);
  expect(layout.panelBottom).toBeLessThanOrEqual(layout.window);
  expect(layout.save).toBeLessThanOrEqual(layout.window);
  expect(layout.fieldScroll).toBeGreaterThan(0);
});

test("puts a broken rule on its field, and adds a new row", async ({ page, signedIn }) => {
  void signedIn;
  await open(page);
  await openRowPanel(page);
  await page.getByLabel("age", { exact: true }).fill("-1");
  await page.getByTestId("row-save").click();
  await expect(page.getByTestId("field-age").getByTestId("field-error")).toContainText(
    "age_not_negative"
  );
  await page.getByRole("button", { name: "Cancel" }).click();
  await page
    .getByRole("button", { name: "Discard" })
    .click()
    .catch(() => undefined);

  await page.getByTestId("new-row").click();
  await page.getByLabel("email", { exact: true }).fill("new@example.com");
  await page.getByTestId("row-save").click();
  await expect(page.getByText("Row added")).toBeVisible();
  await expect(cell(page, "new@example.com")).toBeVisible();
});

test("undoes an own edit, and refuses to undo over another member's change", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  await open(page);
  const save = async (age: string) => {
    await openRowPanel(page);
    await page.getByLabel("age", { exact: true }).fill(age);
    await page.getByTestId("row-save").click();
    await expect(page.getByTestId("row-panel")).toHaveCount(0);
  };
  await save("37");
  await page.getByRole("button", { name: "Undo" }).last().click();
  await expect(page.getByText("Change undone")).toBeVisible();
  await expect(cell(page, "36")).toBeVisible();

  await save("38");
  await another(request, "write", {
    connectionId: CONN,
    workspaceId: WS,
    table: "users",
    match: { id: "1" },
    set: { age: 50 },
    notify: false,
  });
  await page.getByRole("button", { name: "Undo" }).last().click();
  await expect(page.getByText(/was not undone: age/)).toBeVisible();
});

test("a second page reads the rows again when another member writes", async ({
  page,
  context,
  request,
  signedIn,
}) => {
  void signedIn;
  await open(page);
  const second = await context.newPage();
  await second.goto(gridPath("users"));
  await expect(grid(second)).toBeVisible();
  await socketsOpen(request, 2);
  await another(request, "write", {
    connectionId: CONN,
    workspaceId: WS,
    table: "users",
    match: { id: "1" },
    set: { email: "ada@elsewhere.dev" },
  });
  await expect(cell(second, "ada@elsewhere.dev")).toBeVisible();
  await expect(cell(page, "ada@elsewhere.dev")).toBeVisible();
});

test("deletes a row through its preview, from the right-click menu", async ({ page, signedIn }) => {
  void signedIn;
  await open(page);
  await cell(page, "grace@example.com").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete row…" }).click();
  await expect(page.getByTestId("delete-row-preview")).toContainText("grace@example.com");
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete row" }).click();
  await expect(page.getByText("Row deleted")).toBeVisible();
  await expect(page.getByRole("gridcell", { name: "grace@example.com" })).toHaveCount(0);
});

test("bulk edits and bulk deletes rows of a composite key", async ({ page, signedIn }) => {
  void signedIn;
  await open(page, "line_items");
  await page.getByRole("checkbox", { name: "Select row 1", exact: true }).check();
  await page.getByRole("checkbox", { name: "Select row 2", exact: true }).check();
  await page.getByTestId("bulk-edit-open").click();
  await page.getByTestId("bulk-add-column").click();
  await page.getByRole("option", { name: /^qty/ }).click();
  await page.getByLabel("qty", { exact: true }).fill("5");
  await page.getByTestId("bulk-preview-button").click();
  await expect(page.getByTestId("bulk-summary")).toContainText("2 would change");
  await page.getByTestId("bulk-confirm").click();
  await expect(page.getByTestId("bulk-result")).toContainText("Rows changed: 2");
  await page.getByTestId("bulk-result").getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("gridcell", { name: "5", exact: true })).toHaveCount(2);

  await page.getByRole("checkbox", { name: "Select row 1", exact: true }).check();
  await page.getByTestId("bulk-delete-open").click();
  await expect(page.getByTestId("bulk-delete-count")).toContainText("1 of the 1 selected");
  await page.getByRole("button", { name: "Delete rows" }).click();
  await expect(page.getByText("Rows deleted: 1")).toBeVisible();
});

test("masks a column and unmasks one as an owner", async ({ page, signedIn }) => {
  void signedIn;
  await open(page);
  await page.getByRole("columnheader", { name: /^age/ }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Mask values" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Mask values" }).click();
  await expect(page.getByText("Values of age are masked.")).toBeVisible();
  await expect(cell(page, "36")).toHaveCount(0);

  await page.getByRole("columnheader", { name: /^ssn/ }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Unmask values" }).click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("textbox").fill("ssn");
  await dialog.getByRole("button", { name: "Unmask values" }).click();
  await expect(cell(page, "111-11-1111")).toBeVisible();
});

test("is read-only for a viewer, on a read-only connection and with unverified access", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  const viewerConn = "77777777-0000-4000-8000-0000000000f1";
  await request.post(`${MOCK}/__mock/connections/add`, {
    data: { ...readWriteConnection, id: viewerConn, workspace_id: workspaces.viewer.id },
  });
  await page.goto(gridPath("users", viewerConn, workspaces.viewer.id));
  await expect(page.getByTestId("grid-blocker")).toBeVisible();
  await expect(page.getByTestId("new-row")).toHaveCount(0);

  await page.goto(gridPath("users", readOnlyConnection.id));
  await expect(page.getByTestId("grid-blocker")).toBeVisible();
  await expect(page.getByTestId("new-row")).toHaveCount(0);

  await request.post(`${MOCK}/__mock/connections/${CONN}/patch`, {
    data: { capabilities: unverifiedConnection.capabilities },
  });
  await page.goto(gridPath("users"));
  await expect(page.getByTestId("grid-blocker")).toBeVisible();
  await expect(page.getByTestId("new-row")).toHaveCount(0);
});

test("stops a guest's print shortcut and keeps the rows off paper", async ({ page }) => {
  await page.goto("/share/share-token-open");
  await page.getByRole("button", { name: "Open shared workspace" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${WS}$`));
  await page.goto(gridPath("users"));
  await expect(grid(page)).toBeVisible();
  await expect(page.getByTestId("export-menu")).toHaveCount(0);
  await page.evaluate(() => {
    window.addEventListener(
      "keydown",
      (event) => ((window as unknown as { blocked: boolean }).blocked = event.defaultPrevented),
      { capture: true }
    );
  });
  await page.keyboard.press("ControlOrMeta+p");
  expect(await page.evaluate(() => (window as unknown as { blocked: boolean }).blocked)).toBe(true);
  await page.emulateMedia({ media: "print" });
  await expect(grid(page)).toBeHidden();
  await expect(page.getByTestId("guest-print-notice")).toBeVisible();
});

for (const width of [390, 900, 1440]) {
  test(`fits ${width} px with axe clean, and opens a row where it fits`, async ({
    page,
    signedIn,
  }) => {
    void signedIn;
    await page.setViewportSize({ width, height: 900 });
    await open(page);
    await expectAxeClean(page);
    await expectNoSidewaysScroll(page);
    // Every control is in the tab order or the grid's own keys: the grid takes focus from Tab.
    await page.getByRole("gridcell", { name: "ada@example.com", exact: true }).click();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("mark-mine")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("mark-mine")).toHaveCount(0);

    await page.getByTestId("new-row").click();
    const panel = page.getByTestId("row-panel");
    await expect(panel).toBeVisible();
    if (width === 390) {
      // On a phone the panel is a bottom sheet over the page.
      await expect(page.locator('[data-slot="sheet-content"][data-side="bottom"]')).toBeVisible();
    }
    await expectAxeClean(page);
  });
}

test("keeps the header of an empty table and of a filter that matches nothing", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  const shots = process.env.SCHEMA_SHOTS;
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/w/${WS}/c/${CONN}/tables/sales/invoices`);
    await expect(page.getByText("This table has no rows")).toBeVisible();
    await expect(grid(page).getByRole("columnheader", { name: /amount/ })).toBeVisible();
    await expectAxeClean(page);
    await expectNoSidewaysScroll(page);
    if (shots) await page.screenshot({ path: `${shots}/empty-table-${width}.png` });

    await open(page);
    await page.getByRole("button", { name: "Add filter" }).click();
    await page.getByLabel("Column", { exact: true }).click();
    await page.getByRole("option", { name: "email", exact: true }).click();
    await page.getByLabel("Value", { exact: true }).fill("nobody@example.com");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByText("No rows match")).toBeVisible();
    await expect(
      grid(page)
        .getByRole("columnheader", { name: /^email/ })
        .first()
    ).toBeVisible();
    await expectAxeClean(page);
    if (shots) await page.screenshot({ path: `${shots}/no-match-${width}.png` });
    await page.getByRole("button", { name: "Clear filters" }).first().click();
    await expect(cell(page, "ada@example.com")).toBeVisible();
  }
});
