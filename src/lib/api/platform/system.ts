import type { ApiClient } from "../client";

export class SystemApi {
  constructor(private client: ApiClient) {}

  health() {
    return this.client.request<{ status: "ok"; env: string }>("/health");
  }

  readiness() {
    return this.client.request<{
      status: "ok" | "degraded";
      checks: { database: string; redis: string };
      version: string;
      environment: string;
    }>("/health/ready");
  }

  metrics() {
    return this.client.request<string>("/metrics", { responseType: "text" });
  }
}
