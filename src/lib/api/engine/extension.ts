import type { ApiClient } from "../client";
import { detailText } from "../errors";
import type {
  ApiFailure,
  ApiResult,
  ExtensionDetail,
  ExtensionEnableRequest,
  ExtensionFailureType,
  ExtensionInstallResult,
  ExtensionListResponse,
  ExtensionUninstallRequest,
  InstalledExtensionListResponse,
  ValidationResult,
} from "../types";

const EXTENSIONS_BASE = "/extensions";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EXTENSION_NAME_PATTERN = /^[\w-]+$/;
const SCHEMA_NAME_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const APPLY_MODES = new Set(["now", "pending", "review_required", "background", "queued"]);

export class ExtensionApi {
  constructor(private readonly client: ApiClient) {}

  list(
    connectionId: string,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<ExtensionListResponse>> {
    const validation = this.validateConnectionIdInput(connectionId);
    if (!validation.valid)
      return Promise.resolve(validationFailure<ExtensionListResponse>(validation.errors));

    return this.client.request<ExtensionListResponse>(
      `${EXTENSIONS_BASE}/${encodeURIComponent(connectionId)}`,
      {
        method: "GET",
        token: credential,
        auth: credential === undefined,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  listInstalled(
    connectionId: string,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<InstalledExtensionListResponse>> {
    const validation = this.validateConnectionIdInput(connectionId);
    if (!validation.valid) {
      return Promise.resolve(validationFailure<InstalledExtensionListResponse>(validation.errors));
    }

    return this.client.request<InstalledExtensionListResponse>(
      `${EXTENSIONS_BASE}/${encodeURIComponent(connectionId)}/installed`,
      {
        method: "GET",
        token: credential,
        auth: credential === undefined,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  get(
    connectionId: string,
    extensionName: string,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<ExtensionDetail>> {
    const validation = this.validateExtensionPathInput(connectionId, extensionName);
    if (!validation.valid)
      return Promise.resolve(validationFailure<ExtensionDetail>(validation.errors));

    return this.client.request<ExtensionDetail>(
      `${EXTENSIONS_BASE}/${encodeURIComponent(connectionId)}/${encodeURIComponent(extensionName)}`,
      {
        method: "GET",
        token: credential,
        auth: credential === undefined,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  enable(
    connectionId: string,
    body: ExtensionEnableRequest,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<ExtensionInstallResult>> {
    const requestBody = compactEnableRequest(body);
    const validation = this.validateEnableInput(requestBody, connectionId);
    if (!validation.valid)
      return Promise.resolve(validationFailure<ExtensionInstallResult>(validation.errors));

    return this.client.request<ExtensionInstallResult>(
      `${EXTENSIONS_BASE}/${encodeURIComponent(connectionId)}/enable`,
      {
        method: "POST",
        body: requestBody,
        token: credential,
        auth: credential === undefined,
        signal,
        expectedStatuses: [200, 201],
      }
    );
  }

  disable(
    connectionId: string,
    extensionName: string,
    body: ExtensionUninstallRequest | boolean = {},
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<ExtensionInstallResult>> {
    const requestBody = compactUninstallRequest(
      typeof body === "boolean" ? { cascade: body } : body
    );
    const validation = this.validateDisableInput(connectionId, extensionName, requestBody);
    if (!validation.valid)
      return Promise.resolve(validationFailure<ExtensionInstallResult>(validation.errors));

    return this.client.request<ExtensionInstallResult>(
      `${EXTENSIONS_BASE}/${encodeURIComponent(connectionId)}/${encodeURIComponent(extensionName)}`,
      {
        method: "DELETE",
        body: requestBody,
        token: credential,
        auth: credential === undefined,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  validateConnectionIdInput(connectionId: string): ValidationResult {
    if (!UUID_PATTERN.test(connectionId))
      return invalid("connection_id", "Connection ID must be a valid UUID.");
    return { valid: true, errors: [] };
  }

  validateExtensionPathInput(connectionId: string, extensionName: string): ValidationResult {
    const connectionValidation = this.validateConnectionIdInput(connectionId);
    if (!connectionValidation.valid) return connectionValidation;
    return validateExtensionName(extensionName);
  }

  validateEnableInput(body: ExtensionEnableRequest, connectionId?: string): ValidationResult {
    if (connectionId !== undefined) {
      const connectionValidation = this.validateConnectionIdInput(connectionId);
      if (!connectionValidation.valid) return connectionValidation;
    }
    const nameValidation = validateExtensionName(body.name);
    if (!nameValidation.valid) return nameValidation;
    if (body.schema_name !== undefined && !SCHEMA_NAME_PATTERN.test(body.schema_name)) {
      return invalid("schema_name", "Schema name must be a valid PostgreSQL identifier.");
    }
    return validateGovernanceFields(body);
  }

  validateDisableInput(
    connectionId: string,
    extensionName: string,
    body: ExtensionUninstallRequest = {}
  ): ValidationResult {
    const pathValidation = this.validateExtensionPathInput(connectionId, extensionName);
    if (!pathValidation.valid) return pathValidation;
    return validateGovernanceFields(body);
  }

  classifyFailure(failure: ApiFailure): ExtensionFailureType {
    if (failure.error.code === "UNAUTHENTICATED") return "unauthenticated";
    if (failure.error.code === "VALIDATION_ERROR") return "validation";
    if (failure.error.code === "INTERNAL_ERROR") return "internal_error";

    const detail = detailText(failure.error.detail);
    if (failure.error.status === 403 || detail === "Workspace context is required.")
      return "workspace_required";
    if (detail?.startsWith("Extension") && detail.endsWith("not found on this database server."))
      return "extension_not_found";
    if (failure.error.status === 404 || detail === "Connection not found.")
      return "connection_not_found";
    if (failure.error.status === 503 || detail?.startsWith("Database pool unreachable:")) {
      return "database_pool_unreachable";
    }
    return "unknown";
  }
}

function compactEnableRequest(body: ExtensionEnableRequest): ExtensionEnableRequest {
  return compactUndefined({
    name: body.name,
    schema_name: body.schema_name,
    extension_dependencies: body.extension_dependencies,
    dry_run: body.dry_run,
    apply_mode: body.apply_mode,
    base_schema_epoch: body.base_schema_epoch,
    confirmed: body.confirmed,
    confirm_token: body.confirm_token,
  });
}

function compactUninstallRequest(body: ExtensionUninstallRequest): ExtensionUninstallRequest {
  return compactUndefined({
    cascade: body.cascade,
    extension_dependencies: body.extension_dependencies,
    dry_run: body.dry_run,
    apply_mode: body.apply_mode,
    base_schema_epoch: body.base_schema_epoch,
    confirmed: body.confirmed,
    confirm_token: body.confirm_token,
  });
}

function compactUndefined<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T;
}

function validateExtensionName(extensionName: string): ValidationResult {
  if (!EXTENSION_NAME_PATTERN.test(extensionName)) {
    return invalid(
      "name",
      "Extension name may contain only letters, numbers, underscores, and dashes."
    );
  }
  return { valid: true, errors: [] };
}

function validateGovernanceFields(body: {
  apply_mode?: string | null;
  base_schema_epoch?: number | null;
}): ValidationResult {
  if (
    body.apply_mode !== undefined &&
    body.apply_mode !== null &&
    !APPLY_MODES.has(body.apply_mode)
  ) {
    return invalid("apply_mode", "Apply mode must match the backend extension contract.");
  }
  if (
    body.base_schema_epoch !== undefined &&
    body.base_schema_epoch !== null &&
    (!Number.isInteger(body.base_schema_epoch) || body.base_schema_epoch < 0)
  ) {
    return invalid("base_schema_epoch", "Base schema epoch must be a non-negative integer.");
  }
  return { valid: true, errors: [] };
}

function invalid(field: string, message: string): ValidationResult {
  return { valid: false, errors: [`${field}: ${message}`] };
}

function validationFailure<T>(errors: string[]): ApiResult<T> {
  return {
    ok: false,
    error: { error: errors.join(" "), detail: null, status: 422, code: "VALIDATION_ERROR" },
    meta: { status: 422, headers: new Headers(), contentType: "application/json" },
  };
}
