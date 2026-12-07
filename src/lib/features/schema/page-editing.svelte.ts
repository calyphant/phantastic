import { createQuery } from "@tanstack/svelte-query";
import {
  browserClient,
  getSchemaEpochs,
  workspace,
  type ConnectionResponse,
} from "#lib/api/index.ts";
import { SchemaEditing } from "./editing.svelte.ts";
import { schemaKeys } from "./keys.ts";

// The editing context of a schema-level page (Types, Sequences): its changes are built on the
// schema's epoch from `GET /schema-epochs`, read on load and again on `schema_changed` (D9).

export interface PageEditingInput {
  workspaceId: string;
  connection: ConnectionResponse;
  role: string | null | undefined;
  guest: boolean;
  impersonating: boolean;
  schema: string;
}

export function schemaPageEditing(input: () => PageEditingInput): SchemaEditing {
  const epochs = createQuery(() => {
    const { workspaceId, connection, schema } = input();
    const scope = workspace(workspaceId);
    return {
      queryKey: schemaKeys.epochs(scope, connection.id, schema),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        getSchemaEpochs(browserClient(scope), connection.id, schema, signal),
    };
  });
  return new SchemaEditing(() => ({
    ...input(),
    epoch: () => epochs.data?.schema_epoch ?? null,
    epochRead: { failed: () => epochs.isError, retry: () => void epochs.refetch() },
  }));
}
