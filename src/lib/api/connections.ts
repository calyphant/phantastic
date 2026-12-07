import type { Client } from "./client";
import { isApiError } from "./errors";
import {
  connectionPresenceHeartbeatApiV1ConnectionsConnectionIdHeartbeatPost,
  createConnectionApiV1ConnectionsPost,
  deleteConnectionApiV1ConnectionsConnectionIdDelete,
  getConnectionApiV1ConnectionsConnectionIdGet,
  getWorkspaceSummaryApiV1ConnectionsSummaryGet,
  listConnectionsApiV1ConnectionsGet,
  pingConnectionApiV1ConnectionsConnectionIdPingPost,
  refreshConnectionApiV1ConnectionsConnectionIdRefreshPost,
  removeConnectionCaBundleApiV1ConnectionsConnectionIdCaBundleDelete,
  reonboardConnectionBaselineApiV1ConnectionsConnectionIdBaselineReonboardPost,
  retryConnectionBaselineApiV1ConnectionsConnectionIdBaselineRetryPost,
  switchConnectionSslModeApiV1ConnectionsConnectionIdSslModePost,
  testConnectionApiV1ConnectionsTestPost,
  updateConnectionApiV1ConnectionsConnectionIdPatch,
  uploadConnectionCaBundleApiV1ConnectionsConnectionIdCaBundlePost,
} from "./generated/sdk.gen";
import type {
  CloudProvider,
  ConnectionAccess,
  ConnectionBaselineState,
  ConnectionCaBundleResponse,
  ConnectionErrorResponse,
  ConnectionResponse,
  CreateConnectionRequest,
  PaginatedResponseConnectionResponse,
  PingResponse,
  PrivilegeReportView,
  SslAdvisory,
  SslMode,
  SummaryAttentionItem,
  SummaryApprovalItem,
  SummaryFailedBackupItem,
  TestConnectionRequest,
  TestConnectionResponse,
  UpdateConnectionRequest,
  WorkspaceSummaryResponse,
} from "./generated/types.gen";
import { zConnectionResponse } from "./generated/zod.gen";

export type { PaginatedResponseConnectionResponse as ConnectionPage };
export type {
  CloudProvider,
  ConnectionAccess,
  ConnectionBaselineState,
  ConnectionCaBundleResponse,
  ConnectionErrorResponse,
  CreateConnectionRequest,
  PingResponse,
  PrivilegeReportView,
  SslAdvisory,
  SslMode,
  SummaryApprovalItem,
  SummaryAttentionItem,
  SummaryFailedBackupItem,
  TestConnectionRequest,
  TestConnectionResponse,
  UpdateConnectionRequest,
  WorkspaceSummaryResponse,
};

// Every route here takes a workspace-scoped client. The database URL and a CA PEM travel only in
// the request body: no wrapper logs, keys or echoes them (D16).

/** `GET /connections/{connection_id}`, with a workspace-scoped client. */
export async function getConnection(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<ConnectionResponse> {
  const { data } = await getConnectionApiV1ConnectionsConnectionIdGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    signal,
  });
  return data;
}

/** `GET /connections`: one page of the workspace's connections (limit 1 to 100, default 50). */
export async function listConnections(
  client: Client,
  page: { limit?: number; offset?: number } = {},
  signal?: AbortSignal
): Promise<PaginatedResponseConnectionResponse> {
  const { data } = await listConnectionsApiV1ConnectionsGet({
    client,
    throwOnError: true,
    query: page,
    signal,
  });
  return data;
}

/**
 * `GET /connections/summary`: what needs attention across the workspace (members only; a guest is
 * refused with `403 SHARE_GUEST_FORBIDDEN`). Each part carries its exact `count` and up to 20
 * items. A failure throws: it is never read as zero (D1).
 */
export async function getWorkspaceSummary(
  client: Client,
  signal?: AbortSignal
): Promise<WorkspaceSummaryResponse> {
  const { data } = await getWorkspaceSummaryApiV1ConnectionsSummaryGet({
    client,
    throwOnError: true,
    signal,
  });
  return data;
}

/**
 * `POST /connections/test`: a preview of what Save would find. A failed test is a `200` with
 * `success: false`; only a CA PEM the server refuses is an error (`403`, `413`, `422`).
 */
export async function testConnection(
  client: Client,
  body: TestConnectionRequest
): Promise<TestConnectionResponse> {
  const { data } = await testConnectionApiV1ConnectionsTestPost({
    client,
    throwOnError: true,
    body,
  });
  return data;
}

/** `POST /connections`: tests again, then saves. A failing test refuses with `422`, unsaved. */
export async function createConnection(
  client: Client,
  body: CreateConnectionRequest
): Promise<ConnectionResponse> {
  const { data } = await createConnectionApiV1ConnectionsPost({
    client,
    throwOnError: true,
    body,
  });
  return data;
}

/** `PATCH /connections/{id}`: only the fields sent change (D19). */
export async function updateConnection(
  client: Client,
  connectionId: string,
  body: UpdateConnectionRequest
): Promise<ConnectionResponse> {
  const { data } = await updateConnectionApiV1ConnectionsConnectionIdPatch({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    body,
  });
  return data;
}

/** `DELETE /connections/{id}`: `204`, and the stored credentials are wiped. */
export async function deleteConnection(client: Client, connectionId: string): Promise<void> {
  await deleteConnectionApiV1ConnectionsConnectionIdDelete({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
  });
}

/** `POST /connections/{id}/ping`: `success: false` is a result (the database did not answer). */
export async function pingConnection(client: Client, connectionId: string): Promise<PingResponse> {
  const { data } = await pingConnectionApiV1ConnectionsConnectionIdPingPost({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
  });
  return data;
}

/** `POST /connections/{id}/heartbeat`: a silent `202`; the pulse runs on the server afterwards. */
export async function sendHeartbeat(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<void> {
  await connectionPresenceHeartbeatApiV1ConnectionsConnectionIdHeartbeatPost({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    signal,
  });
}

/** `POST /connections/{id}/refresh`: always `200`; `status: "unreachable"` says it failed. */
export async function refreshConnection(
  client: Client,
  connectionId: string
): Promise<ConnectionResponse> {
  const { data } = await refreshConnectionApiV1ConnectionsConnectionIdRefreshPost({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
  });
  return data;
}

/** `POST /connections/{id}/ssl-mode`: re-tests with the new mode before it is stored. */
export async function switchSslMode(
  client: Client,
  connectionId: string,
  sslmode: Extract<SslMode, "verify-full" | "verify-ca" | "require">
): Promise<ConnectionResponse> {
  const { data } = await switchConnectionSslModeApiV1ConnectionsConnectionIdSslModePost({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    body: { sslmode },
  });
  return data;
}

/** `POST /connections/{id}/baseline/retry`: `200` either way; the outcome is in `baseline_state`. */
export async function retryBaseline(
  client: Client,
  connectionId: string
): Promise<ConnectionResponse> {
  const { data } = await retryConnectionBaselineApiV1ConnectionsConnectionIdBaselineRetryPost({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
  });
  return data;
}

/** What a re-onboard ended in: the connection either way, as both answers carry it. */
export type ReonboardOutcome =
  { ok: true; connection: ConnectionResponse } | { ok: false; connection: ConnectionResponse };

/**
 * `POST /connections/{id}/baseline/reonboard`: destroys the migration history and takes a fresh
 * baseline. A failed baseline is the declared `409`, whose body is the connection with
 * `baseline_state` saying why (D9); it is returned, not thrown. A `409` body that is not a
 * connection stays an error.
 */
export async function reonboardBaseline(
  client: Client,
  connectionId: string,
  reason: string
): Promise<ReonboardOutcome> {
  try {
    const { data } =
      await reonboardConnectionBaselineApiV1ConnectionsConnectionIdBaselineReonboardPost({
        client,
        throwOnError: true,
        path: { connection_id: connectionId },
        body: { reason },
      });
    return { ok: true, connection: data };
  } catch (error) {
    if (isApiError(error) && error.status === 409) {
      const parsed = zConnectionResponse.safeParse(error.body);
      if (parsed.success) return { ok: false, connection: parsed.data as ConnectionResponse };
    }
    throw error;
  }
}

/** `POST /connections/{id}/ca-bundle` (owner): pins a CA after a handshake with it passes. */
export async function uploadConnectionCaBundle(
  client: Client,
  connectionId: string,
  pem: string
): Promise<ConnectionCaBundleResponse> {
  const { data } = await uploadConnectionCaBundleApiV1ConnectionsConnectionIdCaBundlePost({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    body: { pem },
  });
  return data;
}

/** `DELETE /connections/{id}/ca-bundle` (owner): trust falls back to system and provider bundles. */
export async function removeConnectionCaBundle(
  client: Client,
  connectionId: string
): Promise<ConnectionCaBundleResponse> {
  const { data } = await removeConnectionCaBundleApiV1ConnectionsConnectionIdCaBundleDelete({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
  });
  return data;
}
