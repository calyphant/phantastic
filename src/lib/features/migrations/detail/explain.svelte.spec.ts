import { beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { migrationId } from "#lib/testing/api/fixtures/migrations.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./explain.fixture.svelte";

// Phase 6 task 38: the explanation is labelled advisory and says it changes nothing; the 429,
// 413, 502 and 503 answers are each worded.

let answer: () => Response;
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const refusal = (status: number, code: string) =>
  json(status, { code, error: code, detail: { code, message: code } });

beforeEach(() => {
  worker.use(
    sessionFresh(),
    handle(
      op.explainMigrationConflictsApiV1MigrationsConnectionIdMigrationIdExplainConflictsPost,
      () => answer()
    )
  );
});

const show = () =>
  render(Fixture, {
    workspaceId: workspaces.owner.id,
    connectionId: CONNECTION_ID,
    migrationId: migrationId(209),
  });

describe("explain with AI", () => {
  it("shows the explanation as advisory", async () => {
    answer = () =>
      json(200, {
        contract: "migration_conflict_ai_explanation.v1",
        migration_id: migrationId(209),
        connection_id: CONNECTION_ID,
        advisory: {
          advisory_only: true,
          contract: "migration_conflict_ai_explanation.v1",
          context_hash: "h",
          explanation: "Both migrations touch customers.email.",
          generated_at: "2026-12-08T00:00:00Z",
          generated_by: "ai",
          latency_ms: 10,
          model: null,
          model_version: null,
          retained_until: null,
        },
        safety: {
          can_approve: false,
          can_bypass_deterministic_recommendations: false,
          can_change_conflict_state: false,
          can_force_apply: false,
          can_modify_sql: false,
          input_sanitized: true,
          sql_bounded_and_redacted: true,
        },
      });
    const screen = await show();
    await page.getByTestId("explain-send").click();
    const shown = page.getByTestId("explain-answer");
    await expect.element(shown).toHaveTextContent("Both migrations touch customers.email.");
    await expect.element(shown).toHaveTextContent("Advisory");
    await expect.element(shown).toHaveTextContent("changes nothing");
    await expectNoAxeViolations(screen.container);
  });

  it.each([
    [429, "AI_QUOTA_EXHAUSTED", /quota is used up/],
    [413, "AI_CONTEXT_TOO_LARGE", /too large/],
    [502, "AI_PROVIDER_ERROR", /did not answer/],
    [503, "AI_DISABLED", /turned off or unavailable/],
  ])("words a %i", async (status, code, words) => {
    answer = () => refusal(status, code);
    await show();
    await page.getByTestId("explain-send").click();
    await expect.element(page.getByTestId("explain-problem")).toHaveTextContent(words);
  });
});
