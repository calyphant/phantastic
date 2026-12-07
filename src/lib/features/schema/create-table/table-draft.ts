import type {
  CheckOperator,
  ColumnDefinition,
  CreateTableBody,
  ForeignKeyDefinition,
  IndexDefinition,
  PolicyDefinition,
  SchemaChange,
} from "#lib/api/index.ts";
import { isIdentifier } from "#lib/domain/tables/identifier.ts";
import { choiceColumn, emptyChoice } from "../columns/choice.ts";
import type { TypeChoice } from "../columns/ColumnTypePicker.svelte";

// New table's draft (Phase 5 task 64, D22): every part of `POST /schema/{id}/tables` held in one
// value, and the one body built from it. Foreign keys go only in `foreign_keys`
// (`table_foreign_keys` is never set), and no index is `concurrently`, which the bundle refuses.

export type FkAction = NonNullable<ForeignKeyDefinition["on_delete"]>;

export interface ColumnDraft {
  key: number;
  name: string;
  type: TypeChoice;
  nullable: boolean;
  unique: boolean;
  primaryKey: boolean;
  default: string;
  comment: string;
}

export interface ForeignKeyDraft {
  key: number;
  name: string;
  refSchema: string;
  refTable: string;
  /** Local and referenced columns, paired by position. */
  pairs: { column: string; ref: string }[];
  onDelete: FkAction;
  onUpdate: FkAction;
}

interface IndexDraft {
  key: number;
  name: string;
  columns: string[];
  method: string;
  unique: boolean;
  predicate: string;
}

interface UniqueDraft {
  key: number;
  name: string;
  columns: string[];
}

interface CheckDraft {
  key: number;
  name: string;
  column: string;
  operator: CheckOperator;
  value: string;
}

export interface TableDraft {
  name: string;
  comment: string;
  columns: ColumnDraft[];
  foreignKeys: ForeignKeyDraft[];
  indexes: IndexDraft[];
  uniques: UniqueDraft[];
  checks: CheckDraft[];
  rls: { enabled: boolean; forced: boolean; policies: PolicyDefinition[] };
}

let serial = 0;
/** A key for a list row, so a removed row does not hand its state to the next one. */
export const nextKey = (): number => ++serial;

export function newColumn(name = ""): ColumnDraft {
  return {
    key: nextKey(),
    name,
    type: emptyChoice("text"),
    nullable: true,
    unique: false,
    primaryKey: false,
    default: "",
    comment: "",
  };
}

/** A new table starts with the common key: `id uuid`, generated, the primary key. */
export function emptyTable(): TableDraft {
  return {
    name: "",
    comment: "",
    columns: [
      {
        ...newColumn("id"),
        type: emptyChoice("uuid"),
        nullable: false,
        primaryKey: true,
        default: "auto_uuid",
      },
    ],
    foreignKeys: [],
    indexes: [],
    uniques: [],
    checks: [],
    rls: { enabled: false, forced: false, policies: [] },
  };
}

export const NO_VALUE: ReadonlySet<CheckOperator> = new Set(["IS NULL", "IS NOT NULL"]);

/** A number when the text reads as one, so `>= 0` is sent as a number, else the text. */
function checkValue(text: string): string | number {
  const trimmed = text.trim();
  return trimmed !== "" && Number.isFinite(Number(trimmed)) ? Number(trimmed) : trimmed;
}

/**
 * The body for `createTable`, without the flow's fields. One key column is `primary_key` on that
 * column; two or more are `composite_pk`, and no column carries `primary_key` (the server
 * refuses both at once).
 */
export function toCreateTableBody(
  draft: TableDraft,
  schema: string
): SchemaChange<CreateTableBody> {
  const keys = draft.columns.filter((c) => c.primaryKey).map((c) => c.name.trim());
  const composite = keys.length > 1;
  const columns: ColumnDefinition[] = draft.columns.map((c) => ({
    name: c.name.trim(),
    ...choiceColumn(c.type),
    nullable: c.primaryKey ? false : c.nullable,
    unique: c.unique,
    primary_key: c.primaryKey && !composite,
    default: c.default.trim() || null,
    comment: c.comment.trim() || null,
  }));
  const indexes: IndexDefinition[] = draft.indexes.map((i) => ({
    name: i.name.trim(),
    columns: i.columns,
    method: i.method,
    unique: i.unique,
    predicate: i.predicate.trim() || null,
  }));
  return {
    schema_name: schema,
    table_name: draft.name.trim(),
    columns,
    ...(composite ? { composite_pk: keys } : {}),
    foreign_keys: draft.foreignKeys.map((fk) => ({
      name: fk.name.trim(),
      columns: fk.pairs.map((p) => p.column),
      ref_schema: fk.refSchema,
      ref_table: fk.refTable,
      ref_columns: fk.pairs.map((p) => p.ref),
      on_delete: fk.onDelete,
      on_update: fk.onUpdate,
    })),
    indexes,
    unique_constraints: draft.uniques.map((u) => ({ name: u.name.trim(), columns: u.columns })),
    check_constraints: draft.checks.map((c) => ({
      name: c.name.trim(),
      column_name: c.column,
      constraint: NO_VALUE.has(c.operator)
        ? { operator: c.operator }
        : { operator: c.operator, value: checkValue(c.value) },
    })),
    rls: draft.rls.enabled
      ? { enabled: true, forced: draft.rls.forced, policies: draft.rls.policies }
      : null,
  };
}

export type TableProblem =
  | "table_name"
  | "no_columns"
  | "column_name"
  | "column_repeated"
  | "column_type"
  | "foreign_key"
  | "index"
  | "unique"
  | "check"
  | "policy_name";

/**
 * What the server would refuse, by section, so the preview waits for a draft it would take. The
 * server checks the same and more; this only says it sooner.
 */
export function checkTable(draft: TableDraft): Partial<Record<TableProblem, true>> {
  const out: Partial<Record<TableProblem, true>> = {};
  if (!isIdentifier(draft.name.trim())) out.table_name = true;
  if (draft.columns.length === 0) out.no_columns = true;
  const names = draft.columns.map((c) => c.name.trim());
  if (names.some((n) => !isIdentifier(n))) out.column_name = true;
  if (new Set(names).size !== names.length) out.column_repeated = true;
  if (draft.columns.some((c) => c.type.name === "")) out.column_type = true;
  const known = new Set(names);
  const refers = (list: readonly string[]) => list.length > 0 && list.every((n) => known.has(n));
  if (
    draft.foreignKeys.some(
      (fk) =>
        !fk.name.trim() ||
        !fk.refTable ||
        !refers(fk.pairs.map((p) => p.column)) ||
        fk.pairs.some((p) => !p.ref)
    )
  ) {
    out.foreign_key = true;
  }
  if (draft.indexes.some((i) => !i.name.trim() || !refers(i.columns))) out.index = true;
  if (draft.uniques.some((u) => !u.name.trim() || !refers(u.columns))) out.unique = true;
  if (
    draft.checks.some(
      (c) =>
        !c.name.trim() ||
        !known.has(c.column) ||
        (!NO_VALUE.has(c.operator) && c.value.trim() === "")
    )
  ) {
    out.check = true;
  }
  if (draft.rls.policies.some((p) => !p.name.trim())) out.policy_name = true;
  return out;
}
