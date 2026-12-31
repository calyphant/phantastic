import {
  normalizeSpreadsheetRows,
  parseCsv,
  parseJsonImport,
  type ParsedImportTable,
} from "#lib/domain/import/parse.ts";

export interface ParseWorkerRequest {
  id: number;
  kind: "csv" | "json" | "xlsx";
  buffer: ArrayBuffer;
  delimiter?: string;
  hasHeader: boolean;
  sheetIndex?: number;
}

export type ParseWorkerResponse =
  | {
      id: number;
      ok: true;
      table: ParsedImportTable;
      sheetNames: string[];
    }
  | {
      id: number;
      ok: false;
      error: string;
    };

self.onmessage = async (event: MessageEvent<ParseWorkerRequest>) => {
  const { id, kind, buffer, delimiter, hasHeader, sheetIndex } = event.data;
  try {
    if (kind === "csv") {
      const text = new TextDecoder("utf-8").decode(buffer);
      const table = parseCsv(text, { delimiter, hasHeader });
      self.postMessage({ id, ok: true, table, sheetNames: [] } satisfies ParseWorkerResponse);
      return;
    }

    if (kind === "json") {
      const text = new TextDecoder("utf-8").decode(buffer);
      const table = parseJsonImport(text);
      self.postMessage({ id, ok: true, table, sheetNames: [] } satisfies ParseWorkerResponse);
      return;
    }

    // Dynamic import guarantees zero XLSX bundle cost for CSV/JSON imports.
    const { default: readXlsxFile } = await import("read-excel-file/web-worker");
    const sheets = await readXlsxFile(buffer);
    const sheetNames = sheets.map((s) => s.sheet);
    const picked = sheets[sheetIndex ?? 0] ?? sheets[0];
    const table = picked
      ? normalizeSpreadsheetRows(picked.data, { hasHeader })
      : { headers: [], rows: [], warnings: [] };

    self.postMessage({ id, ok: true, table, sheetNames } satisfies ParseWorkerResponse);
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : "Failed to parse import file.",
    } satisfies ParseWorkerResponse);
  }
};
