import { existsSync, readFileSync } from "node:fs";

const fail = (message) => {
  console.error(`✘ ${message}`);
  process.exitCode = 1;
};
const read = (path) => readFileSync(path, "utf8");

const approvalsRoute =
  "src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/approvals/+page.svelte";
if (!existsSync(approvalsRoute)) fail("approval queue route is missing");

const approval = read("src/lib/components/migrations/MigrationApprovalWidget.svelte");
for (const snippet of [
  "approvalState.request",
  "approvalState.review",
  "approvalState.cancel",
  "approvalState.comment",
  "approvalState.startStatusPolling",
  "A rejection comment is required",
  "reviewerDisabledReason",
]) {
  if (!approval.includes(snippet)) fail(`approval widget is missing ${snippet}`);
}

const conflict = read("src/lib/components/migrations/MigrationConflictPanel.svelte");
for (const snippet of [
  "detailState.resolveConflict",
  "detailState.splitConflict",
  "detailState.suggestRenameResolution",
  "detailState.explainConflicts",
  "Projection is stale or partial",
  "convert_to_rename",
]) {
  if (!conflict.includes(snippet)) fail(`conflict panel is missing ${snippet}`);
}

const detailState = read("src/lib/stores/migrations/detail.svelte.ts");
for (const snippet of [
  "resolveConflict",
  "splitConflict",
  "MigrationIdempotentSubmitGuard",
  "migrationBlocker",
]) {
  if (!detailState.includes(snippet)) fail(`detail state is missing ${snippet}`);
}

const timeline = read(
  "src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/+page.svelte"
);
const detailRoute = read(
  "src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/[migrationId]/+page.svelte"
);
for (const [name, source] of [
  ["timeline", timeline],
  ["detail", detailRoute],
]) {
  for (const snippet of [
    "MigrationApprovalWidget",
    "MigrationConflictPanel",
    "handleBlockerAction",
    "migrations/approvals",
    "settings/migrations",
    "onBlockerAction={handleBlockerAction}",
  ]) {
    if (!source.includes(snippet)) fail(`${name} route is missing ${snippet}`);
  }
}

const route = read(approvalsRoute);
for (const snippet of [
  "approval.loadQueue",
  "MigrationApprovalWidget",
  "MigrationDetailPanel",
  "statusFilter",
  "reviewerDisabledReason",
  "Previous",
  "Next",
]) {
  if (!route.includes(snippet)) fail(`approval queue route is missing ${snippet}`);
}

if (!process.exitCode) console.log("✓ Phase 6 approval/conflict/blocker wiring is present.");
