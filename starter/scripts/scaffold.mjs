// Creates a new project from this starter plus the repo's live agent setup.
//
//   node starter/scripts/scaffold.mjs ../calyphant-next
//
// The starter holds what is neutral (tooling, i18n, hooks, tests, CI). The skills, principles and
// AGENTS.md are copied from the repo root at run time, so they are always the current ones and
// never exist as a second copy that can drift. `openapi.json` comes along for the generator.
import { cpSync, existsSync, mkdirSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const starter = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(starter, "..");
const target = resolve(process.argv[2] ?? "");

if (!process.argv[2]) {
  console.error("usage: node starter/scripts/scaffold.mjs <target-directory>");
  process.exit(1);
}
if (existsSync(target) && readdirSync(target).length > 0) {
  console.error(`${target} exists and is not empty. Pick a new directory.`);
  process.exit(1);
}

const SKIP = new Set([
  "node_modules",
  ".svelte-kit",
  ".wrangler",
  "test-results",
  "paraglide",
  "cache",
  "scaffold.mjs",
]);
mkdirSync(target, { recursive: true });
cpSync(starter, target, {
  recursive: true,
  filter: (source) => !SKIP.has(source.split("/").at(-1) ?? ""),
});

// Dereference so the copy is real files even where the repo uses symlinks.
cpSync(join(root, ".agents"), join(target, ".agents"), { recursive: true, dereference: true });
cpSync(join(root, "AGENTS.md"), join(target, "AGENTS.md"), { dereference: true });
if (existsSync(join(root, "openapi.json"))) {
  cpSync(join(root, "openapi.json"), join(target, "openapi.json"));
}
symlinkSync(".agents", join(target, ".claude"));
symlinkSync("AGENTS.md", join(target, "CLAUDE.md"));
writeFileSync(
  join(target, "NEXT.md"),
  [
    "# Next steps",
    "",
    "1. `pnpm install`, then `pnpm gen && pnpm check`.",
    "2. Rename the project in `package.json` and `wrangler.jsonc`.",
    "3. Edit `AGENTS.md`: it is copied from the old repo and still names its routes and shims.",
    "4. Read `.agents/references/principles.md`, then `starter/README.md` for the port order.",
    "",
  ].join("\n")
);
console.log(`Created ${target}. Open NEXT.md.`);
