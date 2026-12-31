import type {
  ImportChunkResponse,
  ImportCompleteResponse,
  ImportInitResponse,
  SchemaChangeDryRun,
} from "#lib/api/generated/types.gen.ts";
import { CONNECTION_ID } from "./tables.ts";

export { CONNECTION_ID };
export const IMPORT_SESSION_ID = "00000000-0000-4000-8000-000000000801";

export const importInitReadyResponse: ImportInitResponse = {
  status: "ready_for_chunks",
  import_session_id: IMPORT_SESSION_ID,
  chunk_size_limit: 5000,
  message: null,
  required_schema_changes: [],
  optional_schema_changes: [],
  schema_epoch_metadata: null,
};

export const importInitSchemaRequiredResponse: ImportInitResponse = {
  status: "schema_changes_required",
  import_session_id: null,
  chunk_size_limit: 5000,
  message: "Target table does not exist yet.",
  required_schema_changes: [
    {
      kind: "create_table",
      label: "Create public.imported_orders",
      blocking: true,
      can_register: true,
      sql: ["CREATE TABLE public.imported_orders (id integer, email text);"],
    },
  ],
  optional_schema_changes: [],
  schema_epoch_metadata: {
    schema_epoch: 7,
    schema_epochs: {
      schema_epoch: 7,
      schema_name: "public",
      table_name: "imported_orders",
      object_schema_epochs: [],
    },
    object_schema_epochs: [],
    pending_schema_changes: [],
  },
};

export const importChunkAcceptedResponse: ImportChunkResponse = {
  status: "accepted",
  chunk_index: 0,
  inserted: 250,
};

export const importCompleteResponse: ImportCompleteResponse = {
  status: "completed",
  import_session_id: IMPORT_SESSION_ID,
  message: null,
};

export const importSchemaDryRunResponse: SchemaChangeDryRun = {
  dry_run: true,
  sql: ["CREATE TABLE public.imported_orders (id integer, email text);"],
  error: null,
  status: null,
};
