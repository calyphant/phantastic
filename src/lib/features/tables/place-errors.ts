import type {
  CheckConstraintInfo,
  ColumnInfo,
  ForeignKeyInfo,
  TableRefusal,
} from "#lib/api/index.ts";
import { refusalMessage } from "./messages.ts";

// Where a refused write's message lands (spreadsheet.md, "Server errors land on the field"), and
// what the grid does about it (D18, D25). Nothing here quotes a value: the messages name columns
// and constraints only.

/** What the page does after the refusal, beside showing it. */
export type RefusalAction =
  /** The key changed: read `GET .../pk` again (D18). */
  | "refetch_pk"
  /** The structure changed: read the table's detail again (D18). */
  | "refetch_structure"
  /** Drop the selection and the edit layer's addresses (D18). */
  | "forget_rows"
  /** Writes wait for a reload of the structure (`STALE_SCHEMA`). */
  | "mark_stale"
  /** The database refused what the stored access allowed: read the connection again (D25). */
  | "refetch_connection";

export interface PlacedErrors {
  /** Messages on fields, by column. */
  fields: Record<string, string>;
  /** Messages on the panel's "Rules" list, by constraint name. */
  rules: Record<string, string>;
  /** Messages at the top of the panel or in the toast. */
  panel: string[];
  actions: RefusalAction[];
  /** Seconds to keep Save disabled after a `429`. */
  retryAfter: number | null;
}

export interface TableShape {
  columns: readonly ColumnInfo[];
  checks: readonly CheckConstraintInfo[];
  foreignKeys: readonly ForeignKeyInfo[];
}

const empty = (): PlacedErrors => ({
  fields: {},
  rules: {},
  panel: [],
  actions: [],
  retryAfter: null,
});

export function placeErrors(refusal: TableRefusal, table: TableShape): PlacedErrors {
  const placed = empty();
  const message = refusalMessage(refusal);
  const known = (column: string | null | undefined): column is string =>
    !!column && table.columns.some((c) => c.name === column);
  const onField = (column: string | null | undefined) => {
    if (known(column)) placed.fields[column] = message;
    else placed.panel.push(message);
  };

  switch (refusal.kind) {
    case "invalid_value":
    case "masked_write":
    case "invalid_default":
      onField(refusal.column);
      break;
    case "not_writable":
      onField(refusal.column);
      placed.actions.push("refetch_structure");
      break;
    case "unknown_column":
      placed.panel.push(message);
      placed.actions.push("refetch_structure");
      break;
    case "constraint": {
      const { columns, constraint, pk } = refusal.detail;
      const named = (columns ?? []).filter(known);
      if (named.length > 0) {
        for (const column of named) placed.fields[column] = message;
      } else if (constraint && table.checks.some((check) => check.name === constraint)) {
        // `columns: null` (a domain check) or `[]`: the message goes on the matching rule.
        placed.rules[constraint] = message;
      } else {
        placed.panel.push(message);
      }
      // Bulk update says which row failed, as it was sent; the whole batch was rolled back.
      if (pk !== undefined && pk !== null) placed.panel.push(message);
      break;
    }
    case "foreign_key": {
      if (refusal.code === "FK_VIOLATION" || refusal.code === "FK_DELETE_BLOCKED") {
        placed.panel.push(message);
        break;
      }
      if (known(refusal.column)) {
        placed.fields[refusal.column] = message;
        break;
      }
      // An update names no column: the constraint's own columns carry it.
      const key = table.foreignKeys.find((fk) => fk.name === refusal.constraint);
      const columns = (key?.columns ?? []).filter(known);
      if (columns.length > 0) for (const column of columns) placed.fields[column] = message;
      else placed.panel.push(message);
      break;
    }
    case "pk_mismatch":
    case "no_primary_key":
      placed.panel.push(message);
      placed.actions.push("refetch_pk", "forget_rows");
      break;
    case "stale_schema":
      placed.panel.push(message);
      placed.actions.push("mark_stale");
      break;
    case "missing_grant":
    case "rls_violation":
    case "read_only_connection":
    case "access_unverified":
      placed.panel.push(message);
      placed.actions.push("refetch_connection");
      break;
    case "rate_limited":
      placed.panel.push(message);
      placed.retryAfter = refusal.retryAfter ?? 30;
      break;
    default:
      placed.panel.push(message);
  }
  return placed;
}
