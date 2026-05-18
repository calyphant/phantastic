import type { ApiClient } from "../client";
import type {
  ApiFailure,
  SystemFailureKind,
  SystemHealthResponse,
  SystemReadinessHealth,
  SystemReadinessResponse,
} from "../types";

export type {
  SystemFailureKind,
  SystemHealthResponse,
  SystemReadinessChecks,
  SystemReadinessHealth,
  SystemReadinessResponse,
  SystemReadinessStatus,
} from "../types";

export class SystemApi {
  constructor(private client: ApiClient) {}

  health() {
    return this.client.request<SystemHealthResponse>("/health");
  }

  readiness() {
    return this.client.request<SystemReadinessResponse>("/health/ready", {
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

  classifyReadiness(readiness: Pick<SystemReadinessResponse, "status">): SystemReadinessHealth {
    return readiness.status === "ok" ? "healthy" : "degraded";
  }

  classifyFailure(failure: ApiFailure): SystemFailureKind {
    if (failure.meta.status === 503) return "service_unavailable";
    return "unknown";
  }
}
