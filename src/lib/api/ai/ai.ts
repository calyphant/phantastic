import type { ApiClient } from "../client";

export class AiApi {
  constructor(private client: ApiClient) {}

  status() {
    return this.client.request<{
      available: boolean;
      default_model: string;
      thinking_model: string;
    }>("/ai/status");
  }
  quota() {
    return this.client.request<{
      tier: string;
      daily_limit: number;
      used_today: number;
      remaining: number;
      unlimited: boolean;
      resets_at: string;
    }>("/ai/quota");
  }

  generateSql(
    connectionId: string,
    body: { natural_language: string; use_thinking_model?: boolean }
  ) {
    return this.client.requestRaw(`/ai/${connectionId}/sql`, { method: "POST", body });
  }

  explain(connectionId: string, body: { sql: string; use_thinking_model?: boolean }) {
    return this.client.requestRaw(`/ai/${connectionId}/explain`, { method: "POST", body });
  }

  optimize(connectionId: string, body: { sql: string; use_thinking_model?: boolean }) {
    return this.client.request<{
      suggestions: {
        indexes: string[];
        rewrites: Array<{ original: string; improved: string; reason: string }>;
        warnings: string[];
      };
      model_used: string;
    }>(`/ai/${connectionId}/optimize`, { method: "POST", body });
  }
}
