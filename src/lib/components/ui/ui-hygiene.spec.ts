import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

// Static guard for zero-hit console UI rules in `design-system` and `performance-a11y`.
// Marketing routes under `(site)/`, `features/site/` and `components/site/`, and stock
// shadcn-svelte primitives under `src/lib/components/ui/`, are excluded where noted.

const ROOTS = ["src/lib", "src/routes"];

type Rule = {
  name: string;
  pattern: RegExp;
  includeUi?: boolean;
};

const LINE_RULES: Rule[] = [
  { name: "sparkles icon", pattern: /\bSparklesIcon\b|@lucide\/svelte\/icons\/sparkles/ },
  { name: "raw hex colour (C27)", pattern: /#[0-9a-fA-F]{3,8}\b/ },
  {
    name: "decorative gradient",
    pattern: /\bbg-(?:gradient-to|linear-to|radial|conic)-|\b(?:linear|radial|conic)-gradient\(/,
  },
  {
    name: "bounce or scale hover",
    pattern: /\banimate-bounce\b|\b(?:group-)?hover:scale-/,
  },
  { name: "h-screen instead of dvh", pattern: /\b(?:min-|max-)?h-screen\b/ },
  { name: "left-border accent bar", pattern: /\bborder-l-4\b/ },
  {
    name: "arbitrary spacing off Tailwind ladder (C27)",
    pattern: /\b(?:gap|p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|space-x|space-y)-\[[^\]]+\]/,
  },
  { name: "raw animate-pulse outside Skeleton", pattern: /\banimate-pulse\b/ },
];

function isSite(file: string): boolean {
  const normalized = file.split(sep).join("/");
  return (
    normalized.includes("/(site)/") ||
    normalized.includes("/features/site/") ||
    normalized.includes("/components/site/")
  );
}

function isUiPrimitive(file: string): boolean {
  return file.split(sep).join("/").startsWith("src/lib/components/ui/");
}

function* svelteFiles(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* svelteFiles(path);
    else if (entry.name.endsWith(".svelte")) yield path;
  }
}

function scanRule(source: string, file: string, rule: Rule): string[] {
  const hits: string[] = [];
  const lines = source.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(rule.pattern);
    if (match) hits.push(`${file}:${i + 1} [${rule.name}] ${match[0]}`);
  }
  return hits;
}

function scanEnterWithoutComposing(source: string, file: string): string[] {
  if (/\.key\s*===\s*["']Enter["']/.test(source) && !source.includes("isComposing")) {
    return [`${file} [Enter without isComposing guard]`];
  }
  return [];
}

describe("console UI hygiene", () => {
  it("detects violations and ignores valid tokens", () => {
    const sample = [
      'import SparklesIcon from "@lucide/svelte/icons/sparkles";',
      'class="text-[#fff] bg-gradient-to-r hover:scale-105 min-h-screen border-l-4 gap-[13px] animate-pulse"',
      'class="bg-surface text-foreground min-h-dvh gap-3 border"',
    ].join("\n");

    const found = LINE_RULES.flatMap((rule) => scanRule(sample, "x.svelte", rule));
    expect(found.length).toBe(8);
    expect(found.some((line) => line.startsWith("x.svelte:3"))).toBe(false);

    expect(scanEnterWithoutComposing('if (event.key === "Enter") go();', "x.svelte")).toEqual([
      "x.svelte [Enter without isComposing guard]",
    ]);
    expect(
      scanEnterWithoutComposing(
        'if (event.key === "Enter" && !event.isComposing) go();',
        "x.svelte"
      )
    ).toEqual([]);
  });

  it("holds across every console Svelte component", () => {
    const found: string[] = [];
    for (const root of ROOTS) {
      for (const path of svelteFiles(root)) {
        const file = relative(process.cwd(), path);
        if (isSite(file)) continue;
        const source = readFileSync(path, "utf8");
        const skipUi = isUiPrimitive(file);
        for (const rule of LINE_RULES) {
          if (skipUi && !rule.includeUi) continue;
          found.push(...scanRule(source, file, rule));
        }
        if (!skipUi) found.push(...scanEnterWithoutComposing(source, file));
      }
    }
    expect(found).toEqual([]);
  });
});
