import * as tables from "$lib/api/tables.js";
import { parseImportFile } from "$lib/utils/import-parser.js";

const MAX_CHUNK_ROWS = 5000;

type ImportRun = {
  tableName: string;
  totalRows: number;
  uploadedRows: number;
  sessionId: string | null;
  status: "idle" | "parsing" | "uploading" | "completed" | "failed";
  error: string | null;
};

function chunkRows<T>(rows: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < rows.length; i += size) {
    chunks.push(rows.slice(i, i + size));
  }
  return chunks;
}

export const importState = $state({
  current: null as ImportRun | null,

  reset(): void {
    importState.current = null;
  },

  async importFile(params: {
    file: File;
    connectionId: string;
    tableName: string;
    token: string;
    schemaName?: string;
  }): Promise<boolean> {
    const { file, connectionId, tableName, token, schemaName = "public" } = params;

    importState.current = {
      tableName,
      totalRows: 0,
      uploadedRows: 0,
      sessionId: null,
      status: "parsing",
      error: null,
    };

    try {
      const parsed = await parseImportFile(file);

      importState.current.totalRows = parsed.totalRows;
      importState.current.status = "uploading";

      const initResult = await tables.importInit(
        connectionId,
        {
          table_name: tableName,
          schema_name: schemaName,
          columns: parsed.columns,
          total_expected_rows: parsed.totalRows,
        },
        { token }
      );

      if (!initResult.ok) {
        importState.current.status = "failed";
        importState.current.error = initResult.error.error;
        return false;
      }

      importState.current.sessionId = initResult.data.import_session_id;

      const chunks = chunkRows(parsed.rows, Math.min(MAX_CHUNK_ROWS, initResult.data.chunk_size_limit));
      for (let index = 0; index < chunks.length; index += 1) {
        const chunk = chunks[index];
        const chunkResult = await tables.importChunk(
          connectionId,
          {
            import_session_id: initResult.data.import_session_id,
            chunk_index: index,
            rows: chunk,
          },
          { token }
        );

        if (!chunkResult.ok) {
          importState.current.status = "failed";
          if (chunkResult.error.status === 402) {
            importState.current.error =
              "Import paused: plan row limit reached. Upgrade your plan to continue.";
          } else if (chunkResult.error.status === 429) {
            importState.current.error =
              "Import paused: another import is already running for this database.";
          } else {
            importState.current.error = chunkResult.error.error;
          }
          return false;
        }

        importState.current.uploadedRows += chunk.length;
      }

      importState.current.status = "completed";
      return true;
    } catch (error) {
      if (importState.current) {
        importState.current.status = "failed";
        importState.current.error =
          error instanceof Error ? error.message : "Import failed while parsing the file.";
      }
      return false;
    }
  },
});
