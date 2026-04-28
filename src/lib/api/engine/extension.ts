import type { ApiClient } from "../client";
import type { ApiResult, ExtensionInfo } from "../types";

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

  enable(
    connectionId: string,
    body: { name: string; schema_name?: string }
  ): Promise<ApiResult<ExtensionInfo>> {
    return this.client.request(`/extensions/${connectionId}/enable`, { method: "POST", body });
  }

  disable(
    connectionId: string,
    extensionName: string,
    cascade = false
  ): Promise<ApiResult<{ message: string }>> {
    return this.client.request(`/extensions/${connectionId}/${extensionName}`, {
      method: "DELETE",
      body: { cascade },
    });
  }
}
