import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const backupsDoc = readFileSync("src/docs/api/backups.md", "utf8");
const backupsApi = readFileSync("src/lib/api/engine/backups.ts", "utf8");
const apiTypes = readFileSync("src/lib/api/types.ts", "utf8");
const apiIndex = readFileSync("src/lib/api/index.ts", "utf8");
const apiErrors = readFileSync("src/lib/api/errors.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

const routeContracts = [
  ["GET /{connection_id}", "getConnection", "BackupsListBackupsResponse", "200"],
  ["POST /{connection_id}", "createBackup", "BackupsCreateBackupRequest", "202"],
  [
    "POST /{connection_id}/{backup_id}/restore",
    "restoreBackup",
    "BackupsRestoreBackupRequest",
    "202",
  ],
  ["GET /restore/{job_id}/status", "getRestoreJobStatus", "BackupsRestoreJobStatusResponse", "200"],
  ["GET /{connection_id}/{backup_id}/download", "downloadBackup", "BackupsDownloadResponse", "200"],
  ["POST /{connection_id}/diff", "diffBackups", "BackupsDiffBackupsRequest", "200"],
  ["DELETE /{connection_id}/{backup_id}", "deleteBackup", "BackupsDeleteBackupResponse", "204"],
  ["POST /{connection_id}/schedule", "createOrUpdateSchedule", "BackupsScheduleRequest", "201"],
  ["GET /{connection_id}/schedule", "getSchedule", "BackupsScheduleResponse", "200"],
  ["DELETE /{connection_id}/schedule", "deleteSchedule", "BackupsDeleteScheduleResponse", "204"],
];

const documentedRoutes = [...backupsDoc.matchAll(/^##\s+([A-Z]+\s+[^\n]+)/gm)].map(
  ([, route]) => route
);
assert.deepEqual(
  documentedRoutes,
  routeContracts.map(([route]) => route),
  "Backups API docs and frontend route registry must stay in lockstep"
);

for (const [route, method, typeName, expectedStatus] of routeContracts) {
  assert.match(backupsDoc, new RegExp(`^## ${escapeRegExp(route)}$`, "m"), `doc includes ${route}`);
  assert.match(backupsApi, new RegExp(`\\n  ${method}\\(`), `BackupsApi includes ${method}`);
  assert.match(
    apiTypes,
    new RegExp(`(interface|type) ${typeName}\\b`),
    `types include ${typeName}`
  );
  assert.match(
    backupsApi,
    new RegExp(`expectedStatuses: \\[${expectedStatus}\\]`),
    `${method} expects ${expectedStatus}`
  );
}

for (const typeName of [
  "BackupsFormat",
  "BackupsStatus",
  "BackupsRestoreStrategy",
  "BackupsRestoreJobStatus",
  "BackupsBackupRecord",
  "BackupsRestorePhaseOneResult",
  "BackupsRestorePhaseTwoResult",
  "BackupsDiffBackupsResponse",
]) {
  assert.match(
    apiTypes,
    new RegExp(`(interface|type) ${typeName}\\b`),
    `types include ${typeName}`
  );
}

for (const status of [400, 402, 403, 404, 409, 422, 429]) {
  assert.match(
    apiTypes,
    new RegExp(`\\b${status}\\b`),
    `types include documented ${status} failure status`
  );
}

assert.match(
  apiIndex,
  /import \{ BackupsApi \} from "\.\/engine\/backups";/,
  "index imports BackupsApi"
);
assert.match(apiIndex, /engine:\s*\{\s*migrations: MigrationsApi;\s*extensions: ExtensionApi;\s*connections: ConnectionApi;\s*backups: BackupsApi;\s*\}/s, "index exposes engine.backups type");
assert.match(apiIndex, /backups: new BackupsApi\(client\)/, "factory creates engine.backups");
assert.match(apiIndex, /export \{[^}]*BackupsApi[^}]*\}/, "index exports BackupsApi");

assert.match(apiErrors, /status === 402/, "errors handle payment-required tier/quota failures");
assert.match(apiErrors, /status === 409/, "errors expose conflict detection helper");
assert.match(apiErrors, /status === 429/, "errors expose concurrency/rate-limit helper");

assert.ok(packageJson.scripts["test:backups-domain"], "package.json includes test:backups-domain");
assert.match(
  packageJson.scripts["test:backups-domain"],
  /scripts\/test-backups-domain-contract\.mjs/,
  "test:backups-domain runs this contract test"
);

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
