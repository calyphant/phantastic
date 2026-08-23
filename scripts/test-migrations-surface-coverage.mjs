#!/usr/bin/env node
/**
 * Migrations surface-map coverage guard (surface map § 7).
 *
 * One script, five assertions:
 *   1. Route coverage — doc ↔ surface map ↔ migrations.ts agree on the route set.
 *   2. Error-code coverage — MIGRATION_ERROR_CODES ∪ {token_expired, validation, unknown}
 *      have a row in surface map § 3.
 *   3. Route file coverage — every § 4.1 page file exists at the exact path,
 *      and every path uses `[workspaceSlug]` and `[connectionId]` (no `[connId]`).
 *   4. Placement uniqueness — every § 1 route has exactly one primary owner.
 *   5. Series canvas action descriptors — every SeriesActionId gets a role
 *      gate, appears exactly once in the popover builder, and mutating
 *      actions require admin+ (series-tree canvas plan § 6.4).
 *
 * Prints each failure as a checklist line and exits non-zero on any failure.
 */

import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "..");
const API_DOC = resolve(REPO_ROOT, "src/docs/api/migrations.md");
const API_TS = resolve(REPO_ROOT, "src/lib/api/engine/migrations.ts");
const SURFACE_MAP = resolve(REPO_ROOT, "plan/migrations/migrations-surface-map.md");
const SERIES_ACTIONS_TS = resolve(
  REPO_ROOT,
  "src/lib/components/migrations/series-tree/series-actions.ts"
);
const SERIES_PAGE = resolve(
  REPO_ROOT,
  "src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/series/+page.svelte"
);

const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];

// ── Parsers ────────────────────────────────────────────────────────────────

function parseDocRoutes(source) {
  // Doc route headings look like `## POST /{connection_id}/apply-all`.
  const routes = new Set();
  const re = new RegExp(`^##\\s+(${HTTP_METHODS.join("|")})\\s+(\\S+)\\s*$`, "gm");
  let match;
  while ((match = re.exec(source)) !== null) {
    routes.add(`${match[1]} ${match[2]}`);
  }
  return routes;
}

function parseSurfaceMap(source) {
  // Split into H3/H4 sections keyed by heading text so we can address § 1.x,
  // § 4.1.x, etc. An H2 boundary also closes the current section — otherwise
  // an H3 section (e.g. § 1.10) would absorb the next H2's content up to the
  // next H3, and rows meant for §3 would be attributed to §1.10.
  const sections = new Map();
  const lines = source.split("\n");
  let currentKey = "";
  let currentBody = [];
  const commit = () => {
    if (currentKey) sections.set(currentKey, currentBody.join("\n"));
    currentKey = "";
    currentBody = [];
  };
  for (const line of lines) {
    if (/^##\s+(?!#)/.test(line)) {
      commit();
      continue;
    }
    const h3 = line.match(/^###\s+(.+?)\s*$/);
    const h4 = line.match(/^####\s+(.+?)\s*$/);
    if (h3 || h4) {
      commit();
      currentKey = (h3 ?? h4)[1];
      continue;
    }
    currentBody.push(line);
  }
  commit();
  return sections;
}

function parseTableRows(sectionBody) {
  // Return an array of trimmed cells for every non-header, non-separator markdown row.
  const rows = [];
  for (const raw of sectionBody.split("\n")) {
    const line = raw.trim();
    if (!line.startsWith("|") || !line.endsWith("|")) continue;
    const cells = line
      .slice(1, -1)
      .split("|")
      .map((c) => c.trim());
    if (cells.every((c) => /^-+:?$|^:?-+:?$|^:?-+$/.test(c))) continue; // separator
    rows.push(cells);
  }
  return rows;
}

function parseSurfacedRoutes(sections) {
  // § 1.x tables where the first three columns are Route | Method | Role, and the fourth is Primary owner.
  const routes = []; // { section, route, method, primaryOwner }
  const surfacedSections = [
    "1.1 Timeline, detail, mutation",
    "1.2 Approvals",
    "1.3 Apply windows",
    "1.4 Force-apply audits & events",
    "1.5 Governance policy",
    "1.6 Notifications outbox (admin)",
    "1.8 Promotion environments & runs",
    "1.9 Series (branches)",
    "1.10 Diagnostics & advanced conflict tooling",
  ];
  for (const name of surfacedSections) {
    const body = sections.get(name);
    if (!body) continue;
    const rows = parseTableRows(body);
    if (rows.length === 0) continue;
    const [header, ...data] = rows;
    if (header[0].toLowerCase() !== "route" || header[1].toLowerCase() !== "method") continue;
    for (const row of data) {
      const route = row[0].replace(/`/g, "").trim();
      const method = row[1].trim();
      const primaryOwner = (row[3] ?? "").trim();
      routes.push({ section: name, route, method, primaryOwner });
    }
  }
  return routes;
}

function parseNotSurfacedRoutes(sections) {
  const body = sections.get("1.7 Notifications worker plane — **Not surfaced**");
  if (!body) return [];
  const rows = parseTableRows(body);
  if (rows.length < 2) return [];
  const [, ...data] = rows;
  return data.map((row) => ({
    route: row[0].replace(/`/g, "").trim(),
    method: row[1].trim(),
    reason: (row[2] ?? "").trim(),
  }));
}

function parseErrorRecoveryFromSource(source) {
  // Find the ## 3. section and parse its markdown table.
  const start = source.indexOf("\n## 3. Error-code recovery map");
  if (start === -1) return [];
  const end = source.indexOf("\n## ", start + 1);
  const body = source.slice(start, end === -1 ? undefined : end);
  const rows = parseTableRows(body);
  if (rows.length < 2) return [];
  const [, ...data] = rows;
  return data.map((row) => {
    // First column values look like `insufficient_role`, `validation` (422), or
    // `unknown` / transport. Strip backticks, trailing parenthetical annotations,
    // and any ` / suffix` note so the raw failure-code name is left.
    const cell = row[0].replace(/`/g, "").trim();
    return cell
      .replace(/\s*\(.*\)\s*$/, "")
      .replace(/\s*\/\s*.*$/, "")
      .trim();
  });
}

function parsePageFilesFromSection41(sections) {
  const pages = [];
  for (const [key, body] of sections) {
    if (!/^4\.1\.\d+ /.test(key)) continue;
    const match = body.match(/\*\*File:\*\*\s*`([^`]+)`/);
    if (match) pages.push({ subsection: key, filePath: match[1].trim() });
  }
  return pages;
}

function parseMigrationErrorCodes(apiTsSource) {
  const start = apiTsSource.indexOf("const MIGRATION_ERROR_CODES");
  if (start === -1) return [];
  const end = apiTsSource.indexOf("]);", start);
  if (end === -1) return [];
  return (apiTsSource.slice(start, end).match(/"([a-z0-9_]+)"/g) ?? []).map((s) => s.slice(1, -1));
}

// Map helper-method calls to (method, path). Direct `request<...>(url, { method: "X" })` is
// handled separately.
const HELPER_METHODS = {
  getObject: "GET",
  getPaginatedList: "GET",
  postObject: "POST",
  patchObject: "PATCH",
  putObject: "PUT",
  getPostPath: "POST",
};

// Variable substitutions used inside the migrations.ts URL templates. Match the
// TypeScript identifier back to the snake-case path parameter in the doc.
const VAR_SUBSTITUTIONS = {
  connectionId: "connection_id",
  migrationId: "migration_id",
  seriesId: "series_id",
  windowId: "window_id",
  auditId: "audit_id",
  eventId: "event_id",
  notificationId: "notification_id",
  environmentId: "environment_id",
  promotionRunId: "promotion_run_id",
  sourceConnectionId: "source_connection_id",
  sourceSeriesId: "source_series_id",
  targetSeriesId: "target_series_id",
};

function normalizePath(rawPath) {
  // Strip `${MIGRATIONS_BASE}` / leading `/migrations` prefix, drop `${query(...)}` and equivalents,
  // then rewrite `${identifier}` into `{snake_case}`.
  let path = rawPath
    .replace(/^\$\{MIGRATIONS_BASE\}/, "")
    // `${query(...)}` may contain a nested object literal (e.g. { idempotency_key: … }),
    // so [^}]* is too tight — match through to the closing `)}` non-greedily.
    .replace(/\$\{query\([\s\S]*?\)\}/g, "")
    .trim();
  path = path.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, ident) => {
    const snake = VAR_SUBSTITUTIONS[ident];
    if (snake) return `{${snake}}`;
    return `{${ident.replace(/[A-Z]/g, (l) => `_${l.toLowerCase()}`).replace(/^_/, "")}}`;
  });
  if (!path.startsWith("/")) path = `/${path}`;
  return path;
}

function parseMigrationsTsMethods(source) {
  // Grab the MigrationsApi class body.
  const classStart = source.indexOf("export class MigrationsApi");
  if (classStart === -1) return [];
  const classBody = source.slice(classStart);

  const methods = [];
  // Public methods look like:  `  methodName(args) {`  ... `}`
  // We treat all non-`private` non-`constructor` non-`classifyFailure` methods as routes.
  const methodRe =
    /^\s{2}(?!private )(?!constructor\b)(?!classifyFailure\b)([a-zA-Z_$][\w$]*)\s*\([^)]*\)\s*\{([\s\S]*?)^\s{2}\}/gm;
  let match;
  while ((match = methodRe.exec(classBody)) !== null) {
    const [, name, body] = match;
    if (name.startsWith("get") && /Object|PaginatedList|PostPath/.test(name) === false) {
      // Not a helper name — carry on.
    }
    const parsed = extractRouteFromMethodBody(body);
    if (!parsed) continue;
    methods.push({ name, method: parsed.method, path: parsed.path });
  }
  return methods;
}

/**
 * Parse the SeriesActionId union + SERIES_ACTION_MIN_ROLE map from
 * series-actions.ts. Returns { ids: Set<string>, rolesById: Map<id, role> }.
 * Lightweight — regex-based, matches the file's stable formatting.
 */
function parseSeriesActions(source) {
  const ids = new Set();
  const rolesById = new Map();

  const unionMatch = source.match(/export type SeriesActionId =([\s\S]*?);/);
  if (unionMatch) {
    for (const m of unionMatch[1].matchAll(/"([a-z_]+)"/g)) ids.add(m[1]);
  }

  const roleBlock = source.match(/SERIES_ACTION_MIN_ROLE:[^=]*=\s*\{([\s\S]*?)\};/);
  if (roleBlock) {
    for (const m of roleBlock[1].matchAll(/(\w+):\s*"(viewer|editor|admin|owner)"/g)) {
      rolesById.set(m[1], m[2]);
    }
  }

  return { ids, rolesById };
}

/**
 * Parse the SeriesActionId ids that the popover builder emits into its
 * `raw` array. Matches lines like `id: "activate",`. Every SeriesActionId
 * must appear exactly once; missing → no descriptor; duplicate → order-
 * dependent bug waiting to happen.
 */
function parseSeriesPageActionIds(source) {
  const counts = new Map();
  const buildBlock = source.match(/function buildPopoverActions[\s\S]*?return raw\.map/);
  if (!buildBlock) return counts;
  for (const m of buildBlock[0].matchAll(/id:\s*"([a-z_]+)"/g)) {
    counts.set(m[1], (counts.get(m[1]) ?? 0) + 1);
  }
  return counts;
}

function extractRouteFromMethodBody(body) {
  // Helper calls carry their HTTP method in the helper name. The URL argument
  // may be a template literal (`...`) or a plain double-quoted string when the
  // path has no interpolation, e.g. getObject<...>("environments", token).
  const helperMatch = body.match(
    /this\.(getObject|getPaginatedList|postObject|patchObject|putObject|getPostPath)<[^>]+>\(\s*(?:`([^`]+)`|"([^"]+)")/
  );
  if (helperMatch) {
    return {
      method: HELPER_METHODS[helperMatch[1]],
      path: normalizePath(helperMatch[2] ?? helperMatch[3]),
    };
  }
  // Direct `this.client.request<...>(`path` | "path", { method: "X" })`.
  const directMatch = body.match(
    /this\.client\.request<[^>]+>\(\s*(?:`([^`]+)`|"([^"]+)")\s*,\s*\{([^}]*)\}/
  );
  if (directMatch) {
    const methodOpt = directMatch[3].match(/method:\s*"(GET|POST|PUT|PATCH|DELETE)"/);
    return {
      method: methodOpt ? methodOpt[1] : "GET",
      path: normalizePath(directMatch[1] ?? directMatch[2]),
    };
  }
  return null;
}

// ── Assertion runner ───────────────────────────────────────────────────────

function main() {
  const failures = [];
  const push = (assertion, message) => failures.push({ assertion, message });

  const docSource = readFileSync(API_DOC, "utf8");
  const surfaceSource = readFileSync(SURFACE_MAP, "utf8");
  const apiTsSource = readFileSync(API_TS, "utf8");

  const docRoutes = parseDocRoutes(docSource);
  const surfaceSections = parseSurfaceMap(surfaceSource);
  const surfacedRoutes = parseSurfacedRoutes(surfaceSections);
  const notSurfacedRoutes = parseNotSurfacedRoutes(surfaceSections);
  const errorRecoveryRows = parseErrorRecoveryFromSource(surfaceSource);
  const pageFiles = parsePageFilesFromSection41(surfaceSections);
  const migrationErrorCodes = parseMigrationErrorCodes(apiTsSource);
  const apiMethods = parseMigrationsTsMethods(apiTsSource);

  const surfacedKeys = new Set(surfacedRoutes.map((r) => `${r.method} ${r.route}`));
  const notSurfacedKeys = new Set(notSurfacedRoutes.map((r) => `${r.method} ${r.route}`));
  const apiKeys = new Set(apiMethods.map((m) => `${m.method} ${m.path}`));

  // ── Assertion 1: Route coverage ───────────────────────────────────────────
  const assertion1 = "Route coverage";
  for (const key of docRoutes) {
    if (!surfacedKeys.has(key) && !notSurfacedKeys.has(key)) {
      push(assertion1, `Doc route ${key} is not in surface map § 1 (surfaced or not-surfaced).`);
    }
  }
  for (const { route, method } of surfacedRoutes) {
    const key = `${method} ${route}`;
    if (!docRoutes.has(key)) {
      push(
        assertion1,
        `Surface map row ${key} has no matching heading in src/docs/api/migrations.md.`
      );
    }
    if (!apiKeys.has(key)) {
      push(
        assertion1,
        `Surface map row ${key} has no matching method in src/lib/api/engine/migrations.ts.`
      );
    }
  }
  for (const { name, method, path } of apiMethods) {
    const key = `${method} ${path}`;
    if (!surfacedKeys.has(key)) {
      push(assertion1, `migrations.ts method ${name} → ${key} has no row in surface map § 1.`);
    }
  }

  // ── Assertion 2: Error-code coverage ─────────────────────────────────────
  const assertion2 = "Error-code coverage";
  const requiredCodes = new Set([...migrationErrorCodes, "token_expired", "validation", "unknown"]);
  const recoverySet = new Set(errorRecoveryRows);
  for (const code of requiredCodes) {
    if (!recoverySet.has(code)) {
      push(assertion2, `Failure code \`${code}\` is missing a row in surface map § 3.`);
    }
  }
  // Extras — § 3 shouldn't claim to recover from codes the classifier can't emit.
  const allowed = new Set([...requiredCodes]);
  for (const code of recoverySet) {
    if (!allowed.has(code)) {
      push(
        assertion2,
        `Surface map § 3 has a row for \`${code}\` that is not in MIGRATION_ERROR_CODES or the fixed extras.`
      );
    }
  }

  // ── Assertion 3: Route file coverage ─────────────────────────────────────
  const assertion3 = "Route file coverage";
  if (pageFiles.length === 0) {
    push(assertion3, "No **File:** entries found under § 4.1 — parser is likely broken.");
  }
  for (const { subsection, filePath } of pageFiles) {
    const absolute = resolve(REPO_ROOT, filePath);
    if (!existsSync(absolute)) {
      push(assertion3, `${subsection}: file missing on disk — ${filePath}`);
    }
    if (!filePath.includes("[workspaceSlug]")) {
      push(assertion3, `${subsection}: path is missing [workspaceSlug] — ${filePath}`);
    }
    if (/\[connId\]/.test(filePath)) {
      push(assertion3, `${subsection}: path uses [connId] instead of [connectionId] — ${filePath}`);
    }
    // Connection-scoped surfaces should use [connectionId]; the promotion hub is workspace-scoped so
    // absence of [connectionId] there is expected.
    const isConnectionScoped = filePath.includes("/connections/");
    if (isConnectionScoped && !filePath.includes("[connectionId]")) {
      push(
        assertion3,
        `${subsection}: connection-scoped path is missing [connectionId] — ${filePath}`
      );
    }
  }

  // ── Assertion 4: Placement uniqueness ────────────────────────────────────
  const assertion4 = "Placement uniqueness";
  const seenOwner = new Map(); // "METHOD path" → primaryOwner already claimed
  for (const { route, method, primaryOwner, section } of surfacedRoutes) {
    const key = `${method} ${route}`;
    if (!primaryOwner || primaryOwner === "—") {
      push(assertion4, `Surface map ${section}: ${key} has no primary owner.`);
      continue;
    }
    const prior = seenOwner.get(key);
    if (prior && prior !== primaryOwner) {
      push(
        assertion4,
        `Surface map has ${key} listed twice with different primary owners: "${prior}" and "${primaryOwner}".`
      );
    } else if (prior === primaryOwner) {
      push(
        assertion4,
        `Surface map has ${key} listed twice with the same primary owner "${primaryOwner}".`
      );
    } else {
      seenOwner.set(key, primaryOwner);
    }
  }

  // ── Assertion 5: Series canvas action descriptors ────────────────────────
  // Plan § 6.4 mirrors the timeline row's `visible/disabled + reason`
  // descriptor pattern into the popover. This assertion locks the shape:
  // every SeriesActionId gets a role gate, every id appears exactly once
  // in the popover builder, and mutating actions require admin+.
  const assertion5 = "Series canvas action descriptors";
  // Only `seriesActionIds` is read from the report at the end (for the
  // count line); the role map and per-page counts are read only inside
  // this branch. Keep the outer default minimal to avoid dead assignments.
  let seriesActionIds = new Set();
  if (existsSync(SERIES_ACTIONS_TS) && existsSync(SERIES_PAGE)) {
    const parsedActions = parseSeriesActions(readFileSync(SERIES_ACTIONS_TS, "utf8"));
    seriesActionIds = parsedActions.ids;
    const seriesActionRoles = parsedActions.rolesById;
    const seriesPageActionCounts = parseSeriesPageActionIds(readFileSync(SERIES_PAGE, "utf8"));

    for (const id of seriesActionIds) {
      if (!seriesActionRoles.has(id)) {
        push(assertion5, `SeriesActionId "${id}" is missing from SERIES_ACTION_MIN_ROLE.`);
      }
      const count = seriesPageActionCounts.get(id) ?? 0;
      if (count === 0) {
        push(assertion5, `SeriesActionId "${id}" has no descriptor in buildPopoverActions.`);
      } else if (count > 1) {
        push(
          assertion5,
          `SeriesActionId "${id}" appears ${count} times in buildPopoverActions — duplicate descriptor.`
        );
      }
    }
    for (const id of seriesActionRoles.keys()) {
      if (!seriesActionIds.has(id)) {
        push(
          assertion5,
          `SERIES_ACTION_MIN_ROLE has entry "${id}" that isn't in the SeriesActionId union.`
        );
      }
    }
    for (const id of seriesPageActionCounts.keys()) {
      if (!seriesActionIds.has(id)) {
        push(assertion5, `buildPopoverActions emits id "${id}" that isn't a valid SeriesActionId.`);
      }
    }
    // Mutating actions must be admin+ per plan § 6.4; non-mutating are viewer-safe.
    const MUTATING = new Set(["activate", "archive", "restore", "rebase", "merge", "edit"]);
    const VIEWER_SAFE = new Set(["compare", "copy_id", "open_timeline"]);
    for (const [id, role] of seriesActionRoles) {
      if (MUTATING.has(id) && role !== "admin" && role !== "owner") {
        push(
          assertion5,
          `Mutating action "${id}" is gated at "${role}"; plan § 6.4 requires admin+.`
        );
      }
      if (VIEWER_SAFE.has(id) && role !== "viewer") {
        push(
          assertion5,
          `Non-mutating action "${id}" is gated at "${role}"; plan § 6.4 keeps it viewer-safe.`
        );
      }
    }
  } else {
    push(
      assertion5,
      `series-actions.ts or series/+page.svelte missing — can't verify canvas action descriptors.`
    );
  }

  // ── Report ────────────────────────────────────────────────────────────────
  const grouped = new Map();
  for (const f of failures) {
    if (!grouped.has(f.assertion)) grouped.set(f.assertion, []);
    grouped.get(f.assertion).push(f.message);
  }

  console.log("test:migrations-surface — coverage report\n");
  console.log(`  Doc routes:                 ${docRoutes.size}`);
  console.log(`  Surface map surfaced rows:  ${surfacedRoutes.length}`);
  console.log(`  Surface map not-surfaced:   ${notSurfacedRoutes.length}`);
  console.log(`  migrations.ts methods:      ${apiMethods.length}`);
  console.log(`  § 3 recovery rows:          ${errorRecoveryRows.length}`);
  console.log(`  § 4.1 page files declared:  ${pageFiles.length}`);
  console.log(`  Series canvas action ids:   ${seriesActionIds.size}`);
  console.log();

  if (failures.length === 0) {
    console.log("All five assertions pass.");
    return 0;
  }

  for (const [assertion, messages] of grouped) {
    console.log(`✗ ${assertion} — ${messages.length} failure${messages.length === 1 ? "" : "s"}`);
    for (const msg of messages) console.log(`  - ${msg}`);
    console.log();
  }
  console.log(
    `${failures.length} total failures across ${grouped.size} assertion${grouped.size === 1 ? "" : "s"}.`
  );
  return 1;
}

process.exit(main());
