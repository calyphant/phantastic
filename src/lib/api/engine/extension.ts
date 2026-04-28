import type { ApiClient } from "../client";
import type { ApiFailure, ApiResult, ExtensionInfo } from "../types";

export interface ExtensionEnableInput {
  name: string;
  schema_name?: string;
}

export interface ExtensionEnableValidation {
  valid: boolean;
  errors: string[];
}

export class ExtensionApi {
  constructor(private client: ApiClient) {}

  list(
    connectionId: string
  ): Promise<
    ApiResult<{ extensions: ExtensionInfo[]; installed_count: number; total_available: number }>
  > {
    return this.client.request(`/extensions/${connectionId}`);
  }

  installed(
    connectionId: string
  ): Promise<ApiResult<{ extensions: ExtensionInfo[]; count: number }>> {
    return this.client.request(`/extensions/${connectionId}/installed`);
  }

  get(connectionId: string, extensionName: string): Promise<ApiResult<ExtensionInfo>> {
    return this.client.request(`/extensions/${connectionId}/${extensionName}`);
  }

  enable(connectionId: string, body: ExtensionEnableInput): Promise<ApiResult<ExtensionInfo>> {
    return this.client.request(`/extensions/${connectionId}/enable`, {
      method: "POST",
      body,
      expectedStatuses: [201],
    });
  }

  disable(
    connectionId: string,
    extensionName: string,
    cascade = false
  ): Promise<ApiResult<{ message: string }>> {
    return this.client.request(`/extensions/${connectionId}/${extensionName}`, {
      method: "DELETE",
      body: { cascade },
      expectedStatuses: [200],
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
    | "not_found"
    | "unknown" {
    if (failure.meta.status === 404) return "not_found";

    if (failure.meta.status === 400) {
      const message =
        `${failure.error.error} ${JSON.stringify(failure.error.detail ?? "")}`.toLowerCase();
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
