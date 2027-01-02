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

/** Client-side size guards to prevent reading multi-hundred-MiB payloads or zip bombs into RAM. */
const MAX_IMPORT_XLSX_BYTES = 50 * 1024 * 1024;
const MAX_IMPORT_TEXT_BYTES = 100 * 1024 * 1024;

export async function parseImportFile(
  file: File,
  kind: ImportFileKind,
  options: { delimiter?: string; hasHeader: boolean; sheetIndex?: number; signal?: AbortSignal }
): Promise<ParsedImportResult> {
  if (options.signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }
  const maxBytes = kind === "xlsx" ? MAX_IMPORT_XLSX_BYTES : MAX_IMPORT_TEXT_BYTES;
  if (file.size > maxBytes) {
    const limitMb = Math.round(maxBytes / (1024 * 1024));
    throw new Error(`File exceeds the ${limitMb} MiB client import limit.`);
  }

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

      worker.onmessageerror = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error("Worker could not deserialize parsed file data."));
      };

      worker.onerror = (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error(err.message || "Worker failed to parse file."));
      };

      try {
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
      } catch (err) {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err instanceof Error ? err : new Error("Failed to send file to parser worker."));
      }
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
