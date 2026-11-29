// The row editor names a column's type as the API reports it (`int8`, `numeric(10,2)`,
// `timestamp with time zone`, `_int4`, `bigint[]`). Encoding is chosen per type, never per value
// (tables.md, "Value encoding"), so every spelling is reduced to one kind here.

export type ScalarKind =
  | "smallint"
  | "integer"
  | "bigint"
  | "numeric"
  | "float"
  | "boolean"
  | "timestamptz"
  | "timestamp"
  | "date"
  | "interval"
  | "time"
  | "timetz"
  | "uuid"
  | "vector"
  | "sparsevec"
  | "inet"
  | "cidr"
  | "macaddr"
  | "macaddr8"
  | "range"
  | "multirange"
  | "bytea"
  | "json"
  | "text";

/**
 * A scalar kind, with the declared dimension of a pgvector column (`vector(3)` gives 3), which
 * the API checks on every write, and whether a JSON column is `jsonb`, which refuses `\u0000`
 * and numbers past `numeric`'s limits that `json` keeps as text.
 */
export type ScalarPgKind = {
  array: false;
  kind: ScalarKind;
  dimensions?: number;
  binary?: boolean;
};
export type PgKind = ScalarPgKind | { array: true; element: PgKind };

const ALIASES: Record<string, ScalarKind> = {
  int2: "smallint",
  smallint: "smallint",
  smallserial: "smallint",
  int4: "integer",
  int: "integer",
  integer: "integer",
  serial: "integer",
  int8: "bigint",
  bigint: "bigint",
  bigserial: "bigint",
  numeric: "numeric",
  decimal: "numeric",
  float4: "float",
  float8: "float",
  real: "float",
  "double precision": "float",
  bool: "boolean",
  boolean: "boolean",
  timestamptz: "timestamptz",
  "timestamp with time zone": "timestamptz",
  timestamp: "timestamp",
  "timestamp without time zone": "timestamp",
  date: "date",
  interval: "interval",
  time: "time",
  "time without time zone": "time",
  timetz: "timetz",
  "time with time zone": "timetz",
  uuid: "uuid",
  vector: "vector",
  halfvec: "vector",
  sparsevec: "sparsevec",
  inet: "inet",
  cidr: "cidr",
  macaddr: "macaddr",
  macaddr8: "macaddr8",
  int4range: "range",
  int8range: "range",
  numrange: "range",
  daterange: "range",
  tsrange: "range",
  tstzrange: "range",
  bytea: "bytea",
  json: "json",
  jsonb: "json",
};

/**
 * The encoding kind of a type name. Anything unlisted (text, enums, custom types) is text; a
 * custom range type is known by `type_kind`, not by name, and its text form is what is sent.
 */
export function pgKind(type: string): PgKind {
  const name = type.trim().toLowerCase();
  if (name.endsWith("[]")) return { array: true, element: pgKind(name.slice(0, -2)) };
  // Postgres names an array type after its element with a leading underscore (`_int4`).
  if (name.startsWith("_")) return { array: true, element: pgKind(name.slice(1)) };
  // A schema-qualified name (`extensions.vector(3)`) is the same type as the bare one.
  const unqualified = name.replace(/^[a-z_][a-z0-9_]*\.(?=[a-z_])/, "");
  const modifier = /\(([^)]*)\)/.exec(unqualified)?.[1];
  // `time(3) with time zone` puts its modifier in the middle, so it is cut out, not truncated.
  const base = unqualified.replace(/\s*\(.*?\)\s*/, " ").trim();
  // `type_kind` has no multirange value, so a multirange is known by its name (Phase 4 D24).
  const kind = ALIASES[base] ?? (base.endsWith("multirange") ? "multirange" : "text");
  if (kind === "vector" && modifier && /^\d+$/.test(modifier.trim())) {
    return { array: false, kind, dimensions: Number(modifier) };
  }
  if (base === "jsonb") return { array: false, kind, binary: true };
  return { array: false, kind };
}
