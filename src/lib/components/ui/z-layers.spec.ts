import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Overlays and app chrome take their layer from the `--z-*` scale in `layout.css` (C25). A raw
// `z-50` from a shadcn primitive sat below the app's own sticky header, so the header covered
// every drawer and sheet (archive entry `portal-menu-invisible-behind-overlay.md`). Small raw
// values stay allowed for stacking inside one component (`z-10` on a focused cell).

const ROOTS = ["src/lib", "src/routes"];
const RAW_LAYER = /\bz-(?:[5-9]\d|\d{3,})\b|\bz-\[\d+\]/g;

function* sources(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* sources(path);
    else if (/\.(svelte|ts)$/.test(entry.name) && !entry.name.endsWith(".spec.ts")) yield path;
  }
}

function rawLayers(source: string, file: string): string[] {
  return [...source.matchAll(RAW_LAYER)].map((match) => {
    const line = source.slice(0, match.index).split("\n").length;
    return `${file}:${line} ${match[0]}`;
  });
}

describe("z-index layers", () => {
  it("finds raw layers and leaves scale tokens and local stacking alone", () => {
    const sample = ['"z-50 fixed"', '"z-(--z-modal)"', '"z-10"', '"z-[700]"', '"z-100"'].join("\n");
    expect(rawLayers(sample, "x.svelte")).toEqual([
      "x.svelte:1 z-50",
      "x.svelte:4 z-[700]",
      "x.svelte:5 z-100",
    ]);
  });

  it("are taken from the scale everywhere in the app", () => {
    const found = ROOTS.flatMap((root) =>
      [...sources(root)].flatMap((file) =>
        rawLayers(readFileSync(file, "utf8"), relative(process.cwd(), file))
      )
    );
    expect(found).toEqual([]);
  });
});
