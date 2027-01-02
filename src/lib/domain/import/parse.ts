import { isIdentifier } from "#lib/domain/tables/identifier.ts";

export interface ParsedImportTable {
  headers: string[];
  rows: unknown[][];
  warnings: string[];
}

export type CsvDelimiter = "," | ";" | "\t" | "|";

const CANDIDATE_DELIMITERS: readonly CsvDelimiter[] = [",", ";", "\t", "|"];

export function stripBom(text: string): string {
  return text.startsWith("\uFEFF") ? text.slice(1) : text;
}

/**
 * Scores candidate delimiters outside quotes across up to the first 10 non-empty lines and chooses
 * the delimiter with the highest consistent column count.
 */
export function detectCsvDelimiter(sample: string): CsvDelimiter {
  const clean = stripBom(sample);
  if (!clean.trim()) return ",";

  let bestDelimiter: CsvDelimiter = ",";
  let bestScore = -1;

  for (const delim of CANDIDATE_DELIMITERS) {
    const counts: number[] = [];
    let count = 0;
    let inQuotes = false;
    let lineHasContent = false;

    for (let i = 0; i < clean.length && counts.length < 10; i++) {
      const ch = clean[i];
      if (inQuotes) {
        if (ch === '"') {
          if (clean[i + 1] === '"') {
            i++;
          } else {
            inQuotes = false;
          }
        }
        continue;
      }
      if (ch === '"') {
        inQuotes = true;
        lineHasContent = true;
        continue;
      }
      if (ch === delim) {
        count++;
        lineHasContent = true;
        continue;
      }
      if (ch === "\r" || ch === "\n") {
        if (ch === "\r" && clean[i + 1] === "\n") i++;
        if (lineHasContent) counts.push(count);
        count = 0;
        lineHasContent = false;
        continue;
      }
      if (ch !== " " && ch !== "\t") lineHasContent = true;
    }
    if (counts.length < 10 && lineHasContent) {
      counts.push(count);
    }
    if (counts.length === 0) continue;

    let maxCount = 0;
    let minCount = Infinity;
    for (const c of counts) {
      if (c > maxCount) maxCount = c;
      if (c < minCount) minCount = c;
    }
    if (maxCount === 0) continue;
    const consistent = counts.every((c) => c === counts[0]);
    const score = (consistent ? 100 : 0) + minCount * 10 + maxCount;
    if (score > bestScore) {
      bestScore = score;
      bestDelimiter = delim;
    }
  }

  return bestDelimiter;
}

function deduplicateHeaders(rawHeaders: readonly unknown[]): string[] {
  const seen = new Map<string, number>();
  return rawHeaders.map((raw, index) => {
    const trimmed = raw === null || raw === undefined ? "" : String(raw).trim();
    const base = trimmed || `column_${index + 1}`;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base}_${count + 1}`;
  });
}

function maxRowWidth(rows: readonly (readonly unknown[])[]): number {
  let max = 0;
  for (let i = 0; i < rows.length; i++) {
    const len = rows[i]?.length ?? 0;
    if (len > max) max = len;
  }
  return max;
}

/**
 * RFC 4180 CSV/TSV parser supporting embedded newlines in quoted fields, `""` escaping, CRLF/LF,
 * BOM stripping, and ragged rows.
 */
export function parseCsv(
  text: string,
  options: { delimiter?: string; hasHeader?: boolean } = {}
): ParsedImportTable {
  const input = stripBom(text);
  if (!input.trim()) {
    return { headers: [], rows: [], warnings: [] };
  }

  const delimiter = options.delimiter || detectCsvDelimiter(input);
  const hasHeader = options.hasHeader ?? true;
  const warnings: string[] = [];
  const rawRows: string[][] = [];

  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  let fieldStarted = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"' && !fieldStarted) {
      inQuotes = true;
      fieldStarted = true;
      continue;
    }

    if (ch === delimiter) {
      row.push(cell);
      cell = "";
      fieldStarted = false;
      continue;
    }

    if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && input[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      fieldStarted = false;
      if (!(row.length === 1 && row[0] === "")) {
        rawRows.push(row);
      }
      row = [];
      continue;
    }

    cell += ch;
    fieldStarted = true;
  }

  if (inQuotes) {
    warnings.push("unclosed_quote");
  }
  if (fieldStarted || cell.length > 0 || row.length > 0) {
    row.push(cell);
    if (!(row.length === 1 && row[0] === "")) {
      rawRows.push(row);
    }
  }

  if (rawRows.length === 0) {
    return { headers: [], rows: [], warnings };
  }

  const headers = hasHeader
    ? deduplicateHeaders(rawRows[0] ?? [])
    : Array.from({ length: maxRowWidth(rawRows) }, (_, index) => `column_${index + 1}`);
  const dataSource = hasHeader ? rawRows.slice(1) : rawRows;
  const width = headers.length;
  let raggedWarned = false;

  const rows: unknown[][] = dataSource.map((rawRow) => {
    if (rawRow.length !== width && !raggedWarned) {
      raggedWarned = true;
      warnings.push("ragged_rows");
    }
    const normalized = new Array<unknown>(width);
    for (let c = 0; c < width; c++) {
      normalized[c] = c < rawRow.length ? rawRow[c] : null;
    }
    return normalized;
  });

  return { headers, rows, warnings };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const JSON_NUMBER_TOKEN = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

function isUnsafeJsonNumber(lexeme: string): boolean {
  if (!JSON_NUMBER_TOKEN.test(lexeme)) return false;
  if (!/[.eE]/.test(lexeme)) {
    try {
      const asBig = BigInt(lexeme);
      return asBig > BigInt(Number.MAX_SAFE_INTEGER) || asBig < BigInt(Number.MIN_SAFE_INTEGER);
    } catch {
      return false;
    }
  }
  const digits = lexeme
    .replace(/^-/, "")
    .replace(/[eE].*$/, "")
    .replace(".", "")
    .replace(/^0+/, "");
  return digits.length > 15;
}

/**
 * Quotes JSON numeric literals that exceed IEEE-754 double precision before `JSON.parse` so
 * `BIGINT` and high-precision `NUMERIC` values are preserved as exact decimal strings (D1, C2).
 */
function quoteUnsafeJsonNumbers(text: string): string {
  let out = "";
  let inString = false;
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    if (inString) {
      out += ch;
      if (ch === "\\" && i + 1 < text.length) {
        out += text[i + 1]!;
        i += 2;
        continue;
      }
      if (ch === '"') inString = false;
      i++;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      i++;
      continue;
    }
    if (ch === "-" || (ch >= "0" && ch <= "9")) {
      let j = i + 1;
      while (j < text.length) {
        const c = text[j]!;
        if (
          (c >= "0" && c <= "9") ||
          c === "." ||
          c === "e" ||
          c === "E" ||
          c === "+" ||
          c === "-"
        ) {
          j++;
        } else {
          break;
        }
      }
      const lexeme = text.slice(i, j);
      out += isUnsafeJsonNumber(lexeme) ? `"${lexeme}"` : lexeme;
      i = j;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/** Parses either a JSON array of objects or newline-delimited JSON objects (NDJSON). */
export function parseJsonImport(text: string): ParsedImportTable {
  const clean = stripBom(text).trim();
  if (!clean) {
    return { headers: [], rows: [], warnings: [] };
  }

  let objects: Record<string, unknown>[];
  if (clean.startsWith("[")) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(quoteUnsafeJsonNumbers(clean));
    } catch {
      throw new Error("Invalid JSON array payload.");
    }
    if (!Array.isArray(parsed) || !parsed.every(isPlainRecord)) {
      throw new Error("JSON import expects an array of objects.");
    }
    objects = parsed;
  } else {
    const lines = clean.split(/\r\n|\n|\r/);
    objects = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]?.trim();
      if (!line) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(quoteUnsafeJsonNumbers(line));
      } catch {
        throw new Error(`Invalid JSON on line ${i + 1}.`);
      }
      if (!isPlainRecord(parsed)) {
        throw new Error(`Expected JSON object on line ${i + 1}.`);
      }
      objects.push(parsed);
    }
  }

  const headerSet = new Set<string>();
  for (const obj of objects) {
    for (const key of Object.keys(obj)) {
      headerSet.add(key);
    }
  }
  const headers = [...headerSet];
  const rows = objects.map((obj) =>
    headers.map((header) => (Object.hasOwn(obj, header) ? (obj[header] ?? null) : null))
  );
  return { headers, rows, warnings: [] };
}

function normalizeSpreadsheetCell(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const isMidnightUtc =
      value.getUTCHours() === 0 &&
      value.getUTCMinutes() === 0 &&
      value.getUTCSeconds() === 0 &&
      value.getUTCMilliseconds() === 0;
    return isMidnightUtc ? value.toISOString().slice(0, 10) : value.toISOString();
  }
  if (typeof value === "boolean" || typeof value === "number" || typeof value === "string") {
    return value;
  }
  return String(value);
}

/** Normalizes 2D spreadsheet rows returned by `read-excel-file` into `ParsedImportTable`. */
export function normalizeSpreadsheetRows(
  rawRows: readonly (readonly unknown[])[],
  options: { hasHeader?: boolean } = {}
): ParsedImportTable {
  const nonEmptyRows = rawRows.filter((row) =>
    row.some((cell) => cell !== null && cell !== undefined && String(cell).trim() !== "")
  );
  if (nonEmptyRows.length === 0) {
    return { headers: [], rows: [], warnings: [] };
  }

  const hasHeader = options.hasHeader ?? true;
  const maxWidth = maxRowWidth(nonEmptyRows);
  const headers = hasHeader
    ? deduplicateHeaders(
        Array.from({ length: maxWidth }, (_, idx) =>
          normalizeSpreadsheetCell(nonEmptyRows[0]?.[idx])
        )
      )
    : Array.from({ length: maxWidth }, (_, idx) => `column_${idx + 1}`);
  const dataSource = hasHeader ? nonEmptyRows.slice(1) : nonEmptyRows;

  const rows = dataSource.map((row) =>
    Array.from({ length: headers.length }, (_, idx) => normalizeSpreadsheetCell(row[idx]))
  );
  return { headers, rows, warnings: [] };
}

const INT32_MIN = -2_147_483_648n;
const INT32_MAX = 2_147_483_647n;
const INT64_MIN = -9_223_372_036_854_775_808n;
const INT64_MAX = 9_223_372_036_854_775_807n;
const INTEGER_TEXT = /^-?(?:0|[1-9]\d*)$/;
const NUMERIC_TEXT = /^-?(?:(?:0|[1-9]\d*)(?:\.\d*)?|\.\d+)$/;
const DATE_TEXT = /^\d{4}-\d{2}-\d{2}$/;
const TIMESTAMP_TEXT =
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}(?::?\d{2})?)?$/i;
const UUID_TEXT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isJsonText(text: string): boolean {
  const trimmed = text.trim();
  if (!(trimmed.startsWith("{") || trimmed.startsWith("["))) return false;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return typeof parsed === "object" && parsed !== null;
  } catch {
    return false;
  }
}

/** Infers a PostgreSQL column type and nullability from up to 200 sample cell values. */
export function inferPgType(values: readonly unknown[]): { dataType: string; nullable: boolean } {
  let nullable = false;
  const present: unknown[] = [];

  for (const raw of values) {
    if (present.length >= 200 && nullable) break;
    if (raw === null || raw === undefined || (typeof raw === "string" && raw.trim() === "")) {
      nullable = true;
      continue;
    }
    if (present.length < 200) {
      present.push(raw);
    }
  }

  if (present.length === 0) {
    return { dataType: "text", nullable: true };
  }

  if (
    present.every(
      (v) => typeof v === "boolean" || (typeof v === "string" && /^(?:true|false)$/i.test(v.trim()))
    )
  ) {
    return { dataType: "boolean", nullable };
  }

  if (present.every((v) => typeof v === "string" && UUID_TEXT.test(v.trim()))) {
    return { dataType: "uuid", nullable };
  }

  if (present.every((v) => typeof v === "string" && DATE_TEXT.test(v.trim()))) {
    return { dataType: "date", nullable };
  }

  if (present.every((v) => typeof v === "string" && TIMESTAMP_TEXT.test(v.trim()))) {
    return { dataType: "timestamptz", nullable };
  }

  if (
    present.every((v) => {
      if (typeof v === "number") return Number.isInteger(v);
      return typeof v === "string" && INTEGER_TEXT.test(v.trim());
    })
  ) {
    const fitsInt32 = present.every((v) => {
      try {
        const n = typeof v === "number" ? BigInt(v) : BigInt(String(v).trim());
        return n >= INT32_MIN && n <= INT32_MAX;
      } catch {
        return false;
      }
    });
    if (fitsInt32) return { dataType: "integer", nullable };

    const fitsInt64 = present.every((v) => {
      try {
        const n = typeof v === "number" ? BigInt(v) : BigInt(String(v).trim());
        return n >= INT64_MIN && n <= INT64_MAX;
      } catch {
        return false;
      }
    });
    return { dataType: fitsInt64 ? "bigint" : "numeric", nullable };
  }

  if (
    present.every(
      (v) =>
        (typeof v === "number" && Number.isFinite(v)) ||
        (typeof v === "string" && NUMERIC_TEXT.test(v.trim()))
    )
  ) {
    return { dataType: "numeric", nullable };
  }

  if (
    present.every(
      (v) => (typeof v === "object" && v !== null) || (typeof v === "string" && isJsonText(v))
    )
  ) {
    return { dataType: "jsonb", nullable };
  }

  return { dataType: "text", nullable };
}

export function sanitizeIdentifier(raw: string, fallback: string): string {
  const normalized = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 63);
  if (!normalized || /^\d/.test(normalized)) {
    const prefixed = normalized ? `col_${normalized}`.slice(0, 63) : fallback;
    return isIdentifier(prefixed) ? prefixed : fallback;
  }
  return isIdentifier(normalized) ? normalized : fallback;
}

export function suggestTableName(filename: string): string {
  const stem = filename.replace(/\.[^.]+$/, "");
  return sanitizeIdentifier(stem, "imported_data");
}
