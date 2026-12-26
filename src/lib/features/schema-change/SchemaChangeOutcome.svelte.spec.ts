import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-svelte";
import {
  appliedMigrationResult,
  blockedMigrationResult,
  needsReviewMigrationResult,
} from "#lib/testing/api/fixtures/query.ts";
import SchemaChangeOutcome from "./SchemaChangeOutcome.svelte";

describe("SchemaChangeOutcome", () => {
  it("renders applied, needs-review, blocked, and APPLY_LOCK_CONTENTION warning with migration link", async () => {
    const applied = render(SchemaChangeOutcome, {
      props: { result: appliedMigrationResult, migrationHref: (id) => `/m/${id}` },
    });
    await expect.element(applied.getByText("Change applied", { exact: true })).toBeVisible();
    applied.unmount();

    const review = render(SchemaChangeOutcome, {
      props: { result: needsReviewMigrationResult, migrationHref: (id) => `/m/${id}` },
    });
    await expect.element(review.getByRole("link")).toHaveAttribute("href", "/m/mig-0004");
    review.unmount();

    const blocked = render(SchemaChangeOutcome, {
      props: { result: blockedMigrationResult, migrationHref: (id) => `/m/${id}` },
    });
    await expect.element(blocked.getByText(/Create a backup before applying/)).toBeVisible();
    blocked.unmount();

    const lock = render(SchemaChangeOutcome, {
      props: {
        result: {
          ...blockedMigrationResult,
          code: "APPLY_LOCK_CONTENTION",
          message: "Lock held",
        },
        migrationHref: (id) => `/m/${id}`,
      },
    });
    await expect.element(lock.getByText(/Never resend this SQL/)).toBeVisible();
  });
});
