import { existsSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";

const plan = readFileSync("plan/migrations/migrations-capabilities-route-plan.md", "utf8");
const todo = readFileSync("plan/migrations/todo.md", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

const plannedRouteFiles = [
  ...plan.matchAll(/\| `(src\/routes\/[^`]+\+page\.svelte)`\s+\| `([^`]+)`/g),
].map(([, file, route]) => ({ file, route }));
assert.equal(
  plannedRouteFiles.length,
  9,
  "the route plan tracks the nine migrations route files needed for the domain"
);

for (const { file, route } of plannedRouteFiles) {
  assert.ok(file.includes("[workspaceSlug]"), `${file} uses canonical [workspaceSlug] param`);
  assert.ok(!file.includes("[connId]"), `${file} does not use legacy [connId] param`);
  if (route.includes("/connections/"))
    assert.ok(file.includes("[connectionId]"), `${file} uses canonical [connectionId] param`);
}

const missingRoutes = plannedRouteFiles.filter(({ file }) => !existsSync(file));
if (missingRoutes.length > 0) {
  for (const { file } of missingRoutes) {
    assert.ok(
      todo.includes(file),
      `${file} is explicitly tracked in plan/migrations/todo.md until implemented`
    );
  }
}

assert.ok(
  packageJson.scripts["test:migrations-routes"],
  "package.json registers test:migrations-routes"
);
assert.ok(
  packageJson.scripts["test:migrations"].includes("npm run test:migrations-routes"),
  "test:migrations runs test:migrations-routes"
);
