import { existsSync, readdirSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";

const packageJson = JSON.parse(readFileSync("package.json", "utf8"));
const stateDir = "src/lib/stores/migrations";
const hasStateDir = existsSync(stateDir);
const files = hasStateDir ? readdirSync(stateDir, { recursive: true }).map(String) : [];
const implementationFiles = files.filter(
  (file) => /\.svelte\.ts$/.test(file) || (/\.ts$/.test(file) && !/\.test\.ts$/.test(file))
);
const testFiles = files.filter((file) => /\.test\.ts$/.test(file));

if (implementationFiles.length > 0) {
  assert.ok(testFiles.length > 0, "migration state implementations must ship with state tests");
}

assert.ok(
  packageJson.scripts["test:migrations-state"],
  "package.json registers test:migrations-state"
);
assert.ok(
  packageJson.scripts["test:migrations"].includes("npm run test:migrations-state"),
  "test:migrations runs test:migrations-state"
);
