import { readFileSync } from "node:fs";

const checks = [
  {
    file: "src/routes/(app)/settings/+page.server.ts",
    required: ['redirect(308, `/settings/profile${url.search}`)'],
  },
  {
    file: "src/routes/(app)/w/+page.server.ts",
    required: ['redirect(308, `/workspaces${url.search}`)'],
  },
  {
    file: "src/routes/(app)/w/[workspaceSlug]/settings/+page.server.ts",
    required: ['redirect(308, `/w/${params.workspaceSlug}/settings/general${url.search}`)'],
  },
  {
    file: "src/routes/billing/+page.server.ts",
    required: ['redirect(308, `/workspaces${url.search}`)'],
  },
];

const failures = [];

for (const check of checks) {
  const source = readFileSync(check.file, "utf8");
  for (const expected of check.required) {
    if (!source.includes(expected)) {
      failures.push(`${check.file} is missing: ${expected}`);
    }
  }
}

if (failures.length > 0) {
  console.error("Redirect checks failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(`Redirect checks passed (${checks.length} files).`);
