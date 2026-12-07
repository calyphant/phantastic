import type { ColumnTypeEntry } from "#lib/api/index.ts";

// The column type catalogue (Phase 5 D15; schema-editor.md, `GET /column-types`). The console
// does not call the route: it holds the catalogue as this constant, diffed by hand when the
// backend changes it. The names, the extension each type needs and `vector`'s dimension presets
// and bounds, and the smart defaults by type, are the doc's (backend question 77, answered); a
// type the table below leaves out has none, as the route returns `[]` for it.

const NAMES = [
  "timetz",
  "bit",
  "varbit",
  "jsonpath",
  "xml",
  "int4multirange",
  "int8multirange",
  "nummultirange",
  "tsmultirange",
  "tstzmultirange",
  "datemultirange",
  "smallint",
  "integer",
  "bigint",
  "decimal",
  "numeric",
  "real",
  "double_precision",
  "serial",
  "bigserial",
  "smallserial",
  "text",
  "varchar",
  "char",
  "citext",
  "boolean",
  "date",
  "time",
  "timestamp",
  "timestamptz",
  "interval",
  "uuid",
  "json",
  "jsonb",
  "bytea",
  "inet",
  "cidr",
  "macaddr",
  "macaddr8",
  "int4range",
  "int8range",
  "numrange",
  "tsrange",
  "tstzrange",
  "daterange",
  "tsvector",
  "tsquery",
  "money",
  "point",
  "line",
  "lseg",
  "box",
  "path",
  "polygon",
  "circle",
  "vector",
  "geometry",
  "geography",
  "hstore",
  "ltree",
] as const;

export type ColumnTypeName = (typeof NAMES)[number];

const EXTENSIONS: Partial<Record<ColumnTypeName, string>> = {
  citext: "citext",
  vector: "vector",
  geometry: "postgis",
  geography: "postgis",
  hstore: "hstore",
  ltree: "ltree",
};

type SmartDefaults = ColumnTypeEntry["smart_defaults"];

const NUMBER: SmartDefaults = [
  { label: "Zero", value: "zero" },
  { label: "One", value: "one" },
];
const TIME: SmartDefaults = [{ label: "Current Time", value: "current_time" }];
const TIMESTAMP: SmartDefaults = [
  { label: "Current Timestamp", value: "current_timestamp" },
  { label: "Now (with timezone)", value: "now" },
];

const SMART_DEFAULTS: Partial<Record<ColumnTypeName, SmartDefaults>> = {
  smallint: NUMBER,
  integer: NUMBER,
  bigint: NUMBER,
  decimal: NUMBER,
  numeric: NUMBER,
  boolean: [
    { label: "True", value: "true" },
    { label: "False", value: "false" },
  ],
  date: [{ label: "Today", value: "current_date" }],
  time: TIME,
  timetz: TIME,
  timestamp: TIMESTAMP,
  timestamptz: TIMESTAMP,
  jsonb: [
    { label: "Empty Object", value: "empty_object" },
    { label: "Empty Array", value: "empty_array" },
  ],
  uuid: [
    { label: "Auto Generate (UUID4)", value: "auto_uuid" },
    { label: "Auto Generate (UUID7 — time-ordered)", value: "auto_uuidv7" },
  ],
};

const VECTOR: Partial<ColumnTypeEntry> = {
  vector_dimension_presets: {
    openai_small: 1536,
    openai_large: 3072,
    openai_ada: 1536,
    cohere_v3: 1024,
    gemini: 768,
    nomic: 768,
    clip: 512,
    minilm: 384,
  },
  vector_dimensions_min: 1,
  vector_dimensions_max: 16000,
  note: "Requires pgvector extension and a vector_dimensions value. Use the dimension preset that matches your embedding model.",
};

export const COLUMN_TYPES: readonly ColumnTypeEntry[] = NAMES.map((name) => ({
  name,
  type: name.replace(/_/g, " ").toUpperCase(),
  requires_extension: EXTENSIONS[name] ?? null,
  smart_defaults: SMART_DEFAULTS[name] ?? [],
  ...(name === "vector" ? VECTOR : {}),
}));

export function typeByName(name: string): ColumnTypeEntry | undefined {
  return COLUMN_TYPES.find((entry) => entry.name === name);
}

/** The SQL type name a form sends, from the catalogue name: `double_precision` is `double precision`. */
const SQL_NAME: Partial<Record<ColumnTypeName, string>> = {
  double_precision: "double precision",
};

const WITH_LENGTH = new Set(["varchar", "char", "bit", "varbit"]);
const WITH_PRECISION = new Set(["numeric", "decimal"]);

export interface TypeOptions {
  /** `varchar(n)`, `char(n)`, `bit(n)`, `varbit(n)`. */
  length?: number | null;
  /** `numeric(p, s)`, `decimal(p, s)`. */
  precision?: number | null;
  scale?: number | null;
  /** `vector(n)`. */
  dimensions?: number | null;
  array?: boolean;
}

/** Whether the type takes a length, a precision and scale, or vector dimensions. */
export function typeShape(name: string): "length" | "precision" | "dimensions" | "plain" {
  if (WITH_LENGTH.has(name)) return "length";
  if (WITH_PRECISION.has(name)) return "precision";
  if (name === "vector") return "dimensions";
  return "plain";
}

/** The `data_type` text a column form sends: `varchar(255)`, `numeric(10,2)`, `vector(1536)`, `text[]`. */
export function typeSql(entry: Pick<ColumnTypeEntry, "name">, options: TypeOptions = {}): string {
  const base = SQL_NAME[entry.name as ColumnTypeName] ?? entry.name;
  let sql = base;
  switch (typeShape(entry.name)) {
    case "length":
      if (options.length) sql = `${base}(${options.length})`;
      break;
    case "precision":
      if (options.precision) {
        sql =
          options.scale !== null && options.scale !== undefined
            ? `${base}(${options.precision},${options.scale})`
            : `${base}(${options.precision})`;
      }
      break;
    case "dimensions":
      if (options.dimensions) sql = `${base}(${options.dimensions})`;
      break;
    case "plain":
      break;
  }
  return options.array ? `${sql}[]` : sql;
}
