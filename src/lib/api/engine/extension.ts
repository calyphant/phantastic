import { stripLegacySaveAsMigration } from "../schema-change";
import type { ApiClient } from "../client";
import type {
  ApiFailure,
  ApiResult,
  ExtensionDisableMutationResponse,
  ExtensionDisableRequest,
  ExtensionFailureKind,
  ExtensionInfo,
  ExtensionListResponse,
  ExtensionMetadataCompleteness,
  ExtensionMutationResponse,
  ExtensionValidationResult,
  ExtensionEnableRequest,
  InstalledExtensionsResponse,
} from "../types";

export type {
  ExtensionDisableMutationResponse,
  ExtensionDisableRequest,
  ExtensionEnableRequest,
  ExtensionFailureKind,
  ExtensionMetadataCompleteness,
  ExtensionMutationResponse,
  ExtensionValidationResult,
} from "../types";

function pathPart(value: string): string {
  return encodeURIComponent(value);
}

function validExtensionName(value: string): boolean {
  return /^[\w-]+$/.test(value);
}

function validSchemaName(value: string): boolean {
  return /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(value);
}

export class ExtensionApi {
  constructor(private client: ApiClient) {}

  list(connectionId: string): Promise<ApiResult<ExtensionListResponse>> {
    return this.client.request(`/extensions/${pathPart(connectionId)}`);
  }

  installed(connectionId: string): Promise<ApiResult<InstalledExtensionsResponse>> {
    return this.client.request(`/extensions/${pathPart(connectionId)}/installed`);
  }

  get(connectionId: string, extensionName: string): Promise<ApiResult<ExtensionInfo>> {
    return this.client.request(`/extensions/${pathPart(connectionId)}/${pathPart(extensionName)}`);
  }

  enable<T = ExtensionMutationResponse>(
    connectionId: string,
    body: ExtensionEnableRequest
  ): Promise<ApiResult<T>> {
    return this.client.request(`/extensions/${pathPart(connectionId)}/enable`, {
      method: "POST",
      body: stripLegacySaveAsMigration(body),
      expectedStatuses: [201, 200, 202],
    });
  }

  disable<T = ExtensionDisableMutationResponse>(
    connectionId: string,
    extensionName: string,
    body: ExtensionDisableRequest = {}
  ): Promise<ApiResult<T>> {
    return this.client.request(`/extensions/${pathPart(connectionId)}/${pathPart(extensionName)}`, {
      method: "DELETE",
      body: stripLegacySaveAsMigration(body),
      expectedStatuses: [200, 202],
    });
  }

  validateEnableInput(input: ExtensionEnableRequest): ExtensionValidationResult {
    const errors = this.validateExtensionName(input.name).errors;

    if (input.schema_name != null && !validSchemaName(input.schema_name)) {
      errors.push("schema_name must match ^[a-zA-Z_][a-zA-Z0-9_]*$.");
    }

    return { valid: errors.length === 0, errors };
  }

  validateDisableInput(
    extensionName: string,
    input: ExtensionDisableRequest = {}
  ): ExtensionValidationResult {
    const errors = this.validateExtensionName(extensionName).errors;
    if (input.cascade != null && typeof input.cascade !== "boolean") {
      errors.push("cascade must be a boolean when provided.");
    }
    return { valid: errors.length === 0, errors };
  }

  validateExtensionName(extensionName: string): ExtensionValidationResult {
    const errors: string[] = [];
    if (!validExtensionName(extensionName)) {
      errors.push("extension name must match ^[\\w-]+$.");
    }
    return { valid: errors.length === 0, errors };
  }

  classifyFailure(failure: ApiFailure): ExtensionFailureKind {
    if (failure.meta.status === 404) return "not_found";
    if (failure.meta.status === 429) return "rate_limited";

    const message = `${failure.error.code ?? ""} ${failure.error.error} ${JSON.stringify(
      failure.error.detail ?? ""
    )}`.toLowerCase();

    if (message.includes("missing dependency") || message.includes("dependency missing")) {
      return "dependency_missing";
    }

    if (failure.meta.status === 400 || failure.meta.status === 403 || failure.meta.status === 409) {
      if (message.includes("superuser") || message.includes("insufficient privileges")) {
        return "requires_superuser";
      }
      if (message.includes("dependent") || message.includes("cascade")) {
        return "dependent_objects";
      }
      if (message.includes("not available")) {
        return "not_available";
      }
      return "invalid_request";
    }

    return "unknown";
  }

  classifyMetadata(info: ExtensionInfo): ExtensionMetadataCompleteness {
    if (info.is_curated) return "complete";
    if (info.category === "other" || info.docs_url == null) return "partial";
    return "complete";
  }
}
