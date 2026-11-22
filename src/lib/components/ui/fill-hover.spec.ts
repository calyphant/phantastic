import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// A solid fill that carries inverse text hovers to its `-hover` token, never to a translucent copy
// of itself. `hover:bg-primary/80` lets the page show through and lightened the primary button to
// 3.7:1 under white text (C25, found by axe in `e2e/shell.e2e.ts`).

const ROOTS = ["src/lib", "src/routes"];
// Half opacity and up is a solid fill gone thin; below that it is a tint (`bg-destructive/10` under
// destructive text), whose contrast comes from the text colour, and stays allowed.
const TRANSLUCENT_FILL_HOVER = /\bhover:bg-(?:primary|destructive)\/[5-9]\d\b/g;

function* sources(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* sources(path);
    else if (/\.(svelte|ts)$/.test(entry.name) && !entry.name.endsWith(".spec.ts")) yield path;
  }
}

function translucentHovers(source: string, file: string): string[] {
  return [...source.matchAll(TRANSLUCENT_FILL_HOVER)].map((match) => {
    const line = source.slice(0, match.index).split("\n").length;
    return `${file}:${line} ${match[0]}`;
  });
}

describe("solid fill hovers", () => {
  it("finds translucent hovers on solid fills and leaves the hover tokens alone", () => {
    const sample = [
      '"hover:bg-primary/80"',
      '"hover:bg-primary-hover"',
      '"hover:bg-destructive/90"',
    ];
    expect(translucentHovers(sample.join("\n"), "x.svelte")).toEqual([
      "x.svelte:1 hover:bg-primary/80",
      "x.svelte:3 hover:bg-destructive/90",
    ]);
  });

  it("use the hover tokens everywhere in the app", () => {
    const found = ROOTS.flatMap((root) =>
      [...sources(root)].flatMap((file) =>
        translucentHovers(readFileSync(file, "utf8"), relative(process.cwd(), file))
      )
    );
    expect(found).toEqual([]);
  });
});
