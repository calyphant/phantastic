/**
 * src/lib/api/extensions.ts
 */

import { apiCall } from "./transport.js";
import type { ApiResult, RequestOptions } from "./transport.js";
import type {
  ExtensionsResponse,
  Extension,
  EnableExtensionParams,
  DisableExtensionParams,
} from "./types.js";

type AuthOpts = Pick<RequestOptions, "token" | "fetchImpl">;

export function listExtensions(
  connectionId: string,
  opts: AuthOpts
): Promise<ApiResult<ExtensionsResponse>> {
  return apiCall(`/extensions/${connectionId}`, opts);
}

export function listInstalledExtensions(
  connectionId: string,
  opts: AuthOpts
): Promise<ApiResult<{ extensions: Extension[]; count: number }>> {
  return apiCall(`/extensions/${connectionId}/installed`, opts);
}

export function getExtension(
  connectionId: string,
  extensionName: string,
  opts: AuthOpts
): Promise<ApiResult<Extension>> {
  return apiCall(`/extensions/${connectionId}/${extensionName}`, opts);
}

export function enableExtension(
  connectionId: string,
  params: EnableExtensionParams,
  opts: AuthOpts
): Promise<ApiResult<Extension>> {
  return apiCall(`/extensions/${connectionId}/enable`, { method: "POST", body: params, ...opts });
}

export function disableExtension(
  connectionId: string,
  extensionName: string,
  params: DisableExtensionParams,
  opts: AuthOpts
): Promise<ApiResult<{ message: string }>> {
  return apiCall(`/extensions/${connectionId}/${extensionName}`, {
    method: "DELETE",
    body: params,
    ...opts,
  });
}