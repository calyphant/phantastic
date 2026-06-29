import type { ApiClient } from "../client";
import { detailText } from "../errors";
import type {
  ApiFailure,
  ApiResult,
  ConnectionCreateFailureType,
  ConnectionCreateRequest,
  ConnectionDeleteFailureType,
  ConnectionHeartbeatFailureType,
  ConnectionListFailureType,
  ConnectionListParams,
  ConnectionListResponse,
  ConnectionPingFailureType,
  ConnectionPingResponse,
  ConnectionRefreshFailureType,
  ConnectionResponse,
  ConnectionRetryBaselineFailureType,
  ConnectionReonboardBaselineFailureType,
  ConnectionReonboardBaselineRequest,
  ConnectionTestFailureType,
  ConnectionTestRequest,
  ConnectionTestResponse,
  ConnectionUpdateFailureType,
  ConnectionUpdateRequest,
  ConnectionHeartbeatResponse,
  ValidationResult,
  ConnectionFailureType,
} from "../types";

const CONNECTIONS_BASE = "/connections";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class ConnectionApi {
  constructor(private readonly client: ApiClient) {}

  test(
    url: string,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<ConnectionTestResponse>> {
    return this.testConnection({ url }, credential, signal);
  }

  create(
    body: ConnectionCreateRequest,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<ConnectionResponse>> {
    return this.createConnection(body, credential, signal);
  }

  list(
    params: ConnectionListParams = {},
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<ConnectionListResponse>> {
    return this.listConnections(params, credential, signal);
  }

  get(
    connectionId: string,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<ConnectionResponse>> {
    return this.getConnection(connectionId, credential, signal);
  }

  update(
    connectionId: string,
    body: ConnectionUpdateRequest,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<ConnectionResponse>> {
    return this.updateConnection(connectionId, body, credential, signal);
  }

  delete(
    connectionId: string,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<void>> {
    return this.deleteConnection(connectionId, credential, signal);
  }

  ping(
    connectionId: string,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<ConnectionPingResponse>> {
    return this.pingConnection(connectionId, credential, signal);
  }

  heartbeat(
    connectionId: string,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<ConnectionHeartbeatResponse>> {
    return this.heartbeatConnection(connectionId, credential, signal);
  }

  refresh(
    connectionId: string,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<ConnectionResponse>> {
    return this.refreshConnection(connectionId, credential, signal);
  }

  testConnection(
    body: ConnectionTestRequest,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<ConnectionTestResponse>> {
    const validation = validateTestConnectionInput(body);
    if (!validation.valid)
      return Promise.resolve(validationFailure<ConnectionTestResponse>(validation.errors));

    return this.client.request<ConnectionTestResponse>(`${CONNECTIONS_BASE}/test`, {
      method: "POST",
      body,
      token: credential,
      auth: credential === undefined,
      signal,
      expectedStatuses: [200],
    });
  }

  createConnection(
    body: ConnectionCreateRequest,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<ConnectionResponse>> {
    const requestBody = compactConnectionCreateRequest(body);
    const validation = validateCreateConnectionInput(requestBody);
    if (!validation.valid)
      return Promise.resolve(validationFailure<ConnectionResponse>(validation.errors));

    return this.client.request<ConnectionResponse>(CONNECTIONS_BASE, {
      method: "POST",
      body: requestBody,
      token: credential,
      auth: credential === undefined,
      signal,
      expectedStatuses: [201],
    });
  }

  listConnections(
    params: ConnectionListParams = {},
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<ConnectionListResponse>> {
    const validation = validateListConnectionsInput(params);
    if (!validation.valid)
      return Promise.resolve(validationFailure<ConnectionListResponse>(validation.errors));

    return this.client.request<ConnectionListResponse>(
      `${CONNECTIONS_BASE}${connectionListQuery(params)}`,
      {
        method: "GET",
        token: credential,
        auth: credential === undefined,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  getConnection(
    connectionId: string,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<ConnectionResponse>> {
    const validation = validateConnectionIdInput(connectionId);
    if (!validation.valid)
      return Promise.resolve(validationFailure<ConnectionResponse>(validation.errors));

    return this.client.request<ConnectionResponse>(
      `${CONNECTIONS_BASE}/${encodeURIComponent(connectionId)}`,
      {
        method: "GET",
        token: credential,
        auth: credential === undefined,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  updateConnection(
    connectionId: string,
    body: ConnectionUpdateRequest,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<ConnectionResponse>> {
    const requestBody = compactConnectionUpdateRequest(body);
    const validation = mergeValidationResults(
      validateConnectionIdInput(connectionId),
      validateUpdateConnectionInput(requestBody)
    );
    if (!validation.valid)
      return Promise.resolve(validationFailure<ConnectionResponse>(validation.errors));

    return this.client.request<ConnectionResponse>(
      `${CONNECTIONS_BASE}/${encodeURIComponent(connectionId)}`,
      {
        method: "PATCH",
        body: requestBody,
        token: credential,
        auth: credential === undefined,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  deleteConnection(
    connectionId: string,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<void>> {
    const validation = validateConnectionIdInput(connectionId);
    if (!validation.valid) return Promise.resolve(validationFailure<void>(validation.errors));

    return this.client.request<void>(`${CONNECTIONS_BASE}/${encodeURIComponent(connectionId)}`, {
      method: "DELETE",
      token: credential,
      auth: credential === undefined,
      signal,
      expectedStatuses: [204],
    });
  }

  pingConnection(
    connectionId: string,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<ConnectionPingResponse>> {
    return this.connectionPostNoBody<ConnectionPingResponse>(
      connectionId,
      "ping",
      [200],
      credential,
      signal
    );
  }

  heartbeatConnection(
    connectionId: string,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<ConnectionHeartbeatResponse>> {
    return this.connectionPostNoBody<ConnectionHeartbeatResponse>(
      connectionId,
      "heartbeat",
      [202],
      credential,
      signal
    );
  }

  refreshConnection(
    connectionId: string,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<ConnectionResponse>> {
    return this.connectionPostNoBody<ConnectionResponse>(
      connectionId,
      "refresh",
      [200],
      credential,
      signal
    );
  }

  retryBaseline(
    connectionId: string,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<ConnectionResponse>> {
    return this.connectionPostNoBody<ConnectionResponse>(
      connectionId,
      "baseline/retry",
      [200],
      credential,
      signal
    );
  }

  reonboardBaseline(
    connectionId: string,
    body: ConnectionReonboardBaselineRequest,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<ConnectionResponse>> {
    const validation = mergeValidationResults(
      validateConnectionIdInput(connectionId),
      validateReonboardBaselineInput(body)
    );
    if (!validation.valid)
      return Promise.resolve(validationFailure<ConnectionResponse>(validation.errors));

    return this.client.request<ConnectionResponse>(
      `${CONNECTIONS_BASE}/${encodeURIComponent(connectionId)}/baseline/reonboard`,
      {
        method: "POST",
        body,
        token: credential,
        auth: credential === undefined,
        signal,
        expectedStatuses: [200, 409],
      }
    );
  }

  classifyTestResult(result: ConnectionTestResponse): "success" | "warning" | "error" {
    if (!result.success) return "error";
    if (
      result.was_sleeping ||
      (result.capabilities?.privileges?.privilege_warnings.length ?? 0) > 0
    ) {
      return "warning";
    }
    return "success";
  }

  classifyFailure(
    failure: ApiFailure
  ): "keep_alive_forbidden" | "connection_conflict" | ConnectionFailureType {
    const createFailure = this.classifyCreateFailure(failure);
    if (createFailure === "keep_alive_tier_required") return "keep_alive_forbidden";
    if (createFailure === "duplicate_connection") return "connection_conflict";
    return createFailure;
  }

  classifyTestFailure(failure: ApiFailure): ConnectionTestFailureType {
    return classifyConnectionFailure(failure, {
      validation: true,
      shareGuest: true,
    }) as ConnectionTestFailureType;
  }
  classifyCreateFailure(failure: ApiFailure): ConnectionCreateFailureType {
    return classifyConnectionFailure(failure, {
      validation: true,
      shareGuest: true,
      duplicate: true,
      keepAliveTier: true,
      connectionTest: true,
    }) as ConnectionCreateFailureType;
  }
  classifyListFailure(failure: ApiFailure): ConnectionListFailureType {
    return classifyConnectionFailure(failure, {
      validation: true,
      workspaceContext: true,
    }) as ConnectionListFailureType;
  }
  classifyGetFailure(failure: ApiFailure): ConnectionListFailureType {
    return classifyConnectionFailure(failure, { notFound: true }) as ConnectionListFailureType;
  }
  classifyUpdateFailure(failure: ApiFailure): ConnectionUpdateFailureType {
    return classifyConnectionFailure(failure, {
      validation: true,
      shareGuest: true,
      insufficientRole: true,
      keepAliveTier: true,
      notFound: true,
      duplicate: true,
    }) as ConnectionUpdateFailureType;
  }
  classifyDeleteFailure(failure: ApiFailure): ConnectionDeleteFailureType {
    return classifyConnectionFailure(failure, {
      shareGuest: true,
      insufficientRole: true,
      notFound: true,
    }) as ConnectionDeleteFailureType;
  }
  classifyPingFailure(failure: ApiFailure): ConnectionPingFailureType {
    return classifyConnectionFailure(failure, {
      shareGuest: true,
      notFound: true,
    }) as ConnectionPingFailureType;
  }
  classifyHeartbeatFailure(failure: ApiFailure): ConnectionHeartbeatFailureType {
    return classifyConnectionFailure(failure, { notFound: true }) as ConnectionHeartbeatFailureType;
  }
  classifyRefreshFailure(failure: ApiFailure): ConnectionRefreshFailureType {
    return classifyConnectionFailure(failure, {
      shareGuest: true,
      notFound: true,
    }) as ConnectionRefreshFailureType;
  }
  classifyRetryBaselineFailure(failure: ApiFailure): ConnectionRetryBaselineFailureType {
    return classifyConnectionFailure(failure, {
      shareGuest: true,
      insufficientRole: true,
      notFound: true,
    }) as ConnectionRetryBaselineFailureType;
  }
  classifyReonboardBaselineFailure(failure: ApiFailure): ConnectionReonboardBaselineFailureType {
    return classifyConnectionFailure(failure, {
      validation: true,
      shareGuest: true,
      insufficientRole: true,
      notFound: true,
      baselineConflict: true,
    }) as ConnectionReonboardBaselineFailureType;
  }

  private connectionPostNoBody<T>(
    connectionId: string,
    action: string,
    expectedStatuses: readonly number[],
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<T>> {
    const validation = validateConnectionIdInput(connectionId);
    if (!validation.valid) return Promise.resolve(validationFailure<T>(validation.errors));
    return this.client.request<T>(
      `${CONNECTIONS_BASE}/${encodeURIComponent(connectionId)}/${action}`,
      {
        method: "POST",
        token: credential,
        auth: credential === undefined,
        signal,
        expectedStatuses,
      }
    );
  }
}

interface ClassifierOptions {
  validation?: boolean;
  shareGuest?: boolean;
  insufficientRole?: boolean;
  keepAliveTier?: boolean;
  duplicate?: boolean;
  notFound?: boolean;
  workspaceContext?: boolean;
  connectionTest?: boolean;
  baselineConflict?: boolean;
}

function classifyConnectionFailure(
  failure: ApiFailure,
  options: ClassifierOptions
): ConnectionFailureType {
  const detail = detailText(failure.error.detail);
  if (failure.meta.status === 401 && detail === "Authorization header missing.")
    return "auth_missing";
  if (failure.meta.status === 401 && detail === "Token has expired.") return "token_expired";
  if (failure.meta.status === 401) return "auth_invalid";
  if (options.shareGuest && failure.meta.status === 403 && detail?.toLowerCase().includes("share"))
    return "share_guest_forbidden";
  if (
    options.keepAliveTier &&
    failure.meta.status === 403 &&
    detail?.toLowerCase().includes("keep-alive")
  )
    return "keep_alive_tier_required";
  if (options.insufficientRole && failure.meta.status === 403) return "insufficient_role";
  if (options.workspaceContext && failure.meta.status === 403) return "workspace_context_required";
  if (options.notFound && failure.meta.status === 404) return "connection_not_found";
  if (options.duplicate && failure.meta.status === 409) return "duplicate_connection";
  if (options.baselineConflict && failure.meta.status === 409) return "baseline_conflict";
  if (
    options.connectionTest &&
    failure.meta.status === 422 &&
    detail?.startsWith("Connection test failed:")
  )
    return "connection_test_failed";
  if (options.validation && failure.meta.status === 422) return "validation";
  return "unknown";
}

function connectionListQuery(params: ConnectionListParams): string {
  const query = new URLSearchParams();
  if (params.limit !== undefined) query.set("limit", String(params.limit));
  if (params.offset !== undefined) query.set("offset", String(params.offset));
  const value = query.toString();
  return value ? `?${value}` : "";
}

function compactConnectionCreateRequest(body: ConnectionCreateRequest): ConnectionCreateRequest {
  return Object.fromEntries(
    Object.entries(body).filter(([, value]) => value !== undefined)
  ) as ConnectionCreateRequest;
}

function compactConnectionUpdateRequest(body: ConnectionUpdateRequest): ConnectionUpdateRequest {
  return Object.fromEntries(
    Object.entries(body).filter(([, value]) => value !== undefined)
  ) as ConnectionUpdateRequest;
}

function validateTestConnectionInput(body: ConnectionTestRequest): ValidationResult {
  const errors: string[] = [];
  if (!body || typeof body.url !== "string" || body.url.trim().length === 0)
    errors.push("url is required");
  return { valid: errors.length === 0, errors };
}

function validateCreateConnectionInput(body: ConnectionCreateRequest): ValidationResult {
  const errors = validateTestConnectionInput(body).errors;
  if (typeof body.name !== "string" || body.name.trim().length < 1 || body.name.length > 120)
    errors.push("name must be 1-120 characters");
  validateKeepAliveFields(body, errors);
  return { valid: errors.length === 0, errors };
}

function validateUpdateConnectionInput(body: ConnectionUpdateRequest): ValidationResult {
  const errors: string[] = [];
  if (Object.keys(body as Record<string, unknown>).length === 0)
    errors.push("at least one field is required");
  if (
    body.name !== undefined &&
    (typeof body.name !== "string" || body.name.trim().length < 1 || body.name.length > 120)
  )
    errors.push("name must be 1-120 characters");
  validateKeepAliveFields(body, errors);
  return { valid: errors.length === 0, errors };
}

function validateKeepAliveFields(
  body: ConnectionCreateRequest | ConnectionUpdateRequest,
  errors: string[]
): void {
  if (body.keep_alive_enabled !== undefined && typeof body.keep_alive_enabled !== "boolean")
    errors.push("keep_alive_enabled must be boolean");
  if (
    body.keep_alive_interval_seconds !== undefined &&
    (!Number.isInteger(body.keep_alive_interval_seconds) ||
      body.keep_alive_interval_seconds < 60 ||
      body.keep_alive_interval_seconds > 3600)
  )
    errors.push("keep_alive_interval_seconds must be 60-3600");
}

function validateListConnectionsInput(params: ConnectionListParams): ValidationResult {
  const errors: string[] = [];
  if (
    params.limit !== undefined &&
    (!Number.isInteger(params.limit) || params.limit < 1 || params.limit > 100)
  )
    errors.push("limit must be 1-100");
  if (params.offset !== undefined && (!Number.isInteger(params.offset) || params.offset < 0))
    errors.push("offset must be >= 0");
  return { valid: errors.length === 0, errors };
}

function validateConnectionIdInput(connectionId: string): ValidationResult {
  const errors: string[] = [];
  if (typeof connectionId !== "string" || !UUID_PATTERN.test(connectionId))
    errors.push("connection_id must be a valid UUID");
  return { valid: errors.length === 0, errors };
}

function validateReonboardBaselineInput(
  body: ConnectionReonboardBaselineRequest
): ValidationResult {
  const errors: string[] = [];
  if (typeof body.reason !== "string" || body.reason.trim().length < 8 || body.reason.length > 2000)
    errors.push("reason must be 8-2000 non-whitespace characters");
  return { valid: errors.length === 0, errors };
}

function mergeValidationResults(...results: ValidationResult[]): ValidationResult {
  const errors = results.flatMap((result) => result.errors);
  return { valid: errors.length === 0, errors };
}

function validationFailure<T>(errors: string[]): ApiResult<T> {
  return {
    ok: false,
    error: { error: errors.join("; "), detail: errors.join("; "), status: 422 },
    meta: { status: 422, headers: new Headers(), contentType: "application/json" },
  };
}
