import type { ColumnInfo, EnumResponse, ForeignKeyInfo } from "#lib/api/index.ts";
import { pgKind, type ScalarKind } from "./pg-type";

// Which field editor a column gets, from its `ColumnInfo` and the table around it (Phase 4 D24,
// spreadsheet.md "Field editors"). The order is the doc's: a foreign key first, then an enum, a
// domain through its `base_type`, an array through its element, then the scalar kinds. Anything
// this build cannot check is the plain text editor, labelled so.

export type EditorKind =
  | { kind: "foreign_key"; foreignKey: ForeignKeyInfo }
  | { kind: "enum"; values: readonly string[] | null; name: string }
  | { kind: "boolean" }
  | { kind: "integer"; type: "smallint" | "integer" | "bigint" }
  | { kind: "numeric"; precision: number | null; scale: number | null }
  | { kind: "float" }
  | { kind: "text"; maxLength: number | null }
  | { kind: "uuid"; canGenerate: boolean }
  | { kind: "date" }
  | { kind: "timestamp"; zone: boolean; precision: number }
  | { kind: "time"; zone: boolean; precision: number }
  | { kind: "interval" }
  | { kind: "json"; binary: boolean }
  | { kind: "bytea" }
  | { kind: "vector"; dimensions: number | null }
  | { kind: "sparsevec" }
  | { kind: "address"; type: "inet" | "cidr" | "macaddr" | "macaddr8" }
  | { kind: "range"; bound: EditorKind | null; boundType: string | null }
  | { kind: "multirange"; range: Extract<EditorKind, { kind: "range" }> }
  | { kind: "array"; element: EditorSpec }
  | { kind: "unchecked" };

/** An editor and the type its value is encoded as (`encodeValue`'s `pgType`). */
export interface EditorSpec {
  editor: EditorKind;
  pgType: string;
}

export interface EditorContext {
  /** The schema of the table the column belongs to: an unqualified enum name is looked up there. */
  schema: string;
  foreignKeys: readonly ForeignKeyInfo[];
  enums: readonly EnumResponse[];
}

/** `is_updatable` and `is_array` have schema defaults (`true`, `false`) the wire may leave out. */
const isUpdatable = (column: ColumnInfo) => column.is_updatable ?? true;
const isArray = (column: ColumnInfo) => column.is_array ?? false;

/** A quoted, schema-qualified type name (`"My Schema"."Color"`) as its two parts, unquoted. */
function splitName(name: string): { schema: string | null; name: string } {
  const parts = name.match(/"(?:[^"]|"")*"|[^.]+/g) ?? [name];
  const clean = parts.map((part) =>
    part.startsWith('"') ? part.slice(1, -1).replaceAll('""', '"') : part
  );
  return clean.length >= 2
    ? { schema: clean[clean.length - 2], name: clean[clean.length - 1] }
    : { schema: null, name: clean[0] };
}

/** The enum a column holds, matched by `base_type` or `data_type` against the enums list. */
function findEnum(
  column: ColumnInfo,
  context: EditorContext
): { name: string; values: readonly string[] | null } {
  const typeName = (isArray(column) ? column.element_type : null) ?? column.base_type;
  const raw = (typeName ?? column.data_type).replace(/\[\]$/, "");
  const { schema, name } = splitName(raw);
  const match =
    context.enums.find((e) => e.name === name && e.schema === (schema ?? context.schema)) ??
    (schema === null ? context.enums.find((e) => e.name === name && e.schema === "public") : null);
  return { name: raw, values: match ? match.values : null };
}

/** The bound type of a built-in range; a custom range's bound type is not in `ColumnInfo`. */
const RANGE_BOUNDS: Record<string, string> = {
  int4range: "integer",
  int8range: "bigint",
  numrange: "numeric",
  daterange: "date",
  tsrange: "timestamp without time zone",
  tstzrange: "timestamp with time zone",
};

const rangeName = (type: string) =>
  type
    .trim()
    .toLowerCase()
    .replace(/^.*\./, "")
    .replace(/multirange$/, "range");

function rangeEditor(type: string): Extract<EditorKind, { kind: "range" }> {
  const boundType = RANGE_BOUNDS[rangeName(type)] ?? null;
  return {
    kind: "range",
    boundType,
    bound: boundType ? scalarEditor(pgKind(boundType), null, boundType).editor : null,
  };
}

/** Limits a scalar editor reads: the column's own, or its array element's. */
interface Limits {
  maxLength: number | null;
  precision: number | null;
  scale: number | null;
  datetimePrecision: number | null;
  hasDefault: boolean;
}

function scalarEditor(
  kind: ReturnType<typeof pgKind>,
  limits: Limits | null,
  pgType: string
): EditorSpec {
  if (kind.array) return { editor: { kind: "unchecked" }, pgType };
  const precision = limits?.datetimePrecision ?? 6;
  const editors: Record<ScalarKind, () => EditorKind> = {
    boolean: () => ({ kind: "boolean" }),
    smallint: () => ({ kind: "integer", type: "smallint" }),
    integer: () => ({ kind: "integer", type: "integer" }),
    bigint: () => ({ kind: "integer", type: "bigint" }),
    numeric: () => ({
      kind: "numeric",
      precision: limits?.precision ?? null,
      scale: limits?.scale ?? null,
    }),
    float: () => ({ kind: "float" }),
    timestamptz: () => ({ kind: "timestamp", zone: true, precision }),
    timestamp: () => ({ kind: "timestamp", zone: false, precision }),
    date: () => ({ kind: "date" }),
    time: () => ({ kind: "time", zone: false, precision }),
    timetz: () => ({ kind: "time", zone: true, precision }),
    interval: () => ({ kind: "interval" }),
    uuid: () => ({ kind: "uuid", canGenerate: !(limits?.hasDefault ?? false) }),
    vector: () => ({ kind: "vector", dimensions: kind.dimensions ?? null }),
    sparsevec: () => ({ kind: "sparsevec" }),
    inet: () => ({ kind: "address", type: "inet" }),
    cidr: () => ({ kind: "address", type: "cidr" }),
    macaddr: () => ({ kind: "address", type: "macaddr" }),
    macaddr8: () => ({ kind: "address", type: "macaddr8" }),
    range: () => rangeEditor(pgType),
    multirange: () => ({ kind: "multirange", range: rangeEditor(pgType) }),
    bytea: () => ({ kind: "bytea" }),
    json: () => ({ kind: "json", binary: kind.binary ?? false }),
    text: () => ({ kind: "text", maxLength: limits?.maxLength ?? null }),
  };
  return { editor: editors[kind.kind](), pgType };
}

/** The type a column's values are encoded as: its base type (a domain's, or an array's element). */
export function encodingType(column: ColumnInfo): string {
  const element = column.base_type ?? (isArray(column) ? column.element_type : column.data_type);
  const base = element ?? column.data_type;
  return isArray(column) && !base.endsWith("[]") ? `${base}[]` : base;
}

/** The foreign key a column belongs to, if any. A column in several takes the first. */
export const foreignKeyOf = (
  column: ColumnInfo,
  foreignKeys: readonly ForeignKeyInfo[]
): ForeignKeyInfo | undefined => foreignKeys.find((fk) => fk.columns.includes(column.name));

/** The editor for a column (D24). */
export function editorFor(column: ColumnInfo, context: EditorContext): EditorSpec {
  const pgType = encodingType(column);
  const foreignKey = foreignKeyOf(column, context.foreignKeys);
  if (foreignKey) return { editor: { kind: "foreign_key", foreignKey }, pgType };

  if (isArray(column)) {
    const elementType = pgType.replace(/\[\]$/, "");
    const element: ColumnInfo = {
      ...column,
      is_array: false,
      data_type: column.element_type ?? elementType,
      base_type: elementType,
      character_maximum_length: column.element_character_maximum_length ?? null,
      numeric_precision: column.element_numeric_precision ?? null,
      numeric_scale: column.element_numeric_scale ?? null,
      datetime_precision: column.element_datetime_precision ?? null,
      default: null,
    };
    // An array of foreign keys is not a foreign key in Postgres, so the element ignores them.
    return {
      editor: { kind: "array", element: editorFor(element, { ...context, foreignKeys: [] }) },
      pgType,
    };
  }

  switch (column.type_kind) {
    case "enum": {
      const found = findEnum(column, context);
      return { editor: { kind: "enum", ...found }, pgType };
    }
    case "composite":
    case null:
    case undefined:
      // `null` means the kind could not be read; it is never guessed (schema-editor.md).
      return { editor: { kind: "unchecked" }, pgType };
    case "range":
      return { editor: rangeEditor(column.data_type), pgType };
    case "domain":
      if (column.base_type === null || column.base_type === undefined) {
        return { editor: { kind: "unchecked" }, pgType };
      }
      break;
    case "other":
      // Multiranges report `other`; they are recognised by name. Anything else is unchecked.
      if (!pgKind(column.data_type).array && rangeName(column.data_type).endsWith("range")) {
        return {
          editor: { kind: "multirange", range: rangeEditor(column.data_type) },
          pgType: column.data_type,
        };
      }
      return { editor: { kind: "unchecked" }, pgType };
    case "base":
      break;
  }

  const kind = pgKind(pgType);
  if (
    !kind.array &&
    kind.kind === "text" &&
    !/^(text|character|varchar|char|bpchar|name|citext)/i.test(pgType)
  ) {
    // A base type this build has no editor for (a PostGIS geometry, `money`, `xml`): plain text,
    // labelled unchecked, and the server decides.
    return { editor: { kind: "unchecked" }, pgType };
  }
  return scalarEditor(kind, limitsOf(column), pgType);
}

function limitsOf(column: ColumnInfo): Limits {
  return {
    maxLength: column.character_maximum_length ?? null,
    precision: column.numeric_precision ?? null,
    scale: column.numeric_scale ?? null,
    datetimePrecision: column.datetime_precision ?? null,
    hasDefault: column.default !== null || column.identity != null,
  };
}

export type RowMode = "new" | "existing";

/**
 * Whether the person may set this column. The database computes identity `always` and generated
 * columns and any `is_updatable: false` column; a key is set on a new row only. Identity
 * `by_default` is writable and left out unless a value is typed (spreadsheet.md, "Rules").
 */
export function writable(column: ColumnInfo, mode: RowMode): boolean {
  if (!isUpdatable(column)) return false;
  if (column.identity === "always") return false;
  if (column.generated != null) return false;
  if (mode === "existing" && (column.is_primary_key ?? false)) return false;
  return true;
}

/** A column the database computes, shown read-only with its expression and hidden on a new row. */
export const isComputed = (column: ColumnInfo): boolean =>
  column.generated != null || column.identity === "always" || !isUpdatable(column);
