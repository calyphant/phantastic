import type { JsonValue } from "#lib/api/index.ts";
import { isIdentifier } from "#lib/domain/tables/identifier.ts";
import { encodeValue, MASKED, type CellInput } from "#lib/domain/values/encode.ts";
import { pgKind } from "#lib/domain/values/pg-type.ts";

/** Hard backend cap on rows per `/import/chunk` request. */
export const MAX_IMPORT_CHUNK_ROWS = 5000;
/** Hard HTTP ingress limit on `POST /tables/{connection_id}/import/chunk` (5 MiB). */
export const MAX_IMPORT_CHUNK_BYTES = 5 * 1024 * 1024;
/** Target serialized JSON chunk payload size leaving safe framing margin under 5 MiB. */
export const SAFE_IMPORT_CHUNK_BYTES = 4_500_000;

/** Hard backend cap on columns per `/import/init` request (`openapi.json`). */
export const MAX_IMPORT_COLUMNS = 500;
const RESERVED_COLUMN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export interface ImportColumnMapping {
  sourceIndex: number;
  sourceName: string;
  targetName: string;
  pgType: string;
  nullable: boolean;
  include: boolean;
  isUpdatable?: boolean;
  isMasked?: boolean;
}

export type MappingValidationResult =
  { ok: true; included: ImportColumnMapping[] } | { ok: false; errors: string[] };

export function validateColumnMappings(
  mappings: readonly ImportColumnMapping[]
): MappingValidationResult {
  const included = mappings.filter((col) => col.include);
  if (included.length === 0) {
    return { ok: false, errors: ["select_at_least_one_column"] };
  }

  const errors: string[] = [];
  if (included.length > MAX_IMPORT_COLUMNS) {
    errors.push(`too_many_columns:${MAX_IMPORT_COLUMNS}`);
  }
  const seenTargets = new Set<string>();

  for (const col of included) {
    const name = col.targetName.trim();
    if (!isIdentifier(name)) {
      errors.push(`invalid_identifier:${name || col.sourceName}`);
    } else if (RESERVED_COLUMN_KEYS.has(name)) {
      errors.push(`reserved_column:${name}`);
    } else if (seenTargets.has(name)) {
      errors.push(`duplicate_target:${name}`);
    } else {
      seenTargets.add(name);
    }

    if (col.isMasked) {
      errors.push(`masked_column:${name}`);
    }
    if (col.isUpdatable === false) {
      errors.push(`readonly_column:${name}`);
    }
  }

  return errors.length === 0 ? { ok: true, included } : { ok: false, errors };
}

function formatNumberWithoutExponent(value: number): string {
  const str = String(value);
  if (!/[eE]/.test(str)) return str;
  const negative = str.startsWith("-");
  const unsigned = negative ? str.slice(1) : str;
  const [mantissa, expPart] = unsigned.split(/[eE]/);
  const exp = Number(expPart);
  const [intPart = "", fracPart = ""] = (mantissa ?? "").split(".");
  const digits = intPart + fracPart;
  const dotIndex = intPart.length + exp;
  let result: string;
  if (dotIndex <= 0) {
    result = `0.${"0".repeat(-dotIndex)}${digits}`;
  } else if (dotIndex >= digits.length) {
    result = `${digits}${"0".repeat(dotIndex - digits.length)}`;
  } else {
    result = `${digits.slice(0, dotIndex)}.${digits.slice(dotIndex)}`;
  }
  return negative ? `-${result}` : result;
}

function elementPgType(pgType: string): string {
  const trimmed = pgType.trim();
  if (trimmed.endsWith("[]")) return trimmed.slice(0, -2);
  if (trimmed.startsWith("_")) return trimmed.slice(1);
  return trimmed;
}

function toCellInput(raw: unknown, pgType: string, nullable: boolean): CellInput | typeof MASKED {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "string") {
    const kind = pgKind(pgType);
    if (raw === "") {
      if (!kind.array && kind.kind === "text") return nullable ? null : "";
      return null;
    }
    if (!kind.array && kind.kind === "boolean") {
      const lower = raw.trim().toLowerCase();
      if (lower === "true" || lower === "t" || lower === "1") return true;
      if (lower === "false" || lower === "f" || lower === "0") return false;
      return raw;
    }
    return raw;
  }
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return String(raw);
    const kind = pgKind(pgType);
    if (!kind.array && kind.kind === "boolean") return raw !== 0;
    return formatNumberWithoutExponent(raw);
  }
  if (typeof raw === "object") {
    const kind = pgKind(pgType);
    if (kind.array && Array.isArray(raw)) {
      const elType = elementPgType(pgType);
      const converted: CellInput[] = [];
      for (const item of raw) {
        const mapped = toCellInput(item, elType, true);
        if (
          typeof mapped === "object" &&
          mapped !== null &&
          !Array.isArray(mapped) &&
          "masked" in mapped
        ) {
          return MASKED;
        }
        converted.push(mapped);
      }
      return converted;
    }
    return JSON.stringify(raw);
  }
  return String(raw);
}

export type EncodedImportRowResult =
  | { ok: true; record: Record<string, JsonValue> }
  | { ok: false; errors: Array<{ column: string; reason: string }> };

/**
 * Encodes one source row against mapped target PostgreSQL types using `#lib/domain/values/encode.ts`.
 */
export function encodeImportRow(
  row: readonly unknown[],
  includedMappings: readonly ImportColumnMapping[]
): EncodedImportRowResult {
  const record: Record<string, JsonValue> = Object.create(null) as Record<string, JsonValue>;
  const errors: Array<{ column: string; reason: string }> = [];

  for (const col of includedMappings) {
    if (col.isMasked) {
      errors.push({ column: col.targetName, reason: "masked" });
      continue;
    }
    const raw = row[col.sourceIndex];
    const input = toCellInput(raw, col.pgType, col.nullable);
    if (input === MASKED) {
      errors.push({ column: col.targetName, reason: "masked" });
      continue;
    }
    if (input === null && !col.nullable) {
      errors.push({ column: col.targetName, reason: "required" });
      continue;
    }
    const encoded = encodeValue(col.pgType, input);
    if (!encoded.ok) {
      errors.push({ column: col.targetName, reason: encoded.reason });
      continue;
    }
    Object.defineProperty(record, col.targetName, {
      value: encoded.wire,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }

  return errors.length === 0 ? { ok: true, record } : { ok: false, errors };
}

export interface ImportChunkBatch {
  chunkIndex: number;
  rows: Array<Record<string, JsonValue>>;
  byteLength: number;
}

export type SplitImportChunksResult =
  | { ok: true; chunks: ImportChunkBatch[] }
  | { ok: false; reason: "row_too_large"; rowIndex: number; byteLength: number };

const encoder = new TextEncoder();

function serializedChunkBytes(
  importSessionId: string,
  chunkIndex: number,
  rows: Array<Record<string, JsonValue>>
): number {
  return encoder.encode(
    JSON.stringify({
      import_session_id: importSessionId,
      chunk_index: chunkIndex,
      rows,
    })
  ).byteLength;
}

/**
 * Splits encoded rows into `/import/chunk` batches bounded by both the backend `chunk_size_limit`
 * (capped at 5000 rows) and serialized UTF-8 byte size under the 5 MiB HTTP ingress ceiling.
 */
export function splitImportChunks(
  rows: readonly Record<string, JsonValue>[],
  options: {
    importSessionId?: string;
    maxRows?: number;
    maxBytes?: number;
    startChunkIndex?: number;
  } = {}
): SplitImportChunksResult {
  const importSessionId = options.importSessionId ?? "00000000-0000-4000-8000-000000000000";
  const maxRows = Math.max(
    1,
    Math.min(options.maxRows ?? MAX_IMPORT_CHUNK_ROWS, MAX_IMPORT_CHUNK_ROWS)
  );
  const maxBytes = Math.max(
    1,
    Math.min(options.maxBytes ?? SAFE_IMPORT_CHUNK_BYTES, MAX_IMPORT_CHUNK_BYTES)
  );
  let chunkIndex = options.startChunkIndex ?? 0;

  const chunks: ImportChunkBatch[] = [];
  let current: Array<Record<string, JsonValue>> = [];
  // Empty wrapper `{"import_session_id":"...","chunk_index":N,"rows":[]}` baseline + comma overhead.
  const baseOverhead = serializedChunkBytes(importSessionId, chunkIndex, []);
  let currentBytes = baseOverhead;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const rowBytes = encoder.encode(JSON.stringify(row)).byteLength;
    const addedBytes = current.length === 0 ? rowBytes : rowBytes + 1;

    if (
      current.length > 0 &&
      (current.length >= maxRows || currentBytes + addedBytes >= maxBytes)
    ) {
      chunks.push({
        chunkIndex,
        rows: current,
        byteLength: serializedChunkBytes(importSessionId, chunkIndex, current),
      });
      chunkIndex++;
      current = [];
      currentBytes = serializedChunkBytes(importSessionId, chunkIndex, []);
    }

    const singleRowBytes = serializedChunkBytes(importSessionId, chunkIndex, [row]);
    if (singleRowBytes >= maxBytes) {
      return { ok: false, reason: "row_too_large", rowIndex: i, byteLength: singleRowBytes };
    }

    const separator = current.length === 0 ? 0 : 1;
    current.push(row);
    currentBytes += rowBytes + separator;
  }

  if (current.length > 0) {
    chunks.push({
      chunkIndex,
      rows: current,
      byteLength: serializedChunkBytes(importSessionId, chunkIndex, current),
    });
  }

  return { ok: true, chunks };
}
