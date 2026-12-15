import { describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { GovernancePolicyReadResponse } from "#lib/api/index.ts";
import { policyRead, policyReadWithExplicit } from "#lib/testing/api/fixtures/migrations.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./policy-view.fixture.svelte";

// Phase 6 task 49 (D20): the effective policy beside what this connection sets, field by field,
// with "Inherited" where the explicit policy is silent.

const show = (read: GovernancePolicyReadResponse) => render(Fixture, { read });

describe("policy view", () => {
  it("marks every field Inherited when the connection sets no policy", async () => {
    const screen = await show(policyRead);
    await expect
      .element(page.getByTestId("policy-field-review_required_risk_levels"))
      .toHaveTextContent("Destructive, Security sensitive");
    await expect
      .element(page.getByTestId("policy-inherited-review_required_risk_levels"))
      .toHaveTextContent("Inherited");
    await expect
      .element(page.getByTestId("policy-inherited-event_retention_days"))
      .toHaveTextContent("Inherited");
    await expect.element(page.getByTestId("policy-group-restore")).toBeVisible();
    await expectNoAxeViolations(screen.container);
  });

  it("shows the explicit value where the connection set one, Inherited where it did not", async () => {
    await show(policyReadWithExplicit);
    await expect
      .element(page.getByTestId("policy-field-review_required_risk_levels"))
      .toHaveTextContent("Destructive");
    await expect
      .element(page.getByTestId("policy-inherited-review_required_risk_levels"))
      .not.toBeInTheDocument();
    await expect
      .element(page.getByTestId("policy-field-backup_freshness_minutes"))
      .toHaveTextContent("60");
    await expect
      .element(page.getByTestId("policy-inherited-event_retention_days"))
      .toHaveTextContent("Inherited");
    await expect
      .element(page.getByTestId("policy-field-min_approvals_by_risk"))
      .toHaveTextContent("Destructive: 2");
  });
});
