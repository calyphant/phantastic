import * as XLSX from "xlsx";

type ParseRequest = {
  type: "parse";
  fileName: string;
  mimeType: string;
  buffer: ArrayBuffer;
};

type ParseSuccess = {
  type: "parsed";
  columns: string[];
  rows: Record<string, unknown>[];
  totalRows: number;
};

type ParseFailure = {
  type: "error";
  error: string;
};

function normalizeValue(value: unknown): unknown {
  if (value === undefined) return null;
  return value;
}

function parseWorkbook(data: ArrayBuffer): { columns: string[]; rows: Record<string, unknown>[] } {
  const workbook = XLSX.read(data, { type: "array", raw: false });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    return { columns: [], rows: [] };
  }
  const sheet = workbook.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: null,
  });

  const columnsSet = new Set<string>();
  for (const row of rawRows) {
    for (const key of Object.keys(row)) columnsSet.add(key);
  }
  const columns = [...columnsSet];
  const rows = rawRows.map((row) => {
    const normalized: Record<string, unknown> = {};
    for (const col of columns) normalized[col] = normalizeValue(row[col]);
    return normalized;
  });

  return { columns, rows };
}

self.onmessage = (event: MessageEvent<ParseRequest>) => {
  const payload = event.data;
  if (!payload || payload.type !== "parse") return;

  try {
    const parsed = parseWorkbook(payload.buffer);
    const response: ParseSuccess = {
      type: "parsed",
      columns: parsed.columns,
      rows: parsed.rows,
      totalRows: parsed.rows.length,
    };
    self.postMessage(response);
  } catch (error) {
    const response: ParseFailure = {
      type: "error",
      error: error instanceof Error ? error.message : "Failed to parse import file.",
    };
    self.postMessage(response);
  }
};
