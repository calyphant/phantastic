import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Phase 6 task 58 (D24): the Timeline's static module graph never reaches `elkjs` or
// `@xyflow/svelte`; the Branches page brings the canvas in through a dynamic `import()`. Static
// imports are followed through `#lib/` and relative paths; packages are recorded, not entered.

const ROOT = resolve(import.meta.dirname, "../../../../..");
const TIMELINE = `${ROOT}/src/routes/w/[workspaceId]/c/[connectionId]/migrations/+page.svelte`;
const BRANCHES = `${ROOT}/src/routes/w/[workspaceId]/c/[connectionId]/migrations/branches/+page.svelte`;
const CANVAS = `${ROOT}/src/lib/features/migrations/branches/BranchCanvas.svelte`;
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

describe("the Timeline's bundle", () => {
  it("imports neither elkjs nor @xyflow/svelte statically", () => {
    const reached = [...staticPackages(TIMELINE)];
    expect(reached.length).toBeGreaterThan(0);
    expect(reached.filter((p) => p.startsWith("elkjs") || p.startsWith("@xyflow/"))).toEqual([]);
  });
});

describe("the Branches page's canvas", () => {
  it("loads the canvas with a dynamic import", () => {
    const page = readFileSync(BRANCHES, "utf8");
    expect(page).toContain('import("#lib/features/migrations/branches/BranchCanvas.svelte")');
    const canvas = [...staticPackages(CANVAS)];
    expect(canvas).toEqual(expect.arrayContaining(["@xyflow/svelte"]));
    expect(canvas.some((p) => p.startsWith("elkjs/"))).toBe(true);
  });

  it("keeps the canvas out of the list's static graph", () => {
    const reached = [
      ...staticPackages(`${ROOT}/src/lib/features/migrations/branches/BranchList.svelte`),
    ];
    expect(reached.filter((p) => p.startsWith("elkjs") || p.startsWith("@xyflow/"))).toEqual([]);
  });
});
