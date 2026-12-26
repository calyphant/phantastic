import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-svelte";
import { createApiClient } from "#lib/api/index.ts";
import {
  CONNECTION_ID,
  aiChatSession,
  aiChatSessionList,
  aiContextTaskResponse,
  aiOptimizeResponse,
  aiQuotaLow,
  aiSchemaChangePreview,
  aiSqlMigrationResponse,
  aiStatusAvailable,
  aiStatusNoChat,
} from "#lib/testing/api/fixtures/ai.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { sseResponse } from "#lib/testing/realtime/sse-stream.ts";
import AiPanelFixture from "./ai-panel.fixture.svelte";
import { AiState } from "./state.svelte.ts";

const client = createApiClient({ baseUrl: globalThis.location.origin });

function mockAiBase() {
  worker.use(
    http.get("*/api/v1/ai/quota", () => HttpResponse.json(aiQuotaLow)),
    http.post(`*/api/v1/ai/${CONNECTION_ID}/sql`, () =>
      sseResponse([{ type: "chunk", text: "SELECT id FROM users;" }, { type: "done" }])
    ),
    http.post(`*/api/v1/ai/${CONNECTION_ID}/optimize`, () => HttpResponse.json(aiOptimizeResponse)),
    http.post(`*/api/v1/ai/${CONNECTION_ID}/task`, () => HttpResponse.json(aiContextTaskResponse)),
    http.post(`*/api/v1/ai/${CONNECTION_ID}/task/stream`, () =>
      sseResponse([{ type: "chunk", text: "Streamed insight." }, { type: "done" }])
    ),
    http.get(`*/api/v1/ai/${CONNECTION_ID}/chat/sessions`, () =>
      HttpResponse.json(aiChatSessionList)
    ),
    http.get("*/api/v1/ai/chat/sessions", () => HttpResponse.json(aiChatSessionList)),
    http.post(`*/api/v1/ai/${CONNECTION_ID}/chat/sessions`, () =>
      HttpResponse.json(aiChatSession, { status: 201 })
    ),
    http.post(`*/api/v1/ai/${CONNECTION_ID}/schema-change`, () =>
      HttpResponse.json(aiSchemaChangePreview)
    ),
    http.post(`*/api/v1/ai/${CONNECTION_ID}/sql/migration`, () =>
      HttpResponse.json(aiSqlMigrationResponse)
    )
  );
}

describe("AiPanel UI tabs", () => {
  it("hides Chat when chat_enabled is false, hides Changes without canRegister, and disables thinking below 3 units", async () => {
    worker.use(http.get("*/api/v1/ai/status", () => HttpResponse.json(aiStatusNoChat)));
    mockAiBase();
    const ai = new AiState();
    await ai.loadStatus(client);
    ai.setContext({ connectionId: CONNECTION_ID, surface: "query", sql: "SELECT 1;" });

    const screen = render(AiPanelFixture, {
      props: {
        workspaceClient: client,
        accountClient: client,
        connectionId: CONNECTION_ID,
        ai,
        canRegister: false,
      },
    });
    await expect.element(screen.getByText(/2 of 10 left today/)).toBeVisible();
    await expect.element(screen.getByRole("tab", { name: "Chat" })).not.toBeInTheDocument();
    await expect.element(screen.getByRole("tab", { name: "Changes" })).not.toBeInTheDocument();
    await expect.element(screen.getByRole("switch")).toBeDisabled();
    screen.unmount();
  });

  it("streams NL->SQL, runs Optimize, structured and streamed ContextTask, Chat, and Changes dry-run", async () => {
    worker.use(http.get("*/api/v1/ai/status", () => HttpResponse.json(aiStatusAvailable)));
    mockAiBase();
    const ai = new AiState();
    await ai.loadStatus(client);
    ai.setContext({ connectionId: CONNECTION_ID, surface: "query", sql: "SELECT * FROM orders;" });

    const screen = render(AiPanelFixture, {
      props: {
        workspaceClient: client,
        accountClient: client,
        connectionId: CONNECTION_ID,
        ai,
        canRegister: true,
      },
    });

    await screen.getByRole("button", { name: "Optimize query" }).click();
    await expect.element(screen.getByText(/CREATE INDEX idx_orders_user_id/)).toBeVisible();

    await screen.getByRole("button", { name: "Stream analysis" }).click();
    await expect.element(screen.getByText("Streamed insight.")).toBeVisible();

    await screen.getByRole("button", { name: "Analyze results" }).click();
    await expect
      .element(screen.getByText("Revenue grew steadily across the period."))
      .toBeVisible();

    await screen.getByRole("tab", { name: "Chat" }).click();
    await expect.element(screen.getByRole("button", { name: "New chat" })).toBeVisible();

    await screen.getByRole("tab", { name: "Changes" }).click();
    await screen.getByLabelText("Table").fill("users");
    await screen.getByLabelText("Column").fill("note");
    await screen.getByRole("button", { name: "Preview change" }).click();
    await expect
      .element(screen.getByRole("button", { name: "Register as pending migration" }))
      .toBeVisible();
    screen.unmount();
  });

  it("keeps the confirmation dialog open with the fresh token when register returns a re-challenge", async () => {
    worker.use(http.get("*/api/v1/ai/status", () => HttpResponse.json(aiStatusAvailable)));
    mockAiBase();
    const seenTokens: Array<string | null> = [];
    let call = 0;
    worker.use(
      http.post(`*/api/v1/ai/${CONNECTION_ID}/schema-change`, async ({ request }) => {
        const body = (await request.json()) as { dry_run?: boolean; confirm_token?: string | null };
        if (body.dry_run) return HttpResponse.json(aiSchemaChangePreview);
        seenTokens.push(body.confirm_token ?? null);
        call += 1;
        if (call === 1) {
          return HttpResponse.json({
            status: "needs-review",
            message: "Confirm change",
            warnings: [
              {
                code: "CONFIRMATION_CHALLENGE",
                confirm_token: "tok-1",
                expires_in_seconds: 300,
              },
            ],
            risk_level: "risky",
            risk_reasons: ["Modifies schema"],
          });
        }
        if (call === 2) {
          return HttpResponse.json({
            status: "needs-review",
            message: "Confirm again",
            warnings: [
              {
                code: "CONFIRMATION_CHALLENGE",
                confirm_token: "tok-2",
                expires_in_seconds: 300,
              },
            ],
            risk_level: "risky",
            risk_reasons: ["Fresh token required"],
          });
        }
        return HttpResponse.json({
          status: "pending",
          migration_id: "mig-123",
          migration_label: "add note",
          message: "Registered",
        });
      })
    );

    const ai = new AiState();
    await ai.loadStatus(client);
    ai.setContext({ connectionId: CONNECTION_ID, surface: "schema" });
    const screen = render(AiPanelFixture, {
      props: {
        workspaceClient: client,
        accountClient: client,
        connectionId: CONNECTION_ID,
        ai,
        canRegister: true,
      },
    });

    await screen.getByRole("tab", { name: "Changes" }).click();
    await screen.getByLabelText("Table").fill("users");
    await screen.getByLabelText("Column").fill("note");
    await screen.getByRole("button", { name: "Preview change" }).click();
    await screen.getByRole("button", { name: "Register as pending migration" }).click();

    const dialog = screen.getByRole("alertdialog");
    await expect.element(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Register as pending migration" }).click();
    await expect.element(dialog).toBeVisible();
    await expect.element(dialog.getByText(/Fresh token required/)).toBeVisible();

    await dialog.getByRole("button", { name: "Register as pending migration" }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(seenTokens).toEqual([null, "tok-1", "tok-2"]);
    screen.unmount();
  });
});
