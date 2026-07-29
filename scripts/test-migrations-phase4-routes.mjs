import { existsSync, readFileSync } from "node:fs";

const timeline =
  "src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/+page.svelte";
const detail =
  "src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/[migrationId]/+page.svelte";
const tableOverview =
  "src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/schema/overview/+page.svelte";
const pendingBanners = "src/lib/components/PendingChangeBanners.svelte";
for (const file of [timeline, detail, tableOverview, pendingBanners]) {
  if (!existsSync(file)) throw new Error(`${file} is missing`);
}
const timelineText = readFileSync(timeline, "utf8");
const detailText = readFileSync(detail, "utf8");
const tableText = readFileSync(tableOverview, "utf8");
const bannerText = readFileSync(pendingBanners, "utf8");
const timelineNeedles = [
  "createMigrationTimelineState",
  "createMigrationDetailState",
  "createMigrationApplyFlowState",
  "MigrationSaveChangeModal",
  "MigrationValidationPanel",
  "MigrationSeriesSelector",
  "MigrationConfirmModals",
  'openConfirm("apply-all")',
  "api.engine.migrations.resolve",
  "Read-only connection",
  "table_name",
];
for (const needle of timelineNeedles)
  if (!timelineText.includes(needle)) throw new Error(`timeline missing ${needle}`);
for (const needle of [
  "createMigrationDetailState",
  "MigrationConfirmModals",
  "goto(`/w/${workspaceSlug}/connections/${connectionId}/migrations`)",
  "notFound",
]) {
  if (!detailText.includes(needle)) throw new Error(`detail route missing ${needle}`);
}
for (const needle of [
  "createMigrationTimelineState",
  "table_name: ctx.tableName",
  "migrations/{migration.id}",
  "No migrations touch this table yet.",
]) {
  if (!tableText.includes(needle)) throw new Error(`table overview missing ${needle}`);
}
if (bannerText.includes("[connId]"))
  throw new Error("pending change banners must not link through legacy [connId]");
if (!bannerText.includes("/connections/${connectionId}/migrations/${id}"))
  throw new Error("pending change detail links must use canonical migration route");
console.log("Migration phase 4 route coverage passed.");
