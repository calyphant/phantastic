import { checkField, type CheckFailure } from "#lib/domain/values/check.ts";
import { MASK_PLACEHOLDER } from "#lib/domain/values/decode.ts";
import type { CellInput } from "#lib/domain/values/encode.ts";
import type { EditorSpec } from "#lib/domain/values/editor-kind.ts";

// A field's value as the row editor holds it (spreadsheet.md, "Rules for every editor"):
// untouched, NULL, DEFAULT, or a value. Untouched is not NULL: on insert it means the database's
// default, on update it means the column is not sent at all.

/** The field was not touched: it is left out of `data`. */
export const UNTOUCHED: Readonly<{ untouched: true }> = Object.freeze({ untouched: true });

export type FieldValue = CellInput | typeof UNTOUCHED;

/** Where a field is used: a new row, an existing row, a filter, or a bulk edit. */
export type FieldMode = "new" | "existing" | "filter" | "bulk";

/** By shape: a value held in `$state` is a proxy of the frozen sentinel, not the sentinel itself. */
export const isUntouched = (value: FieldValue): value is typeof UNTOUCHED =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  (value as { untouched?: unknown }).untouched === true;

/**
 * Why a field's value cannot be sent, or `null` when it can (or is untouched). A masked column
 * never sends the mask placeholder: the server would refuse it with `MASKED_VALUE_WRITE`, and
 * the stored value is not the mask.
 */
export function fieldRefusal(
  spec: EditorSpec,
  value: FieldValue,
  masked: boolean
): CheckFailure | null {
  if (isUntouched(value)) return null;
  if (masked && containsMask(value)) return "masked";
  const checked = checkField(spec, value);
  return checked.ok ? null : checked.reason;
}

const containsMask = (value: CellInput): boolean =>
  value === MASK_PLACEHOLDER || (Array.isArray(value) && value.some(containsMask));
