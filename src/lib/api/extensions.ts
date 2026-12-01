import type { Client } from "./client";
import {
  disableApiV1ExtensionsConnectionIdExtensionNameDelete,
  enableApiV1ExtensionsConnectionIdEnablePost,
  getExtensionApiV1ExtensionsConnectionIdExtensionNameGet,
  listAllExtensionsApiV1ExtensionsConnectionIdGet,
} from "./generated/sdk.gen";
import type {
  DisableRequest,
  EnableRequest,
  ExtensionDetail,
  ExtensionListResponse,
  SchemaChangeApplyResponse,
} from "./generated/types.gen";

export type { ExtensionDetail, ExtensionListResponse };

// Extensions (Phase 5 task 9, D30; extensions.md). Enable and remove run the schema-change flow:
// preview, submit, and the confirmed submit, each answering `SchemaChangeApplyResponse`.

/** `GET /extensions/{id}`: the catalogue, installed or not. */
export async function listExtensions(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<ExtensionListResponse> {
  const { data } = await listAllExtensionsApiV1ExtensionsConnectionIdGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    signal,
  });
  return data;
}

/** `GET /extensions/{id}/{name}`. */
export async function getExtension(
  client: Client,
  connectionId: string,
  name: string,
  signal?: AbortSignal
): Promise<ExtensionDetail> {
  const { data } = await getExtensionApiV1ExtensionsConnectionIdExtensionNameGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId, extension_name: name },
    signal,
  });
  return data;
}

/** `POST /extensions/{id}/enable`, into the named schema. */
export async function enableExtension(
  client: Client,
  connectionId: string,
  body: EnableRequest & { schema_name: string },
  signal?: AbortSignal
): Promise<SchemaChangeApplyResponse> {
  const { data } = await enableApiV1ExtensionsConnectionIdEnablePost({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    body,
    signal,
  });
  return data;
}

/** `DELETE /extensions/{id}/{name}`: the body is always sent with `cascade` explicit, never the query. */
export async function disableExtension(
  client: Client,
  connectionId: string,
  name: string,
  body: DisableRequest & { cascade: boolean },
  signal?: AbortSignal
): Promise<SchemaChangeApplyResponse> {
  const { data } = await disableApiV1ExtensionsConnectionIdExtensionNameDelete({
    client,
    throwOnError: true,
    path: { connection_id: connectionId, extension_name: name },
    body,
    signal,
  });
  return data;
}
