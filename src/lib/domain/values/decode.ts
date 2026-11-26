import { DEFAULT, MASKED, type CellInput, type JsonValue } from "./encode";
import { pgKind, type PgKind } from "./pg-type";

// The inverse of `encodeValue`: a value read from the row routes, as the editor holds it. Reads
// carry one JSON form per type (tables.md, "Value encoding"); a value in another form is
// reported as unreadable rather than guessed at.

/** The placeholder the API sends for every value of a sensitive column. */
export const MASK_PLACEHOLDER = "••••••";

/** A value whose wire form does not fit its column's type. Views show the Unknown cell (C43). */
export const UNREADABLE: Readonly<{ unreadable: true }> = Object.freeze({ unreadable: true });

export type CellValue = CellInput | typeof MASKED | typeof UNREADABLE;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isDefaultSentinel = (wire: JsonValue): boolean =>
  isRecord(wire) && Object.keys(wire).length === 1 && wire.$default === true;

function decodeAs(kind: PgKind, wire: JsonValue, top: boolean): CellValue {
  if (wire === null) return null;
  if (kind.array) {
    if (!Array.isArray(wire)) return UNREADABLE;
    const cells: CellInput[] = [];
    for (const element of wire) {
      const cell = decodeAs(kind.element, element, false);
      if (cell === UNREADABLE || cell === MASKED || cell === DEFAULT) return UNREADABLE;
      cells.push(cell as CellInput);
    }
    return cells;
  }
  // `{"$default": true}` only ever appears in a write; a json document of that shape is a document.
  if (top && kind.kind !== "json" && isDefaultSentinel(wire)) return DEFAULT;
  switch (kind.kind) {
    case "json":
      return JSON.stringify(wire);
    case "boolean":
      return typeof wire === "boolean" ? wire : UNREADABLE;
    case "smallint":
    case "integer":
    case "bigint":
      if (typeof wire === "number") return Number.isSafeInteger(wire) ? String(wire) : UNREADABLE;
      return typeof wire === "string" && /^-?\d+$/.test(wire) ? wire : UNREADABLE;
    case "numeric":
    case "float":
      // An older server sent numbers; their text is what the editor shows either way.
      if (typeof wire === "number") return Number.isFinite(wire) ? String(wire) : UNREADABLE;
      return typeof wire === "string" ? wire : UNREADABLE;
    case "vector":
      // The text form as read, or the JSON array this editor wrote, shown in the text form.
      if (Array.isArray(wire)) {
        return wire.every((n) => typeof n === "number" && Number.isFinite(n))
          ? `[${wire.join(",")}]`
          : UNREADABLE;
      }
      return typeof wire === "string" ? wire : UNREADABLE;
    case "multirange":
      // A multirange may be written as an array of range texts; it reads back as one text.
      return typeof wire === "string" ? wire : UNREADABLE;
    case "interval":
      // Before ISO durations the API sent a number of seconds.
      if (typeof wire === "number") return Number.isFinite(wire) ? `PT${wire}S` : UNREADABLE;
      return typeof wire === "string" ? wire : UNREADABLE;
    default:
      return typeof wire === "string" ? wire : UNREADABLE;
  }
}

/**
 * The editor's value for `wire` read from a column of `pgType`. A sensitive column decodes to
 * `MASKED` whatever was sent, and so does the placeholder in a column whose type is not text,
 * so a masked value can never be read back as data and written.
 */
export function decodeValue(
  pgType: string,
  wire: JsonValue,
  options: { sensitive?: boolean } = {}
): CellValue {
  const kind = pgKind(pgType);
  if (options.sensitive) return MASKED;
  if (wire === MASK_PLACEHOLDER && (kind.array || kind.kind !== "text")) return MASKED;
  return decodeAs(kind, wire, true);
}
