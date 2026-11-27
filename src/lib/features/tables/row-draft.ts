import type { ColumnInfo, RowUpdate, WireRow } from "#lib/api/index.ts";
import { checkField, type CheckFailure } from "#lib/domain/values/check.ts";
import { decodeValue } from "#lib/domain/values/decode.ts";
import type { CellInput, JsonValue } from "#lib/domain/values/encode.ts";
import { encodingType, type EditorSpec } from "#lib/domain/values/editor-kind.ts";
import {
  fieldRefusal,
  isUntouched,
  UNTOUCHED,
  type FieldValue,
} from "#lib/features/values/field-value.ts";

// A row being written, and the bodies it becomes (Phase 4 D14). A column left untouched is left
// out: on insert it takes the database's default, on update it is not touched. `row_version` is
// the row exactly as it was read (the wire values, never re-encoded) without its masked columns,
// whose values were never read and which the server leaves out of the check.

export type DraftFields = Record<string, FieldValue>;

export interface RowDraft {
  /** `rowIdentity` of the row (D7), or a client id for a new row. */
  identity: string;
  mode: "new" | "existing";
  /** The row as read; `null` for a new row. */
  read: WireRow | null;
  fields: DraftFields;
}

export type BuiltBody<T> =
  { ok: true; body: T } | { ok: false; errors: Record<string, CheckFailure> };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Every touched field encoded, or the field errors that stop it. */
function encodeTouched(
  fields: DraftFields,
  specs: Readonly<Record<string, EditorSpec>>,
  sensitive: readonly string[]
): BuiltBody<Record<string, JsonValue>> {
  const data: Record<string, JsonValue> = {};
  const errors: Record<string, CheckFailure> = {};
  for (const [name, value] of Object.entries(fields)) {
    if (isUntouched(value)) continue;
    const spec = specs[name];
    if (!spec) continue;
    const refusal = fieldRefusal(spec, value, sensitive.includes(name));
    if (refusal) {
      errors[name] = refusal;
      continue;
    }
    const checked = checkField(spec, value);
    if (checked.ok) data[name] = checked.wire;
    else errors[name] = checked.reason;
  }
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, body: data };
}

/** `data` for an insert: only the columns the person touched. */
export function toInsert(
  fields: DraftFields,
  specs: Readonly<Record<string, EditorSpec>>,
  sensitive: readonly string[] = []
): BuiltBody<WireRow> {
  return encodeTouched(fields, specs, sensitive);
}

/** The row as read without its masked columns: what `row_version` sends. */
export function rowVersionOf(read: WireRow, sensitive: readonly string[]): WireRow {
  return Object.fromEntries(Object.entries(read).filter(([name]) => !sensitive.includes(name)));
}

/**
 * `data` and `row_version` for an update: only the columns whose value differs from the row as
 * read. A touched field set back to what was read is not a change and is not sent.
 */
export function toUpdate(
  fields: DraftFields,
  read: WireRow,
  sensitive: readonly string[],
  specs: Readonly<Record<string, EditorSpec>>
): BuiltBody<RowUpdate> {
  const encoded = encodeTouched(fields, specs, sensitive);
  if (!encoded.ok) return encoded;
  const data = Object.fromEntries(
    Object.entries(encoded.body).filter(
      ([name, wire]) => sensitive.includes(name) || !unchanged(wire, read[name], specs[name])
    )
  );
  return { ok: true, body: { data, row_version: rowVersionOf(read, sensitive) } };
}

/**
 * Whether a field's wire value is the value as read. Some types are sent in another form than
 * they are read in (a `json` document is read as an object and sent as its text), so the value as
 * read is also compared after the same decode and encode the field went through: an untouched
 * document is then never sent as a change.
 */
function unchanged(wire: JsonValue, read: unknown, spec: EditorSpec | undefined): boolean {
  if (same(wire, read)) return true;
  if (!spec || read === undefined) return false;
  const decoded = decodeValue(spec.pgType, read as JsonValue);
  if (typeof decoded === "object" && decoded !== null && !Array.isArray(decoded)) return false;
  const checked = checkField(spec, decoded as CellInput);
  return checked.ok && same(wire, checked.wire);
}

/** The fields of a new row: every column untouched. */
export const blankFields = (columns: readonly ColumnInfo[]): DraftFields =>
  Object.fromEntries(columns.map((c) => [c.name, UNTOUCHED]));

/** What a field shows when the person starts editing it: the value as read, decoded. */
export function startValue(column: ColumnInfo, read: WireRow, masked: boolean): FieldValue {
  if (masked) return UNTOUCHED;
  const value = decodeValue(encodingType(column), read[column.name] as JsonValue);
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? // MASKED, UNREADABLE or DEFAULT: nothing the person can edit from.
      UNTOUCHED
    : (value as CellInput);
}

/** Whether any touched field differs from the row as read (an insert: whether any is touched). */
export function isDirty(
  draft: RowDraft,
  specs: Readonly<Record<string, EditorSpec>>,
  sensitive: readonly string[]
) {
  const touched = Object.entries(draft.fields).filter(([, v]) => !isUntouched(v));
  if (touched.length === 0) return false;
  if (draft.mode === "new" || !draft.read) return true;
  const built = toUpdate(draft.fields, draft.read, sensitive, specs);
  return !built.ok || Object.keys(built.body.data).length > 0;
}
