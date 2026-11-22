import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Every query key must start with its scope (F3), or two workspaces share a cache entry. A key is
// accepted only when it is built by `scopedKey(...)` or `areaKey(...)`, or taken from an area's
// `keys.ts` export, named `<area>Keys` or `keys`. Keys are found where they are named
// (`queryKey:`) and where the cache takes one as its first argument (`setQueryData(key, ...)`).
const ROOTS = ["src/lib/features", "src/routes"];
const SOURCE = /\.(ts|svelte)$/;
const ALLOWED = /^(?:scopedKey\(|areaKey\(|(?:\w+Keys|keys)\.\w+)/;
const KEY_SITES = /\bqueryKey\s*:\s*|\b(?:setQueryData|getQueryData|getQueryState)\(\s*/g;

function* files(dir: string): Generator<string> {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* files(path);
    else if (SOURCE.test(entry.name) && !entry.name.endsWith(".spec.ts")) yield path;
  }
}

/** Each `queryKey:` whose value is not built the scoped way, as `file:line`. */
function unscopedKeys(source: string, file: string): string[] {
  const found: string[] = [];
  for (const match of source.matchAll(KEY_SITES)) {
    const rest = source.slice(match.index + match[0].length);
    if (!ALLOWED.test(rest)) {
      const line = source.slice(0, match.index).split("\n").length;
      found.push(`${file}:${line}`);
    }
  }
  return found;
}

describe("query keys", () => {
  it("accepts scopedKey and area keys, and refuses literal or unscoped keys", () => {
    const sample = [
      'queryKey: scopedKey(scope, "schema", "tables")',
      "queryKey: schemaKeys.tables(scope)",
      "queryKey: keys.detail(scope, id)",
      'queryKey: ["tables"]',
      "queryKey: [scopeKey(scope), 'tables']",
      "queryKey: someKey",
    ].join("\n");
    expect(unscopedKeys(sample, "sample.ts")).toEqual([
      "sample.ts:4",
      "sample.ts:5",
      "sample.ts:6",
    ]);
  });

  it("refuses every unscoped key in the fixture file, and only those (task 96)", () => {
    const fixture = join(
      dirname(fileURLToPath(import.meta.url)),
      "__fixtures__/unscoped-keys.fixture"
    );
    expect(unscopedKeys(readFileSync(fixture, "utf8"), "fixture")).toEqual([
      "fixture:5",
      "fixture:6",
      "fixture:7",
      "fixture:8",
      "fixture:9",
    ]);
  });

  it("are all built with scopedKey or an area keys.ts", () => {
    const offenders = ROOTS.flatMap((root) =>
      [...files(root)].flatMap((file) =>
        unscopedKeys(readFileSync(file, "utf8"), relative(process.cwd(), file))
      )
    );
    expect(offenders).toEqual([]);
  });
});
