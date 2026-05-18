import type { ApiClient } from "../client";
import type {
  ApiFailure,
  MonitoringApplyRecommendationRequest,
  MonitoringApplyRecommendationResponse,
  MonitoringAvailabilityInput,
  MonitoringAvailabilityState,
  MonitoringBloatResponse,
  MonitoringCacheResponse,
  MonitoringConnectionsResponse,
  MonitoringFailureKind,
  MonitoringIndexesResponse,
  MonitoringLocksResponse,
  MonitoringOverviewResponse,
  MonitoringQueriesQuery,
  MonitoringQueriesResponse,
  MonitoringRecommendationsQuery,
  MonitoringRecommendationsResponse,
  MonitoringTablesResponse,
  MonitoringValidationResult,
} from "../types";

export type {
  MonitoringApplyRecommendationRequest,
  MonitoringApplyRecommendationResponse,
  MonitoringAvailabilityInput,
  MonitoringAvailabilityState,
  MonitoringBloatMetric,
  MonitoringBloatResponse,
  MonitoringCacheResponse,
  MonitoringConnectionsResponse,
  MonitoringFailureKind,
  MonitoringIndexMetric,
  MonitoringIndexesResponse,
  MonitoringLockMetric,
  MonitoringLocksResponse,
  MonitoringOverviewResponse,
  MonitoringQueriesQuery,
  MonitoringQueriesResponse,
  MonitoringQueryMetric,
  MonitoringRecommendation,
  MonitoringRecommendationsQuery,
  MonitoringRecommendationsResponse,
  MonitoringSchemaQuery,
  MonitoringTablesResponse,
  MonitoringTableMetric,
  MonitoringValidationResult,
} from "../types";

function pathPart(value: string): string {
  return encodeURIComponent(value);
}

type ApiQueryParams = Record<
  string,
  string | number | boolean | Array<string | number | boolean> | null | undefined
>;

function apiQueryParams<T extends object>(query: T | undefined): ApiQueryParams | undefined {
  return query as ApiQueryParams | undefined;
}

export class MonitoringApi {
  constructor(private client: ApiClient) {}

  overview(connectionId: string, schema_name = "public") {
    return this.client.request<MonitoringOverviewResponse>(
      `/monitoring/${pathPart(connectionId)}/overview`,
      { query: { schema_name } }
    );
  }

  tables(connectionId: string, schema_name = "public") {
    return this.client.request<MonitoringTablesResponse>(
      `/monitoring/${pathPart(connectionId)}/tables`,
      { query: { schema_name } }
    );
  }

  indexes(connectionId: string, schema_name = "public") {
    return this.client.request<MonitoringIndexesResponse>(
      `/monitoring/${pathPart(connectionId)}/indexes`,
      { query: { schema_name } }
    );
  }

  queries(connectionId: string, query?: MonitoringQueriesQuery) {
    return this.client.request<MonitoringQueriesResponse>(
      `/monitoring/${pathPart(connectionId)}/queries`,
      { query: apiQueryParams(query) }
    );
  }

  locks(connectionId: string) {
    return this.client.request<MonitoringLocksResponse>(
      `/monitoring/${pathPart(connectionId)}/locks`
    );
  }

  connections(connectionId: string) {
    return this.client.request<MonitoringConnectionsResponse>(
      `/monitoring/${pathPart(connectionId)}/connections`
    );
  }

  cache(connectionId: string) {
    return this.client.request<MonitoringCacheResponse>(
      `/monitoring/${pathPart(connectionId)}/cache`
    );
  }

  bloat(connectionId: string, schema_name = "public") {
    return this.client.request<MonitoringBloatResponse>(
      `/monitoring/${pathPart(connectionId)}/bloat`,
      { query: { schema_name } }
    );
  }

  recommendations(connectionId: string, query?: MonitoringRecommendationsQuery) {
    return this.client.request<MonitoringRecommendationsResponse>(
      `/monitoring/${pathPart(connectionId)}/recommendations`,
      {
        method: "POST",
        query: apiQueryParams(query),
      }
    );
  }

  applyRecommendation(connectionId: string, body: MonitoringApplyRecommendationRequest) {
    return this.client.request<MonitoringApplyRecommendationResponse>(
      `/monitoring/${pathPart(connectionId)}/recommendations/apply`,
      {
        method: "POST",
        body,
      }
    );
  }

  classifyMonitoringAvailability(input: MonitoringAvailabilityInput): MonitoringAvailabilityState {
    if (input.restricted === true) return "warning";
    if (input.monitoring_available === false) return "warning";
    return "success";
  }

  validateQueriesInput(query?: MonitoringQueriesQuery): MonitoringValidationResult {
    const errors: string[] = [];
    if (!query) return { valid: true, errors };
    if (query.min_ms != null && query.min_ms < 0) {
      errors.push("min_ms must be zero or greater.");
    }
    if (query.limit != null && (query.limit < 1 || query.limit > 100)) {
      errors.push("limit must be between 1 and 100.");
    }
    return { valid: errors.length === 0, errors };
  }

  validateRecommendationsQuery(query?: MonitoringRecommendationsQuery): MonitoringValidationResult {
    const errors: string[] = [];
    if (!query) return { valid: true, errors };
    if (query.min_ms != null && query.min_ms < 0) {
      errors.push("min_ms must be zero or greater.");
    }
    return { valid: errors.length === 0, errors };
  }

  validateApplyRecommendationInput(
    input: Pick<MonitoringApplyRecommendationRequest, "sql" | "label">
  ): MonitoringValidationResult {
    const errors: string[] = [];
    if (!input.sql.trim()) errors.push("sql is required.");
    if (!input.label.trim()) errors.push("label is required.");
    return { valid: errors.length === 0, errors };
  }

  classifyFailure(failure: ApiFailure): MonitoringFailureKind {
    if (failure.meta.status === 429) return "rate_limited";
    if (failure.meta.status === 404) return "not_found";
    if (failure.meta.status === 403) return "insufficient_privileges";
    if (failure.meta.status === 422 || failure.meta.status === 400) return "validation_error";
    return "unknown";
  }
}
