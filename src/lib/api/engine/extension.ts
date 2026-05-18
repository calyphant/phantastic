import type { ApiClient } from "../client";
import type {
  ApiFailure,
  ApiResult,
  ExtensionInfo,
  ExtensionListResponse,
  InstalledExtensionsResponse,
  SchemaChangeCompatibilityFields,
  SchemaChangeResult,
} from "../types";

export interface ExtensionEnableInput extends SchemaChangeCompatibilityFields {
  name: string;
  schema_name?: string;
  migration_label?: string | null;
}

export interface ExtensionEnableValidation {
  valid: boolean;
  errors: string[];
}

export class ExtensionApi {
  constructor(private client: ApiClient) {}

  list(connectionId: string): Promise<ApiResult<ExtensionListResponse>> {
    return this.client.request(`/extensions/${connectionId}`);
  }

  installed(connectionId: string): Promise<ApiResult<InstalledExtensionsResponse>> {
    return this.client.request(`/extensions/${connectionId}/installed`);
  }

  get(connectionId: string, extensionName: string): Promise<ApiResult<ExtensionInfo>> {
    return this.client.request(`/extensions/${connectionId}/${extensionName}`);
  }

  enable<T = ExtensionInfo | SchemaChangeResult>(
    connectionId: string,
    body: ExtensionEnableInput
  ): Promise<ApiResult<T>> {
    return this.client.request(`/extensions/${connectionId}/enable`, {
      method: "POST",
      body,
      expectedStatuses: [201, 200, 202],
    });
  }

  disable<T = { message: string } | SchemaChangeResult>(
    connectionId: string,
    extensionName: string,
    cascade = false,
    options: SchemaChangeCompatibilityFields & {
      migration_label?: string | null;
    } = {}
  ): Promise<ApiResult<T>> {
    return this.client.request(`/extensions/${connectionId}/${extensionName}`, {
      method: "DELETE",
      body: { cascade, ...options },
      expectedStatuses: [200, 202],
    });
  }

  validateEnableInput(input: ExtensionEnableInput): ExtensionEnableValidation {
    const errors: string[] = [];

    if (!/^[\w-]+$/.test(input.name)) {
      errors.push("Extension name must match ^[\\w-]+$.");
    }

    if (input.schema_name != null && !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(input.schema_name)) {
      errors.push("Schema name must match ^[a-zA-Z_][a-zA-Z0-9_]*$.");
    }

    return { valid: errors.length === 0, errors };
  }

  classifyFailure(
    failure: ApiFailure
  ):
    | "invalid_request"
    | "not_available"
    | "requires_superuser"
    | "dependent_objects"
    | "dependency_missing"
    | "not_found"
    | "unknown" {
    if (failure.meta.status === 404) return "not_found";

    const message = `${failure.error.code ?? ""} ${failure.error.error} ${JSON.stringify(
      failure.error.detail ?? ""
    )}`.toLowerCase();

    if (message.includes("missing dependency") || message.includes("dependency missing")) {
      return "dependency_missing";
    }

    if (failure.meta.status === 400 || failure.meta.status === 409) {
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

  classifyMetadata(info: ExtensionInfo): "complete" | "partial" {
    if (info.is_curated) return "complete";
    if (info.category === "other" || info.docs_url == null) return "partial";
    return "complete";
  }
}
