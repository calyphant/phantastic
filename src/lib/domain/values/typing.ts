import type { EditorKind } from "./editor-kind.ts";

// What a field accepts while it is being typed (spreadsheet.md, "Field editors"). Each rule says
// whether a text could still become a valid value as more is typed, so `-`, `1.` and `1e` pass
// and a letter in a number never does. A key or a paste that would break the rule is not taken
// at all; the field's check (`checkField`) and then the server still judge the finished value.

/** Whether `text` could still become a value as more is typed. */
export type TypingRule = (text: string) => boolean;

const SPECIAL = /^-?(NaN|Infinity)$/;

/** Whole numbers: an optional leading minus, then digits. */
export const wholeNumber: TypingRule = (text) => /^-?\d*$/.test(text);

/** A decimal: digits, one point, a leading minus; at most `scale` digits after the point and
 * `precision - scale` before it, when the column declares them. */
export function decimal(precision: number | null, scale: number | null): TypingRule {
  return (text) => {
    if (SPECIAL.test(text)) return true;
    const match = /^-?(\d*)(?:\.(\d*))?$/.exec(text);
    if (!match) return false;
    const [, whole, fraction = ""] = match;
    if (scale !== null && fraction.length > scale) return false;
    if (scale === 0 && text.includes(".")) return false;
    const significant = whole.replace(/^0+(?=\d)/, "");
    return precision === null || significant.length <= precision - (scale ?? 0);
  };
}

/** A float: a decimal with an exponent (`1.5e-3`), or NaN and ±Infinity set by their buttons. */
export const float: TypingRule = (text) =>
  SPECIAL.test(text) || /^-?\d*(?:\.\d*)?(?:[eE][-+]?\d*)?$/.test(text);

/** A UUID: hex digits and dashes, in braces if typed so, never longer than a braced one. */
export const uuid: TypingRule = (text) => /^\{?[0-9a-fA-F-]*\}?$/.test(text) && text.length <= 38;

/** An IPv4 or IPv6 address, with a `/` prefix length for a network. */
export const ipAddress: TypingRule = (text) => /^[0-9a-fA-F.:/]*$/.test(text);

/** A MAC address in any of the forms Postgres reads (`08:00:2b:…`, `0800.2b01.0203`, `-`). */
export const macAddress: TypingRule = (text) => /^[0-9a-fA-F:.-]*$/.test(text);

/** A sparse vector, `{1:0.5,3:2}/5`. */
export const sparseVector: TypingRule = (text) => /^[\d{}:.,/eE+\s-]*$/.test(text);

/** Fractional seconds: digits only, no more than the column keeps. */
export const fraction =
  (precision: number): TypingRule =>
  (text) =>
    /^\d*$/.test(text) && text.length <= precision;

/** A UTC offset, `+05:30` or `-08`. */
export const utcOffset: TypingRule = (text) => /^[+-]?\d{0,2}(?::\d{0,2})?$/.test(text);

/** The rule for an editor's own text box, or `null` for a kind typed freely (text, JSON). */
export function typingRule(editor: EditorKind): TypingRule | null {
  switch (editor.kind) {
    case "integer":
      return wholeNumber;
    case "numeric":
      return decimal(editor.precision, editor.scale);
    case "float":
      return float;
    case "uuid":
      return uuid;
    case "address":
      return editor.type === "inet" || editor.type === "cidr" ? ipAddress : macAddress;
    case "sparsevec":
      return sparseVector;
    default:
      return null;
  }
}
