// The Schema section's paths (Phase 5 D1). A schema or table name may hold any character Postgres
// allows (D2), so every segment is encoded.

interface ConnectionParams {
  workspaceId: string;
  connectionId: string;
}

/** `/w/{workspace}/c/{connection}/schema/{schema}`, unlocalised, for a server redirect. */
export function schemaPath(params: ConnectionParams, schema: string): string {
  return `/w/${encodeURIComponent(params.workspaceId)}/c/${encodeURIComponent(params.connectionId)}/schema/${encodeURIComponent(schema)}`;
}
