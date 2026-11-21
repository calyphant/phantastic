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
  | "bytea"
  | "json"
  | "text";

export type PgKind = { array: false; kind: ScalarKind } | { array: true; element: PgKind };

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
  bytea: "bytea",
  json: "json",
  jsonb: "json",
};

/** The encoding kind of a type name. Anything unlisted (text, uuid, enums, ranges) is text. */
export function pgKind(type: string): PgKind {
  const name = type.trim().toLowerCase();
  if (name.endsWith("[]")) return { array: true, element: pgKind(name.slice(0, -2)) };
  // Postgres names an array type after its element with a leading underscore (`_int4`).
  if (name.startsWith("_")) return { array: true, element: pgKind(name.slice(1)) };
  const base = name.replace(/\s*\(.*\)\s*/, " ").trim();
  return { array: false, kind: ALIASES[base] ?? "text" };
}
