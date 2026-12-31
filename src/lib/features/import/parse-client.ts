import {
  normalizeSpreadsheetRows,
  parseCsv,
  parseJsonImport,
  type ParsedImportTable,
} from "#lib/domain/import/parse.ts";
import type { ParseWorkerRequest, ParseWorkerResponse } from "./parse.worker.ts";

export type ImportFileKind = "csv" | "json" | "xlsx";

export function detectImportFileKind(
  filename: string
): ImportFileKind | "legacy_xls" | "unsupported" {
  const lower = filename.trim().toLowerCase();
  if (lower.endsWith(".xls")) return "legacy_xls";
  if (lower.endsWith(".xlsx")) return "xlsx";
  if (lower.endsWith(".json") || lower.endsWith(".ndjson") || lower.endsWith(".jsonl"))
    return "json";
  if (lower.endsWith(".csv") || lower.endsWith(".tsv") || lower.endsWith(".txt")) return "csv";
  return "unsupported";
}

export interface ParsedImportResult {
  table: ParsedImportTable;
  sheetNames: string[];
}

export async function parseImportFile(
  file: File,
  kind: ImportFileKind,
  options: { delimiter?: string; hasHeader: boolean; sheetIndex?: number; signal?: AbortSignal }
): Promise<ParsedImportResult> {
  const buffer = await file.arrayBuffer();
  if (options.signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }

  if (typeof Worker !== "undefined") {
    return new Promise<ParsedImportResult>((resolve, reject) => {
      const worker = new Worker(new URL("./parse.worker.ts", import.meta.url), {
        type: "module",
      });
      const id = Date.now();
      let settled = false;

      const cleanup = () => {
        options.signal?.removeEventListener("abort", onAbort);
        worker.terminate();
      };

      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new DOMException("Aborted", "AbortError"));
      };

      options.signal?.addEventListener("abort", onAbort, { once: true });

      worker.onmessage = (event: MessageEvent<ParseWorkerResponse>) => {
        if (event.data.id !== id || settled) return;
        settled = true;
        cleanup();
        if (event.data.ok) {
          resolve({ table: event.data.table, sheetNames: event.data.sheetNames });
        } else {
          reject(new Error(event.data.error));
        }
      };

      worker.onerror = (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error(err.message || "Worker failed to parse file."));
      };

      worker.postMessage(
        {
          id,
          kind,
          buffer,
          delimiter: options.delimiter,
          hasHeader: options.hasHeader,
          sheetIndex: options.sheetIndex,
        } satisfies ParseWorkerRequest,
        [buffer]
      );
    });
  }

  // Fallback for test environments without Web Worker support.
  if (kind === "csv") {
    return {
      table: parseCsv(new TextDecoder("utf-8").decode(buffer), {
        delimiter: options.delimiter,
        hasHeader: options.hasHeader,
      }),
      sheetNames: [],
    };
  }
  if (kind === "json") {
    return { table: parseJsonImport(new TextDecoder("utf-8").decode(buffer)), sheetNames: [] };
  }
  const { default: readXlsxFile } = await import("read-excel-file/browser");
  const sheets = await readXlsxFile(buffer);
  const sheetNames = sheets.map((s) => s.sheet);
  const picked = sheets[options.sheetIndex ?? 0] ?? sheets[0];
  return {
    table: picked
      ? normalizeSpreadsheetRows(picked.data, { hasHeader: options.hasHeader })
      : { headers: [], rows: [], warnings: [] },
    sheetNames,
  };
}
