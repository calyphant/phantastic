import type { ApiClient } from "../client";
import type { ApiFailure } from "../types";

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
    }>("/health/ready", {
      expectedStatuses: [200, 503],
      successLevelByStatus: {
        200: "success",
        503: "warning",
      },
    });
  }

  metrics() {
    return this.client.request<string>("/metrics", { responseType: "text" });
  }

  classifyReadiness(readiness: { status: "ok" | "degraded" }): "healthy" | "degraded" {
    return readiness.status === "ok" ? "healthy" : "degraded";
  }

  classifyFailure(failure: ApiFailure): "service_unavailable" | "unknown" {
    if (failure.meta.status === 503) return "service_unavailable";
    return "unknown";
  }
}
