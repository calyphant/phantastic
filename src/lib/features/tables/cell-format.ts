import type { ColumnInfo } from "#lib/api/index.ts";
import { formatAbsolute } from "#lib/domain/format/time.ts";
import { formatBytes } from "#lib/domain/format/quantity.ts";
import { decodeValue, MASK_PLACEHOLDER, UNREADABLE } from "#lib/domain/values/decode.ts";
import { isDefaultInput, MASKED, type CellInput } from "#lib/domain/values/encode.ts";
import { encodingType, isComputed } from "#lib/domain/values/editor-kind.ts";
import { pgKind } from "#lib/domain/values/pg-type.ts";

// How a cell reads in the grid (Phase 4 task 25). The value is decoded first, so the grid shows
// what the editor would hold: a `bigint` past 2^53 exactly (it is a string on the wire), a masked
// value as the mask and nothing else, and a value whose form does not fit its type as Unknown
// rather than a guess (C43). Time zones are the viewer's (C26).

/** Where text longer than this is cut, with the whole value on focus. */
export const CELL_TEXT_LIMIT = 80;

export type CellDisplay =
  | { kind: "null" }
  | { kind: "masked" }
  | { kind: "unknown" }
  | { kind: "default" }
  | {
      kind: "text";
      text: string;
      /** The whole value when `text` is cut, for the focus or hover view. */
      full: string | null;
      align: "start" | "end";
      /** `<time datetime>` for a timestamp, so the raw instant stays readable. */
      datetime: string | null;
      mono: boolean;
    };

export interface CellContext {
  sensitive: boolean;
  locale: string;
  /** The viewer's IANA zone, or `undefined` for the browser's. */
  zone: string | undefined;
}

const cut = (text: string) =>
  text.length > CELL_TEXT_LIMIT
    ? { text: `${text.slice(0, CELL_TEXT_LIMIT - 1)}…`, full: text }
    : { text, full: null };

/** The bytes a base64 string holds, without decoding it. */
function base64Bytes(base64: string): number {
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

const SPECIAL_FLOATS: Record<string, string> = {
  NaN: "NaN",
  Infinity: "∞",
  "-Infinity": "−∞",
};

const arrayText = (value: readonly CellInput[]): string =>
  `[${value.map((item) => (item === null ? "NULL" : Array.isArray(item) ? arrayText(item) : String(item))).join(", ")}]`;

/** The grid's reading of one wire value in a column. */
export function formatCell(column: ColumnInfo, wire: unknown, context: CellContext): CellDisplay {
  // A row without the column (a write's answer that left it out, a column added since the read)
  // has nothing to show; it is never read as a value.
  if (wire === undefined) return { kind: "unknown" };
  const type = encodingType(column);
  const value = decodeValue(type, wire as never, { sensitive: context.sensitive });
  if (value === MASKED) return { kind: "masked" };
  if (value === UNREADABLE) return { kind: "unknown" };
  if (value === null) return { kind: "null" };
  if (isDefaultInput(value)) return { kind: "default" };

  const kind = pgKind(type);
  const text = (t: string, more: Partial<Extract<CellDisplay, { kind: "text" }>> = {}) =>
    ({ kind: "text", ...cut(t), align: "start", datetime: null, mono: false, ...more }) as const;

  if (kind.array) return text(arrayText(value as readonly CellInput[]), { mono: true });
  if (typeof value === "boolean") return text(value ? "true" : "false", { mono: true });

  const raw = value as string;
  switch (kind.kind) {
    case "smallint":
    case "integer":
    case "bigint":
    case "numeric":
      return text(raw, { align: "end", mono: true });
    case "float":
      return text(SPECIAL_FLOATS[raw] ?? raw, { align: "end", mono: true });
    case "timestamptz": {
      const shown = formatAbsolute(raw, context.zone, context.locale);
      return shown ? text(shown, { datetime: raw }) : { kind: "unknown" };
    }
    case "timestamp":
      // No zone: the wall-clock time as stored, never moved into the viewer's zone.
      return text(raw.replace("T", " "), { datetime: raw, mono: true });
    case "bytea": {
      const size = formatBytes(base64Bytes(raw), context.locale);
      return size ? text(size, { mono: true }) : { kind: "unknown" };
    }
    case "json":
      return text(raw, { mono: true });
    case "uuid":
    case "inet":
    case "cidr":
    case "macaddr":
    case "macaddr8":
    case "vector":
    case "sparsevec":
    case "range":
    case "multirange":
    case "interval":
    case "time":
    case "timetz":
    case "date":
      return text(raw, { mono: true });
    case "boolean":
    case "text":
      return text(raw);
  }
}

/** Whether the database computes the column, so its cells are marked and never edited. */
export const computedCell = (column: ColumnInfo): boolean => isComputed(column);

/**
 * A cell as plain text, for a copy and the formula bar: the whole value, never the cut one. NULL
 * and a value that cannot be read are empty; a masked value stays the mask, never a guess at it.
 */
export function cellText(display: CellDisplay): string {
  switch (display.kind) {
    case "text":
      return display.full ?? display.text;
    case "masked":
      return MASK_PLACEHOLDER;
    default:
      return "";
  }
}
