import {
  encodeValue,
  isDefaultInput,
  type CellInput,
  type EncodeFailure,
  type JsonValue,
} from "./encode";
import type { EditorKind, EditorSpec } from "./editor-kind";

// A field's own checks before anything is sent (spreadsheet.md, "Field editors", Client check):
// the column's declared limits on top of the type's form, which `encodeValue` checks. The server
// still decides; these only stop a value the server is sure to refuse.

export type CheckFailure =
  | EncodeFailure
  | "too_many_digits"
  | "too_many_decimals"
  | "too_long"
  | "too_precise"
  | "not_listed";

export type Checked = { ok: true; wire: JsonValue } | { ok: false; reason: CheckFailure };

/** Digits before and after the point of a decimal string, sign and point not counted. */
function digitsOf(text: string): { whole: number; fraction: number } {
  const [whole = "", fraction = ""] = text.trim().replace(/^-/, "").split(".");
  return { whole: whole.replace(/^0+(?=\d)/, "").length, fraction: fraction.length };
}

function limitFailure(editor: EditorKind, input: CellInput): CheckFailure | null {
  if (input === null || isDefaultInput(input) || typeof input !== "string") return null;
  switch (editor.kind) {
    case "numeric": {
      if (/^-?(NaN|Infinity)$/.test(input.trim())) return null;
      const { whole, fraction } = digitsOf(input);
      if (editor.scale !== null && fraction > editor.scale) return "too_many_decimals";
      if (editor.precision !== null && whole > editor.precision - (editor.scale ?? 0)) {
        return "too_many_digits";
      }
      return null;
    }
    case "text":
      // Postgres counts characters, not UTF-16 units, so an emoji is one.
      return editor.maxLength !== null && [...input].length > editor.maxLength ? "too_long" : null;
    case "timestamp":
    case "time": {
      const fraction = /[.,](\d+)/.exec(input)?.[1] ?? "";
      return fraction.replace(/0+$/, "").length > editor.precision ? "too_precise" : null;
    }
    case "enum":
      return editor.values !== null && !editor.values.includes(input) ? "not_listed" : null;
    default:
      return null;
  }
}

/**
 * A field's value checked against its editor and encoded for the wire. An array's items are each
 * checked as the element (`null` items allowed), with the element's own limits.
 */
export function checkField(spec: EditorSpec, input: CellInput): Checked {
  const own = limitFailure(spec.editor, input);
  if (own) return { ok: false, reason: own };
  if (spec.editor.kind === "array" && Array.isArray(input)) {
    const element = spec.editor.element;
    const walk = (items: readonly CellInput[]): CheckFailure | null => {
      for (const item of items) {
        const failure = Array.isArray(item) ? walk(item) : limitFailure(element.editor, item);
        if (failure) return failure;
      }
      return null;
    };
    const failure = walk(input);
    if (failure) return { ok: false, reason: failure };
  }
  return encodeValue(spec.pgType, input);
}
