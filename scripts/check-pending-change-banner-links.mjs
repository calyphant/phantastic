#!/usr/bin/env node
/**
 * Regression guard for `src/lib/components/PendingChangeBanners.svelte`
 * (surface map § 4.5 "Pending-change banners → Fix links + regression test").
 *
 * The banner used to ship broken links — an invented `?tab=active#apply-queue`
 * anchor, and a detail route that didn't exist. Todo task 10 fixes them.
 * This script asserts that every static route the component produces resolves
 * to a real `+page.svelte` on disk, so the next regression is caught by the
 * build instead of by a user clicking a dead link.
 *
 * The check is deliberately narrow: it does NOT verify that a given URL opens
 * the right slide-in or query-param state — the timeline-state tests cover
 * that. It only verifies "route exists".
 */

import { readFileSync, existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "..");
const COMPONENT = resolve(REPO_ROOT, "src/lib/components/PendingChangeBanners.svelte");
const ROUTES_ROOT = resolve(REPO_ROOT, "src/routes");

// Extract every `/w/${...}/...` URL literal appearing in the component's
// script block. We match on the leading `/w/${workspaceSlug}/` because that
// is the shape the banner always emits — any URL that doesn't start with it
// isn't a route we own.
function extractRouteTemplates(source) {
  const re = /`(\/w\/\$\{[^`]*)`/g;
  const templates = new Set();
  let match;
  while ((match = re.exec(source)) !== null) {
    templates.add(match[1]);
  }
  return [...templates];
}

// Normalize a template literal to a SvelteKit route path by:
//   - stripping the query string and hash (both belong to the target route,
//     not to the route-matching layer)
//   - replacing every `${...}` interpolation with the SvelteKit param name
//     the banner is known to pass — `workspaceSlug` → `[workspaceSlug]`,
//     `connectionId` → `[connectionId]`, and anything else (an id, an
//     extension name) → `*` for the "any dynamic segment" placeholder used
//     to walk the route tree.
function templateToRoutePath(template) {
  const stripped = template.split(/[?#]/)[0];
  return stripped.replace(/\$\{([^}]+)\}/g, (_, expr) => {
    const name = expr.trim();
    if (name === "workspaceSlug") return "[workspaceSlug]";
    if (name === "connectionId") return "[connectionId]";
    return "*";
  });
}

// Turn a route path pattern (`/w/[workspaceSlug]/connections/[connectionId]/migrations`)
// into a concrete `+page.svelte` path under src/routes, respecting the
// `(app)` group segment SvelteKit uses to scope the app shell. Segments that
// arrive as `*` (an unknown dynamic value in the template) resolve to the
// first `[param]` directory under the parent — SvelteKit's convention for
// dynamic route params.
function routePathToFile(routePath) {
  const parts = routePath.split("/").filter(Boolean);
  let current = join(ROUTES_ROOT, "(app)");
  for (const part of parts) {
    if (part === "*") {
      let dyn = null;
      try {
        dyn = readdirSync(current, { withFileTypes: true }).find(
          (entry) => entry.isDirectory() && /^\[[^\]]+\]$/.test(entry.name)
        )?.name;
      } catch {
        // Missing intermediate directory — fall through to a nonexistent path
        // so the existsSync check downstream reports the failure clearly.
      }
      if (!dyn) return join(current, "*", "+page.svelte");
      current = join(current, dyn);
    } else {
      current = join(current, part);
    }
  }
  return join(current, "+page.svelte");
}

const source = readFileSync(COMPONENT, "utf8");
const templates = extractRouteTemplates(source);

if (templates.length === 0) {
  throw new Error(
    `check-pending-change-banner-links: found no route templates in ${COMPONENT} — ` +
      `did the component change shape? The check needs to be updated to match.`
  );
}

const failures = [];
const results = [];

for (const template of templates) {
  const routePath = templateToRoutePath(template);
  const file = routePathToFile(routePath);
  const ok = existsSync(file);
  results.push({ template, routePath, file, ok });
  if (!ok) {
    failures.push(
      `Banner link \`${template}\` maps to route \`${routePath}\` — expected ` +
        `${file.replace(REPO_ROOT + "/", "")} to exist, but it does not.`
    );
  }
}

// Fixed-set assertion: the banner today produces exactly two route shapes
// (apply-queue timeline link + migration-detail link). It used to also emit
// a "Predecessor" and an "Install extension" link, but both were sourced
// from `predecessor_migration_id` / `blocker_id` / `extension_name` /
// `extensions_required` fields that never existed on the real
// `SchemaPendingMigrationSummary` contract (`$lib/api/types.ts`) the banner
// actually receives — removed rather than left type-broken. If the route
// count ever grows or shrinks again, the check must be re-audited manually
// rather than silently swallowing the change.
const EXPECTED_ROUTE_COUNT = 2;
if (results.length !== EXPECTED_ROUTE_COUNT) {
  failures.push(
    `Banner produces ${results.length} distinct route(s); expected ${EXPECTED_ROUTE_COUNT}. ` +
      `Review the component and update this check's EXPECTED_ROUTE_COUNT if the ` +
      `change is intentional. Routes found: ${results.map((r) => r.routePath).join(", ")}`
  );
}

console.log(`check-pending-change-banner-links — inspected ${results.length} route template(s):`);
for (const { template, routePath, ok } of results) {
  console.log(`  ${ok ? "✓" : "✗"} ${template}  →  ${routePath}`);
}

if (failures.length > 0) {
  console.error("");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(`\nAll ${results.length} banner links resolve to existing routes.`);
