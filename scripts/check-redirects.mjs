import { readFileSync } from "node:fs";

const checks = [
  {
    file: "src/routes/(app)/w/+page.server.ts",
    required: ["redirect(308, `/workspaces${url.search}`)"],
  },
  {
    file: "src/routes/(app)/w/[workspaceSlug]/settings/notifications/+page.server.ts",
    required: ["redirect(308, `/w/${params.workspaceSlug}/notifications`)"],
  },
  {
    file: "src/routes/(app)/w/[workspaceSlug]/migrations/promotion/+page.server.ts",
    required: [
      "redirect(308, `/w/${params.workspaceSlug}/settings/migrations/promotion${url.search}`)",
    ],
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
  throw new Error(`Redirect checks failed:\n${failures.map((f) => `- ${f}`).join("\n")}`);
}

console.log(`Redirect checks passed (${checks.length} files).`);
