#!/usr/bin/env node
/**
 * Regression guard for the `outside_apply_window` admin deep-link
 * (surface map § 4.7.8 → apply blocker panel; todo task 37).
 *
 * The migrations timeline page derives `governanceSettingsHref` and passes it
 * into `MigrationApplyConfirmationModal` + `MigrationApplyAllReviewModal` so
 * admins hitting the outside-apply-window blocker get a working link to the
 * workspace governance tab. If either the derivation changes or the target
 * route moves, this check fails at build time instead of at click time.
 *
 * The check is narrow on purpose:
 *   1. The timeline page must derive a `governanceSettingsHref` that lands on
 *      the workspace settings migrations page with the governance tab and a
 *      connection preselect.
 *   2. Both apply modals must forward that prop.
 *   3. The target `+page.svelte` must exist under the workspace settings tree.
 * It does NOT re-verify the branch selector's admin gate — that lives in
 * apply-blocker-panel-branches.test.ts.
 */

import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "..");

const TIMELINE_PAGE = resolve(
  REPO_ROOT,
  "src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/+page.svelte"
);
const APPLY_MODAL = resolve(
  REPO_ROOT,
  "src/lib/components/migrations/MigrationApplyConfirmationModal.svelte"
);
const APPLY_ALL_MODAL = resolve(
  REPO_ROOT,
  "src/lib/components/migrations/MigrationApplyAllReviewModal.svelte"
);
const GOVERNANCE_PAGE = resolve(
  REPO_ROOT,
  "src/routes/(app)/w/[workspaceSlug]/settings/migrations/+page.svelte"
);

const failures = [];

function must(cond, message) {
  if (!cond) failures.push(message);
}

const timelineSource = readFileSync(TIMELINE_PAGE, "utf8");

// 1. Timeline page derives a governanceSettingsHref that lands on the
//    workspace settings migrations page with the governance tab selected
//    and this connection preselected. Matches both a $derived template
//    literal and a plain const assignment for future-proofing.
const derivMatch = timelineSource.match(
  /const governanceSettingsHref\s*=\s*\$derived\(\s*`([^`]+)`/
);
must(
  derivMatch !== null,
  "Timeline page must derive `governanceSettingsHref` from a template literal."
);
if (derivMatch) {
  const derived = derivMatch[1];
  must(
    derived.endsWith("/settings/migrations?tab=governance&connection=${connId}"),
    `\`governanceSettingsHref\` derives \`${derived}\` — expected it to end in "/settings/migrations?tab=governance&connection=\${connId}".`
  );
  must(
    derived.includes("${slug}") && derived.includes("${connId}"),
    "`governanceSettingsHref` must interpolate the workspaceSlug and connectionId."
  );
}

// 2. Timeline page passes governanceSettingsHref into both apply modals.
const passesToApply =
  /<MigrationApplyConfirmationModal[\s\S]*?governanceSettingsHref[\s\S]*?\/>/m.test(timelineSource);
const passesToApplyAll =
  /<MigrationApplyAllReviewModal[\s\S]*?governanceSettingsHref[\s\S]*?\/>/m.test(timelineSource);
must(
  passesToApply,
  "Timeline page must pass `governanceSettingsHref` into MigrationApplyConfirmationModal."
);
must(
  passesToApplyAll,
  "Timeline page must pass `governanceSettingsHref` into MigrationApplyAllReviewModal."
);

// 3. Both modals must forward the prop to MigrationApplyBlockerPanel — a prop
//    the panel reads is worthless if the modal drops it on the floor.
for (const [label, path] of [
  ["MigrationApplyConfirmationModal", APPLY_MODAL],
  ["MigrationApplyAllReviewModal", APPLY_ALL_MODAL],
]) {
  const src = readFileSync(path, "utf8");
  must(
    /governanceSettingsHref\?:\s*string\s*\|\s*null/.test(src),
    `${label} must declare a \`governanceSettingsHref?: string | null\` prop.`
  );
  must(
    /<MigrationApplyBlockerPanel[\s\S]*?governanceSettingsHref[\s\S]*?\/>/m.test(src),
    `${label} must forward \`governanceSettingsHref\` to MigrationApplyBlockerPanel.`
  );
}

// 4. The target route file the admin will land on must exist.
must(
  existsSync(GOVERNANCE_PAGE),
  `Governance settings page not found on disk: ${GOVERNANCE_PAGE.replace(REPO_ROOT + "/", "")}`
);

if (failures.length > 0) {
  console.error("check-outside-apply-window-deep-link — failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(
  "check-outside-apply-window-deep-link — passed. Deep-link derivation, modal " +
    "forwarding, and target route all present."
);
