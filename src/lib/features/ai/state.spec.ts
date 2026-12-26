import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { createApiClient } from "#lib/api/index.ts";
import {
  aiQuotaExhausted,
  aiQuotaHealthy,
  aiQuotaLow,
  aiStatusAvailable,
  aiStatusNoChat,
  aiStatusUnavailable,
} from "#lib/testing/api/fixtures/ai.ts";
import { server } from "#lib/testing/api/server.ts";
import { AiState } from "./state.svelte.ts";

const client = createApiClient({ baseUrl: "http://api.test" });

describe("AiState", () => {
  it("fails closed when status unavailable and hides chat when chat_enabled is false", async () => {
    server.use(
      http.get("http://api.test/api/v1/ai/status", () => HttpResponse.json(aiStatusUnavailable))
    );
    const s = new AiState();
    await s.loadStatus(client);
    expect(s.available).toBe(false);
    expect(s.chatEnabled).toBe(false);
    expect(s.canSendRequest).toBe(false);

    server.use(
      http.get("http://api.test/api/v1/ai/status", () => HttpResponse.json(aiStatusNoChat))
    );
    await s.loadStatus(client);
    expect(s.available).toBe(true);
    expect(s.chatEnabled).toBe(false);
    s.requestOpen({ tab: "chat" });
    expect(s.requestedTab).toBe("ask");
  });

  it("manages quota, disables thinking below 3 units, disables send at 0, and honours Retry-After", async () => {
    server.use(
      http.get("http://api.test/api/v1/ai/status", () => HttpResponse.json(aiStatusAvailable))
    );
    let quotaBody = aiQuotaHealthy;
    server.use(http.get("http://api.test/api/v1/ai/quota", () => HttpResponse.json(quotaBody)));

    const s = new AiState();
    await s.loadStatus(client);
    await s.refreshQuota(client);
    expect(s.canUseThinking).toBe(true);
    s.useThinkingModel = true;
    expect(s.activeThinking).toBe(true);

    quotaBody = aiQuotaLow;
    await s.refreshQuota(client);
    expect(s.canUseThinking).toBe(false);
    expect(s.useThinkingModel).toBe(false);
    expect(s.canSendRequest).toBe(true);

    quotaBody = aiQuotaExhausted;
    await s.refreshQuota(client);
    expect(s.canSendRequest).toBe(false);

    s.startCooldown(5);
    expect(s.retryAfterSeconds).toBe(5);
    expect(s.canSendRequest).toBe(false);

    s.startCooldown(Number.NaN);
    expect(s.retryAfterSeconds).toBe(5);
    expect(s.schemaCacheReady).toBe(false);
    s.dispose();
  });
});
