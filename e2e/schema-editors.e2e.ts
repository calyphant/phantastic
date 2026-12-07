import { readOnlyConnection, readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import type { Page } from "@playwright/test";
import { expectAxeClean } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

// Phase 5 tasks 40 to 44 and 86: the column editors through the schema-change flow.

const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;
const users = `/w/${WS}/c/${CONN}/schema/public/tables/users`;
const SHOTS = process.env.SCHEMA_SHOTS;
const MOCK = "http://localhost:4174";

/** Fill the typed confirmation; the dialog clears its field each time it opens. */
async function typeToConfirm(page: Page, target: string) {
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await expect(async () => {
    await dialog.getByRole("textbox", { name: `Type ${target} to confirm` }).fill(target);
    await expect(dialog.getByText("That matches.")).toBeVisible({ timeout: 1000 });
  }).toPass();
  await dialog.getByRole("button", { name: "Confirm change" }).click();
}

test.beforeEach(async ({ request }) => resetMock(request));

test("adds a column: preview, apply, and the table shows it", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(users);
  await page.getByTestId("add-column").click();
  const panel = page.getByRole("complementary");
  await panel.getByLabel("Column name").fill("last_seen_at");
  await panel.getByRole("combobox", { name: "Type" }).click();
  await page.getByRole("option", { name: "timestamptz", exact: true }).click();
  await panel.getByRole("button", { name: "Preview change" }).click();
  await expect(panel).toContainText("ADD COLUMN last_seen_at timestamptz");
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/9-add-column-preview.png`, fullPage: true });
  await panel.getByRole("button", { name: "Apply now" }).click();
  await expect(panel).toContainText("Change applied");
  await expect(page.getByTestId("columns-table")).toContainText("last_seen_at");
});

test("drops a column only after the typed confirmation", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(users);
  await page.getByTestId("column-actions-age").click();
  await page.getByRole("menuitem", { name: "Drop" }).click();
  const panel = page.getByRole("complementary");
  await panel.getByRole("button", { name: "Preview change" }).click();
  await expect(panel).toContainText("DROP COLUMN age");
  await panel.getByRole("button", { name: "Apply now" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  // The dialog clears its field each time it opens, so fill until the text is seen to match.
  await expect(async () => {
    await dialog
      .getByRole("textbox", { name: /^Type public\.users\.age/ })
      .fill("public.users.age");
    await expect(dialog.getByText("That matches.")).toBeVisible({ timeout: 1000 });
  }).toPass();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/10-drop-confirm.png`, fullPage: true });
  await dialog.getByRole("button", { name: "Confirm change" }).click();
  await expect(panel).toContainText("Change applied");
  await expect(page.getByTestId("columns-table").getByText("age", { exact: true })).toHaveCount(0);
});

test("renames a column, sending only the changed field", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(users);
  await page.getByTestId("column-actions-score").click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  const panel = page.getByRole("complementary");
  await expect(panel.getByTestId("nothing-changed")).toBeVisible();
  await panel.getByLabel("New name").fill("rating");
  await panel.getByRole("button", { name: "Preview change" }).click();
  // The mock writes one statement per field the body carries, so the preview shows what was sent.
  await expect(panel).toContainText("RENAME COLUMN score TO rating");
  await expect(panel).not.toContainText("ALTER COLUMN score TYPE");
  await expect(panel).not.toContainText("NOT NULL");
  await panel.getByRole("button", { name: "Apply now" }).click();
  await expect(page.getByTestId("columns-table")).toContainText("rating");
});

test("offers no column editors on an extension's table, but keeps the comment", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`/w/${WS}/c/${CONN}/schema/public/tables/spatial_ref_sys`);
  await expect(page.getByTestId("add-column")).toHaveCount(0);
  await page.getByTestId("column-actions-srid").click();
  await expect(page.getByRole("menuitem", { name: "Comment" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Drop" })).toHaveCount(0);
});

test("adds an index built without locking writes, and offers no vector method without pgvector", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`/w/${WS}/c/${CONN}/schema/public/tables/orders?tab=indexes`);
  await page.getByTestId("add-index").click();
  const panel = page.getByRole("complementary");
  await panel.getByLabel("total", { exact: true }).check();
  await panel.getByTestId("index-method").click();
  await expect(page.getByRole("option", { name: /^hnsw/ })).toHaveAttribute("data-disabled", "");
  await page.getByRole("option", { name: /^brin/ }).click();
  await panel.getByLabel("Build without locking writes").check();
  await panel.getByRole("button", { name: "Preview change" }).click();
  await expect(panel).toContainText("CREATE INDEX CONCURRENTLY orders_total_idx");
  await expect(panel).toContainText("USING brin (total)");
  await panel.getByRole("button", { name: "Apply now" }).click();
  await expect(page.getByTestId("indexes-table")).toContainText("orders_total_idx");
});

test("drops an index with its options in the body", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`/w/${WS}/c/${CONN}/schema/public/tables/orders?tab=indexes`);
  await page.getByTestId("index-actions-orders_open_idx").click();
  await page.getByRole("menuitem", { name: "Drop" }).click();
  const panel = page.getByRole("complementary");
  await panel.getByRole("button", { name: "Preview change" }).click();
  await expect(panel).toContainText("queries that used this index may slow down");
  await panel.getByRole("button", { name: "Apply now" }).click();
  await expect(page.getByTestId("indexes-table")).not.toContainText("orders_open_idx");
});

test("adds a check of one column, one operator and one value", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`${users}?tab=constraints`);
  await expect(page.getByTestId("constraints-list")).toContainText("users_pkey");
  await page.getByTestId("add-constraint").click();
  const panel = page.getByRole("complementary");
  await expect(panel.getByLabel("Primary key")).toHaveCount(0);
  await panel.getByLabel("Check").check();
  await panel.getByLabel("Column", { exact: true }).click();
  await page.getByRole("option", { name: "score", exact: true }).click();
  await panel.getByLabel("Value").fill("0");
  await panel.getByRole("button", { name: "Preview change" }).click();
  await expect(panel).toContainText("CHECK ((score >= 0))");
  await panel.getByRole("button", { name: "Apply now" }).click();
  await expect(page.getByTestId("constraints-list")).toContainText("users_score_check");
});

test("changes a foreign key's actions after the typed confirmation", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`/w/${WS}/c/${CONN}/schema/public/tables/orders?tab=relationships`);
  await page.getByTestId("fk-actions-orders_user_fk").click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  const panel = page.getByRole("complementary");
  await panel.getByLabel("When the referenced row is deleted").click();
  await page.getByRole("option", { name: "RESTRICT" }).click();
  await panel.getByRole("button", { name: "Preview change" }).click();
  await expect(panel).toContainText("drops and recreates the key");
  await panel.getByRole("button", { name: "Apply now" }).click();
  const dialog = page.getByRole("alertdialog");
  // The dialog clears its field each time it opens, so fill until the text is seen to match.
  await expect(async () => {
    await dialog.getByRole("textbox", { name: /^Type / }).fill("public.orders.orders_user_fk");
    await expect(dialog.getByText("That matches.")).toBeVisible({ timeout: 1000 });
  }).toPass();
  await dialog.getByRole("button", { name: "Confirm change" }).click();
  await expect(page.getByTestId("outgoing-keys")).toContainText("RESTRICT");
});

test("offers only review or save for later for an RLS change, as the policy holds it", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`/w/${WS}/c/${CONN}/schema/public/tables/orders?tab=security`);
  await page.getByTestId("rls-enable").click();
  const panel = page.getByRole("complementary");
  await panel.getByRole("button", { name: "Preview change" }).click();
  await expect(panel).toContainText("ENABLE ROW LEVEL SECURITY");
  await expect(panel.getByRole("radio", { name: /Apply now/ })).toHaveCount(0);
  await panel.getByRole("radio", { name: /Send for review/ }).check();
  await panel.getByRole("button", { name: "Send for review" }).click();
  await expect(panel).toContainText("It is waiting for review.");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/11-rls-review.png`, fullPage: true });
});

test("renames a table and moves to its new address", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`/w/${WS}/c/${CONN}/schema/public/tables/employees`);
  await page.getByTestId("table-actions").click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  const panel = page.getByRole("complementary");
  await panel.getByLabel("New name").fill("staff");
  await panel.getByRole("button", { name: "Preview change" }).click();
  await panel.getByRole("button", { name: "Apply now" }).click();
  await page.waitForURL(`**/schema/public/tables/staff`);
  await expect(page.getByTestId("table-header")).toContainText("staff");
});

test("drops a table after naming the keys that refer to it", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(users);
  await page.getByTestId("table-actions").click();
  await page.getByRole("menuitem", { name: "Drop" }).click();
  const panel = page.getByRole("complementary");
  await expect(panel.getByTestId("drop-table-incoming")).toContainText("orders_user_fk");
  await panel.getByRole("button", { name: "Preview change" }).click();
  await panel.getByRole("button", { name: "Apply now" }).click();
  const dialog = page.getByRole("alertdialog");
  // The dialog clears its field each time it opens, so fill until the text is seen to match.
  await expect(async () => {
    await dialog.getByRole("textbox", { name: /^Type / }).fill("public.users");
    await expect(dialog.getByText("That matches.")).toBeVisible({ timeout: 1000 });
  }).toPass();
  await dialog.getByRole("button", { name: "Confirm change" }).click();
  await page.waitForURL(`**/w/${WS}/c/${CONN}/schema/public`);
  await expect(page.getByRole("grid", { name: "Tables and views in public" })).not.toContainText(
    "People who can sign in."
  );
});

test("creates a trigger, refusing TRUNCATE for each row before preview", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`/w/${WS}/c/${CONN}/schema/public/tables/audit_log?tab=triggers`);
  await page.getByTestId("add-trigger").click();
  const panel = page.getByRole("complementary");
  await panel.getByLabel("Trigger name").fill("audit_log_truncate");
  await panel.getByRole("combobox", { name: "Function" }).click();
  await page.getByRole("option", { name: /^public\.notify_audit/ }).click();
  await panel.getByLabel("UPDATE", { exact: true }).uncheck();
  await panel.getByLabel("TRUNCATE", { exact: true }).check();
  await expect(panel.getByTestId("trigger-problem-level")).toContainText("once per statement");
  await panel.getByLabel("Statement").check();
  await expect(panel.getByTestId("trigger-problem-level")).toHaveCount(0);
  await panel.getByRole("button", { name: "Preview change" }).click();
  await expect(panel).toContainText("BEFORE TRUNCATE");
  await panel.getByRole("button", { name: "Apply now" }).click();
  await expect(page.getByTestId("triggers-list")).toContainText("audit_log_truncate");
});

test("disables a trigger, shown with its risk", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`/w/${WS}/c/${CONN}/schema/public/tables/audit_log?tab=triggers`);
  await page.getByTestId("trigger-actions-audit_log_touch").click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  const panel = page.getByRole("complementary");
  await panel.getByRole("radio", { name: "Disabled" }).check();
  await panel.getByRole("button", { name: "Preview change" }).click();
  await expect(panel).toContainText("DISABLE TRIGGER audit_log_touch");
  await expect(panel).toContainText("the trigger stops running");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/12-trigger-disable.png`, fullPage: true });
  await panel.getByRole("button", { name: "Apply now" }).click();
  await expect(panel).toContainText("Change applied");
});

test("grants to a role picked from the list, warning about the data API", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`/w/${WS}/c/${CONN}/schema/public/tables/orders?tab=security`);
  await page.getByTestId("grant-add").click();
  const panel = page.getByRole("complementary");
  await panel.getByRole("combobox", { name: "Role" }).click();
  await expect(page.getByRole("option", { name: /^app_owner/ })).toContainText(
    "This connection's role"
  );
  await page.getByRole("option", { name: /^reporting/ }).click();
  await panel.getByRole("button", { name: "Preview change" }).click();
  await expect(panel).toContainText("GRANT SELECT ON public.orders TO reporting");
  await panel.getByRole("button", { name: "Apply now" }).click();
  await expect(page.getByTestId("grants-table")).toContainText("reporting");

  await page.getByTestId("grant-add").click();
  await panel.getByRole("combobox", { name: "Role" }).click();
  await page.getByRole("option", { name: /^authenticated/ }).click();
  await expect(panel.getByTestId("data-api-warning")).toContainText("public data API");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/13-grant-data-api.png`, fullPage: true });
});

test("revokes MAINTAIN from a listed grant", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`${users}?tab=security`);
  await page.getByTestId("revoke-reporting-MAINTAIN").click();
  const panel = page.getByRole("complementary");
  await panel.getByRole("button", { name: "Preview change" }).click();
  await expect(panel).toContainText("REVOKE MAINTAIN ON public.users FROM reporting");
  await panel.getByRole("button", { name: "Apply now" }).click();
  await expect(page.getByTestId("grants-table")).not.toContainText("MAINTAIN");
});

test("shows a bigint sequence's maximum exactly, and changes only what changed", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`/w/${WS}/c/${CONN}/schema/public/sequences`);
  await expect(page.getByTestId("sequences-table")).toContainText("9,223,372,036,854,775,807");
  await page.getByTestId("sequence-actions-invoice_no_seq").click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  const panel = page.getByRole("complementary");
  await panel.getByLabel("Increment").fill("0");
  await expect(panel.getByTestId("increment-zero")).toBeVisible();
  await panel.getByLabel("Increment").fill("25");
  await panel.getByRole("button", { name: "Preview change" }).click();
  await expect(panel).toContainText("ALTER SEQUENCE public.invoice_no_seq INCREMENT BY 25;");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/14-sequences.png`, fullPage: true });
  await panel.getByRole("button", { name: "Apply now" }).click();
  await expect(panel).toContainText("Change applied");
});

test("lists every kind of type, and adds an enum value after another", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`/w/${WS}/c/${CONN}/schema/public/types`);
  await expect(page.getByTestId("type-positive_int")).toContainText("CHECK ((VALUE > 0))");
  await expect(page.getByTestId("type-point2")).toContainText("double precision");
  await expect(page.getByTestId("type-citext")).toContainText("Owned by the extension citext");
  await expect(page.getByTestId("enum-actions-citext")).toHaveCount(0);
  await page.getByTestId("enum-actions-order_status").click();
  await expect(page.getByRole("menuitem", { name: /Drop a value/ })).toHaveAttribute(
    "data-disabled",
    ""
  );
  await page.getByRole("menuitem", { name: "Add a value to order_status" }).click();
  const panel = page.getByRole("complementary");
  await panel.getByLabel("Value", { exact: true }).fill("refunded");
  await panel.getByLabel("Position").click();
  await page.getByRole("option", { name: "After" }).click();
  // The anchor is named by its position, apart from the new value's own field.
  await panel.getByRole("combobox", { name: "After", exact: true }).click();
  await page.getByRole("option", { name: "paid" }).click();
  await panel.getByRole("button", { name: "Preview change" }).click();
  await expect(panel).toContainText("ADD VALUE 'refunded' AFTER 'paid'");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/15-types.png`, fullPage: true });
  await panel.getByRole("button", { name: "Apply now" }).click();
  await expect(page.getByTestId("type-order_status").getByTestId("enum-values")).toContainText(
    "refunded"
  );
});

test("shows the access matrix with each exposure level and Unknown cells", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`/w/${WS}/c/${CONN}/schema/public`);
  await page.getByTestId("view-access").click();
  await page.waitForURL(`**/schema/public?view=access`);
  const matrix = page.getByTestId("access-matrix");
  await expect(matrix).toContainText("anon can read every row: RLS is off.");
  await expect(page.getByTestId("access-summary")).toContainText("Critical");
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/16-access.png`, fullPage: true });
  await matrix.getByRole("link", { name: "orders" }).click();
  await page.waitForURL(`**/schema/public/tables/orders?tab=security`);
});

test("builds a policy visually, holding the preview until the command's rule is met", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`/w/${WS}/c/${CONN}/schema/public/tables/orders?tab=security`);
  await page.getByTestId("policy-add").click();
  const panel = page.getByRole("complementary");
  await panel.getByLabel("Policy name").fill("orders_own");
  const preview = panel.getByRole("button", { name: "Preview change" });
  // SELECT needs a Using condition, so the preview waits for one.
  await expect(panel.getByTestId("policy-problem")).toContainText("needs a Using condition");
  await expect(preview).toBeDisabled();
  await panel.getByTestId("policy-add-using").click();
  await panel.getByRole("combobox", { name: "Left value: column" }).click();
  await page.getByRole("option", { name: "user_id" }).click();
  await expect(panel.getByTestId("policy-reading-using")).toHaveText(
    "user_id equals the signed-in user"
  );
  // Join with an OR group, then take the new condition back out.
  await panel.getByTestId("policy-join-OR-using").click();
  await expect(panel.getByTestId("policy-group-using")).toBeVisible();
  await panel.getByTestId("policy-remove-using.right").click();
  await expect(panel.getByTestId("policy-group-using")).toHaveCount(0);
  await expect(preview).toBeEnabled();
  await preview.click();
  await expect(panel).toContainText("CREATE POLICY orders_own ON public.orders");
  await expect(panel).toContainText("USING (user_id = auth.uid())");
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/13-policy-builder.png`, fullPage: true });
  await panel.getByRole("radio", { name: /Send for review/ }).check();
  await panel.getByRole("button", { name: "Send for review" }).click();
  await expect(panel).toContainText("It is waiting for review.");
});

test("edits a visual policy with command and mode locked, and drops one", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`${users}?tab=security`);
  await page.getByTestId("policy-edit-own_rows").click();
  const panel = page.getByRole("complementary");
  await expect(panel.getByTestId("policy-command")).toHaveCount(0);
  await expect(panel.getByTestId("policy-reading-using")).toHaveText(
    "id equals the signed-in user"
  );
  await panel.getByLabel("Policy name").fill("own_rows_only");
  await panel.getByRole("button", { name: "Preview change" }).click();
  await expect(panel).toContainText("RENAME TO own_rows_only");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/14-policy-edit.png`, fullPage: true });
  await page.getByRole("button", { name: "Close panel" }).click();

  // A policy written in SQL can be dropped, not edited.
  await expect(page.getByTestId("policy-edit-admins_all")).toHaveCount(0);
  await page.getByTestId("policy-drop-admins_all").click();
  await page.getByRole("complementary").getByRole("button", { name: "Preview change" }).click();
  await expect(page.getByRole("complementary")).toContainText("DROP POLICY admins_all");
});

test("creates a table with a foreign key in one request and opens its page", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`/w/${WS}/c/${CONN}/schema/public`);
  await page.getByTestId("new-table").click();
  const panel = page.getByRole("complementary");
  const preview = panel.getByRole("button", { name: "Preview change" });
  await expect(preview).toBeDisabled();
  await panel.getByLabel("Table name").fill("projects");
  await panel.getByTestId("new-table-add-column").click();
  await panel.getByLabel("Column name").nth(1).fill("owner_id");
  await panel.getByRole("button", { name: "Add foreign key" }).click();
  const fk = panel.getByTestId("new-table-fk");
  await fk.getByLabel("Constraint name").fill("projects_owner_fk");
  await fk.getByLabel("Referenced table").click();
  await page.getByRole("option", { name: "users", exact: true }).click();
  await fk.getByLabel("Column", { exact: true }).click();
  await page.getByRole("option", { name: "owner_id" }).click();
  await fk.getByLabel("Refers to").click();
  await page.getByRole("option", { name: "id", exact: true }).click();
  await expect(panel.getByTestId("new-table-problems")).toHaveCount(0);
  await preview.click();
  await expect(panel).toContainText(
    "CREATE TABLE public.projects (id uuid NOT NULL DEFAULT auto_uuid"
  );
  await expect(panel).toContainText(
    "ADD CONSTRAINT projects_owner_fk FOREIGN KEY (owner_id) REFERENCES public.users (id)"
  );
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/15-new-table.png`, fullPage: true });
  await panel.getByRole("button", { name: "Apply now" }).click();
  await page.waitForURL(`**/w/${WS}/c/${CONN}/schema/public/tables/projects`);
  await expect(page.getByTestId("columns-table")).toContainText("owner_id");
});

test("a new table with row-level security and a policy goes to review", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`/w/${WS}/c/${CONN}/tables?schema=public`);
  await page.getByTestId("new-table").click();
  const panel = page.getByRole("complementary");
  await panel.getByLabel("Table name").fill("notes");
  await panel.getByLabel("Turn on row-level security").check();
  await panel.getByTestId("new-table-add-policy").click();
  await panel.getByLabel("Policy name").fill("notes_own");
  await expect(panel.getByRole("button", { name: "Preview change" })).toBeDisabled();
  await panel.getByTestId("policy-add-using").click();
  await panel.getByRole("button", { name: "Preview change" }).click();
  await expect(panel).toContainText("ENABLE ROW LEVEL SECURITY");
  await expect(panel).toContainText("CREATE POLICY notes_own ON public.notes FOR SELECT");
  await expect(panel.getByRole("radio", { name: /Apply now/ })).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/16-new-table-rls.png`, fullPage: true });
  await panel.getByRole("radio", { name: /Send for review/ }).check();
  await panel.getByRole("button", { name: "Send for review" }).click();
  await expect(panel).toContainText("It is waiting for review.");
});

test("builds an index in the background, answered as being applied", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`/w/${WS}/c/${CONN}/schema/public/tables/orders?tab=indexes`);
  await page.getByTestId("add-index").click();
  const panel = page.getByRole("complementary");
  await panel.getByLabel("total", { exact: true }).check();
  await panel.getByRole("button", { name: "Preview change" }).click();
  await panel.getByRole("radio", { name: /Apply in the background/ }).check();
  await panel.getByRole("button", { name: "Apply in the background" }).click();
  await expect(panel).toContainText("It is being applied now.");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/20-index-background.png`, fullPage: true });
  await expect(page.getByTestId("indexes-table")).toContainText("orders_total_idx");
});

test("adds a foreign key into another schema", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`/w/${WS}/c/${CONN}/schema/public/tables/orders?tab=relationships`);
  await page.getByTestId("add-foreign-key").click();
  const panel = page.getByRole("complementary");
  const pick = async (label: string, option: string) => {
    await panel.getByLabel(label, { exact: true }).click();
    await page.getByRole("option", { name: option, exact: true }).click();
  };
  await pick("Referenced schema", "sales");
  await pick("Referenced table", "invoices");
  await pick("Column", "id");
  await pick("Refers to", "id");
  await panel.getByRole("button", { name: "Preview change" }).click();
  await expect(panel).toContainText("REFERENCES sales.invoices (id)");
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/21-fk-add.png`, fullPage: true });
  await panel.getByRole("button", { name: "Apply now" }).click();
  await expect(panel).toContainText("Change applied");
  await expect(page.getByTestId("outgoing-keys")).toContainText("orders_id_fkey");
});

test("drops a trigger only after its typed confirmation", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`/w/${WS}/c/${CONN}/schema/public/tables/audit_log?tab=triggers`);
  await page.getByTestId("trigger-actions-audit_log_notify").click();
  await page.getByRole("menuitem", { name: "Drop" }).click();
  const panel = page.getByRole("complementary");
  await panel.getByRole("button", { name: "Preview change" }).click();
  await expect(panel).toContainText("DROP TRIGGER audit_log_notify");
  await panel.getByRole("button", { name: "Apply now" }).click();
  await typeToConfirm(page, "public.audit_log.audit_log_notify");
  await expect(panel).toContainText("Change applied");
  await expect(page.getByTestId("trigger-actions-audit_log_notify")).toHaveCount(0);
});

test("holds turning RLS off for review, as a security decrease always is", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`/w/${WS}/c/${CONN}/schema/public/tables/users?tab=security`);
  await page.getByTestId("rls-disable").click();
  const panel = page.getByRole("complementary");
  await panel.getByRole("button", { name: "Preview change" }).click();
  await expect(panel).toContainText("DISABLE ROW LEVEL SECURITY");
  await expect(panel).toContainText("lowers who is held to the table's policies");
  await expect(panel.getByRole("radio", { name: /Apply now/ })).toHaveCount(0);
  await expect(panel.getByRole("radio", { name: /Send for review/ })).toBeChecked();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/22-rls-off-review.png`, fullPage: true });
  await panel.getByRole("button", { name: "Send for review" }).click();
  await expect(panel).toContainText("It is waiting for review.");
});

test("creates a table with every part in one request", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`/w/${WS}/c/${CONN}/schema/public`);
  await page.getByTestId("new-table").click();
  const panel = page.getByRole("complementary");
  await panel.getByLabel("Table name").fill("projects");
  await panel.getByTestId("new-table-add-column").click();
  await panel.getByLabel("Column name").nth(1).fill("owner_id");
  const second = panel.getByTestId("new-table-column").nth(1);
  await second.getByRole("combobox", { name: "Type" }).click();
  await page.getByPlaceholder("Search").fill("bigint");
  await page.getByRole("listbox").getByRole("option", { name: "bigint", exact: true }).click();

  await panel.getByRole("button", { name: "Add foreign key" }).click();
  const fk = panel.getByTestId("new-table-fk");
  await fk.getByLabel("Constraint name").fill("projects_owner_fk");
  await fk.getByLabel("Referenced table").click();
  await page.getByRole("option", { name: "users", exact: true }).click();
  await fk.getByLabel("Column", { exact: true }).click();
  await page.getByRole("option", { name: "owner_id" }).click();
  await fk.getByLabel("Refers to").click();
  await page.getByRole("option", { name: "id", exact: true }).click();

  await panel.getByRole("button", { name: "Add index" }).click();
  const index = panel.getByTestId("new-table-index");
  await index.getByLabel("Index name").fill("projects_owner_idx");
  await index.getByLabel("owner_id", { exact: true }).check();

  await panel.getByRole("button", { name: "Add unique constraint" }).click();
  const unique = panel.getByTestId("new-table-unique");
  await unique.getByRole("textbox").fill("projects_owner_key");
  await unique.getByLabel("owner_id", { exact: true }).check();

  await panel.getByRole("button", { name: "Add check constraint" }).click();
  const check = panel.getByTestId("new-table-check");
  await check.getByRole("textbox").first().fill("projects_owner_positive");
  await check.getByLabel("Column", { exact: true }).click();
  await page.getByRole("option", { name: "owner_id", exact: true }).click();
  await check.getByLabel("Value").fill("0");

  await expect(panel.getByTestId("new-table-problems")).toHaveCount(0);
  await panel.getByRole("button", { name: "Preview change" }).click();
  await expect(panel).toContainText("CREATE TABLE public.projects");
  await expect(panel).toContainText("projects_owner_fk");
  await expect(panel).toContainText("projects_owner_idx");
  await expect(panel).toContainText("projects_owner_key");
  await expect(panel).toContainText("projects_owner_positive");
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/23-new-table-all.png`, fullPage: true });
  await panel.getByRole("button", { name: "Apply now" }).click();
  await page.waitForURL(`**/w/${WS}/c/${CONN}/schema/public/tables/projects`);
  await page.getByRole("tab", { name: "Indexes" }).click();
  await expect(page.getByTestId("indexes-table")).toContainText("projects_owner_idx");
});

test("previews again when the schema changed since the preview", async ({
  page,
  context,
  signedIn,
}) => {
  void signedIn;
  await page.goto(users);
  await page.getByTestId("add-column").click();
  const panel = page.getByRole("complementary");
  await panel.getByLabel("Column name").fill("nickname");
  await panel.getByRole("combobox", { name: "Type" }).click();
  await page.getByRole("option", { name: "text", exact: true }).click();
  await panel.getByRole("button", { name: "Preview change" }).click();
  await expect(panel).toContainText("ADD COLUMN nickname text");

  // Someone else changes the schema in another tab, moving the epoch on.
  const other = await context.newPage();
  await other.goto(`/w/${WS}/c/${CONN}/schema/public/tables/orders?tab=indexes`);
  await other.getByTestId("add-index").click();
  const otherPanel = other.getByRole("complementary");
  await otherPanel.getByLabel("total", { exact: true }).check();
  await otherPanel.getByRole("button", { name: "Preview change" }).click();
  await otherPanel.getByRole("button", { name: "Apply now" }).click();
  await expect(otherPanel).toContainText("Change applied");
  await other.close();

  await panel.getByRole("button", { name: "Apply now" }).click();
  // The flow previews again by itself; the notice stays up with the new preview, so the person
  // knows their Apply did nothing, instead of flashing while the re-preview runs.
  const replaced = panel.locator('[data-slot="schema-change-replaced"]');
  await expect(replaced).toContainText("The schema changed since this preview");
  await expect(replaced).toContainText("Your change was not applied");
  await expect(panel.getByRole("button", { name: "Apply now" })).toBeVisible();
  await expect(replaced).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/24-stale.png`, fullPage: true });
  await expect(panel).toContainText("ADD COLUMN nickname text");
  await panel.getByRole("button", { name: "Apply now" }).click();
  await expect(panel).toContainText("Change applied");
  await expect(replaced).toHaveCount(0);
  await expect(page.getByTestId("columns-table")).toContainText("nickname");
});

test("keeps a viewer, a guest and a read-only connection from changing the schema", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  const viewerConn = "77777777-0000-4000-8000-0000000000f3";
  await request.post(`${MOCK}/__mock/connections/add`, {
    data: { ...readWriteConnection, id: viewerConn, workspace_id: workspaces.viewer.id },
  });
  await page.goto(`/w/${workspaces.viewer.id}/c/${viewerConn}/schema/public/tables/users`);
  await expect(page.getByTestId("columns-table")).toBeVisible();
  await expect(page.getByTestId("add-column")).toHaveCount(0);
  await expect(page.getByTestId("column-actions-age")).toHaveCount(0);
  await page.goto(`/w/${workspaces.viewer.id}/c/${viewerConn}/schema/public`);
  await expect(page.getByTestId("new-table")).toHaveCount(0);

  // A read-only connection previews and saves for later; it never applies.
  await page.goto(`/w/${WS}/c/${readOnlyConnection.id}/schema/public/tables/users`);
  await page.getByTestId("add-column").click();
  const panel = page.getByRole("complementary");
  await panel.getByLabel("Column name").fill("note");
  await panel.getByRole("combobox", { name: "Type" }).click();
  await page.getByRole("option", { name: "text", exact: true }).click();
  await panel.getByRole("button", { name: "Preview change" }).click();
  await expect(panel.getByRole("radio", { name: /Apply now/ })).toHaveCount(0);
  await expect(panel.getByRole("radio", { name: /Save for later/ })).toBeChecked();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/25-read-only.png`, fullPage: true });
  await panel.getByRole("button", { name: "Save for later" }).click();
  await expect(panel).toContainText("Saved as migration");
  await page.context().clearCookies();

  await page.goto("/share/share-token-open");
  await page.getByRole("button", { name: "Open shared workspace" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${WS}$`));
  await page.goto(users);
  await expect(page.getByTestId("columns-table")).toBeVisible();
  await expect(page.getByTestId("add-column")).toHaveCount(0);
  await expect(page.getByTestId("table-actions")).toHaveCount(0);
});
