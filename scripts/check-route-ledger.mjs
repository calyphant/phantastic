// Proves plan/rebuild/routes.md covers openapi.json exactly: every operation once, none stale,
// every surface from the agreed vocabulary. Prints the tally so "Undecided" is visible on each run.
import { readFileSync } from "node:fs";

const SURFACES = new Set([
  "Page",
  "Tab",
  "Panel",
  "Dialog",
  "Popover",
  "Card",
  "Banner",
  "Toast",
  "Shell",
  "Background",
  "Server-only",
  "Not used",
  "Undecided",
]);
const METHODS = ["get", "post", "put", "patch", "delete"];

// Internal routes (the scheduler's sweeps, the worker's task pull) are never part of the
// console's API layer (the generated client drops the `internal` tag too), so the ledger neither
// needs nor may list them: a new one in openapi.json is skipped, not reported missing.
const EXCLUDED = /^\/internal\//;

const spec = JSON.parse(readFileSync("openapi.json", "utf8"));
const expected = new Set();
let skipped = 0;
for (const [path, operations] of Object.entries(spec.paths)) {
  for (const method of METHODS) {
    if (operations[method]) {
      const route = path.replace("/api/v1", "") || "/";
      if (EXCLUDED.test(route)) skipped++;
      else expected.add(`${method.toUpperCase()} ${route}`);
    }
  }
}

const seen = new Map();
const tally = new Map();
const undecided = [];
const problems = [];
for (const line of readFileSync("plan/rebuild/routes.md", "utf8").split("\n")) {
  const cells = line.split("|").map((cell) => cell.trim());
  // A ledger row is "| `METHOD /path` | used in | surface | note |": six parts once split.
  const match = /^`((?:GET|POST|PUT|PATCH|DELETE) \S+)`$/.exec(cells[1] ?? "");
  if (!match || cells.length !== 6) continue;
  const operation = match[1];
  if (EXCLUDED.test(operation.split(" ")[1])) {
    problems.push(`internal route listed (excluded from the ledger): ${operation}`);
    continue;
  }
  const surface = cells[3];
  seen.set(operation, (seen.get(operation) ?? 0) + 1);
  tally.set(surface, (tally.get(surface) ?? 0) + 1);
  if (!SURFACES.has(surface)) problems.push(`unknown surface "${surface}": ${operation}`);
  if (surface === "Undecided") undecided.push(`${operation} (${cells[4]})`);
}

for (const operation of expected) {
  if (!seen.has(operation)) problems.push(`missing from the ledger: ${operation}`);
}
for (const [operation, count] of seen) {
  if (!expected.has(operation)) problems.push(`not in openapi.json: ${operation}`);
  if (count > 1) problems.push(`listed ${count} times: ${operation}`);
}

for (const [surface, count] of [...tally].sort((a, b) => b[1] - a[1])) {
  console.log(`${String(count).padStart(4)}  ${surface}`);
}
console.log(`${String(expected.size).padStart(4)}  operations in openapi.json`);
console.log(`${String(skipped).padStart(4)}  internal routes skipped (/internal/*)`);
if (undecided.length > 0) {
  console.log(`\nUndecided (${undecided.length}):`);
  for (const row of undecided) console.log(`  ${row}`);
}
if (problems.length > 0) {
  console.error(`\n${problems.length} problem(s):`);
  for (const problem of problems) console.error(`  ${problem}`);
  process.exit(1);
}
