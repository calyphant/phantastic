import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Phase 5 task 26 (D6, C28): the Schema list's static module graph never reaches `elkjs` or
// `@xyflow/svelte`; the Diagram view brings both in through a dynamic `import()`. Static imports
// are followed through `#lib/` and relative paths; packages are recorded, not entered.

const ROOT = resolve(import.meta.dirname, "../../../../..");
const PAGE = `${ROOT}/src/routes/w/[workspaceId]/c/[connectionId]/schema/[schema]/+page.svelte`;
const STATIC = /^\s*(?:import|export)\s+(?:[^'"]*?\s+from\s+)?["']([^"']+)["']/gm;

function resolveSpecifier(from: string, specifier: string): string | null {
  if (specifier.startsWith("#lib/")) return `${ROOT}/src/lib/${specifier.slice(5)}`;
  if (specifier.startsWith(".")) return resolve(dirname(from), specifier);
  return null;
}

/** Every package the file's static imports reach, transitively through the project's files. */
function staticPackages(entry: string): Set<string> {
  const seen = new Set<string>();
  const packages = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file) || !existsSync(file)) continue;
    seen.add(file);
    if (!/\.(ts|js|svelte)$/.test(file)) continue;
    for (const [, specifier] of readFileSync(file, "utf8").matchAll(STATIC)) {
      const local = resolveSpecifier(file, specifier!);
      if (local) queue.push(local);
      else packages.add(specifier!);
    }
  }
  return packages;
}

describe("the Schema list's bundle", () => {
  it("imports neither elkjs nor @xyflow/svelte statically", () => {
    const reached = [...staticPackages(PAGE)];
    expect(reached.length).toBeGreaterThan(0);
    expect(reached.filter((p) => p.startsWith("elkjs") || p.startsWith("@xyflow/"))).toEqual([]);
  });

  it("loads the diagram with a dynamic import", () => {
    const list = readFileSync(`${ROOT}/src/lib/features/schema/list/SchemaList.svelte`, "utf8");
    expect(list).toContain('import("../diagram/SchemaDiagram.svelte")');
    const diagram = [
      ...staticPackages(`${ROOT}/src/lib/features/schema/diagram/SchemaDiagram.svelte`),
    ];
    expect(diagram).toEqual(expect.arrayContaining(["@xyflow/svelte"]));
    expect(diagram.some((p) => p.startsWith("elkjs/"))).toBe(true);
  });
});
