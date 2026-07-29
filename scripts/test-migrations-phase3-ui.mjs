import { readFileSync, existsSync } from "node:fs";

const components = [
  "MigrationValidationPanel.svelte",
  "MigrationSeriesSelector.svelte",
  "MigrationSaveChangeModal.svelte",
  "MigrationApplyBlockerPanel.svelte",
  "MigrationConfirmModals.svelte",
  "MigrationDetailPanel.svelte",
  "MigrationConflictPanel.svelte",
  "MigrationApprovalWidget.svelte",
  "MigrationBadges.svelte",
];
const base = "src/lib/components/migrations";
const required = {
  "MigrationValidationPanel.svelte": ["api.validate", "setTimeout", "onDestroy", "aria-live"],
  "MigrationSeriesSelector.svelte": [
    "seriesState.load",
    "read-only",
    "Refresh series before submitting",
  ],
  "MigrationSaveChangeModal.svelte": [
    "MigrationIdempotentSubmitGuard",
    "api.create",
    "MigrationValidationPanel",
    "aria-modal",
  ],
  "MigrationApplyBlockerPanel.svelte": ["primaryAction", "nextActions", "role="],
  "MigrationConfirmModals.svelte": [
    "duplicate-submit",
    "Force reason",
    "MigrationApplyBlockerPanel",
  ],
  "MigrationDetailPanel.svelte": ["exportSql", "loadConflictDiff", "explainConflicts", "not found"],
  "MigrationConflictPanel.svelte": [
    "suggestRenameResolution",
    "staleProjection",
    "onSplit",
    "onApplyRename",
  ],
  "MigrationApprovalWidget.svelte": [
    "approvalState.request",
    "approvalState.review",
    "approvalState.cancel",
    "approvalState.comment",
  ],
  "MigrationBadges.svelte": ["aria-label", "status", "risk", "readonly"],
};
for (const file of components) {
  const path = `${base}/${file}`;
  if (!existsSync(path)) throw new Error(`${path} is missing`);
  const text = readFileSync(path, "utf8");
  for (const needle of required[file]) {
    if (!text.includes(needle)) throw new Error(`${path} missing ${needle}`);
  }
}
const index = readFileSync(`${base}/index.ts`, "utf8");
for (const file of components) {
  const name = file.replace(".svelte", "");
  if (!index.includes(name)) throw new Error(`index.ts does not export ${name}`);
}
console.log("Migration phase 3 UI primitive coverage passed.");
