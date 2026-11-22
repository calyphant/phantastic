// Strict checks for the identity fields of the auth forms. They run in the browser and again on
// the server (a form action), and the API stays the final gate. Limits come from the generated
// request schemas (`EMAIL_MAX`, `NAME_MAX` are the same numbers: 255 and 120).

export const EMAIL_MAX = 255;
export const NAME_MAX = 120;

// Local part: letters, digits and the usual specials, no leading, trailing or doubled dot.
// Domain: dot separated labels of letters, digits and inner hyphens, ending in a 2+ letter TLD.
const LOCAL = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const LABEL = /^[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
const TLD = /^[A-Za-z]{2,63}$/;

export type EmailProblem = "empty" | "too_long" | "format";

/** The problem with an address, or `null`. It is trimmed by the caller; a space inside fails. */
export function emailProblem(value: string): EmailProblem | null {
  if (value.length === 0) return "empty";
  if (value.length > EMAIL_MAX) return "too_long";
  const at = value.lastIndexOf("@");
  if (at < 1 || at !== value.indexOf("@")) return "format";
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  if (local.length > 64 || !LOCAL.test(local)) return "format";
  const labels = domain.split(".");
  if (labels.length < 2) return "format";
  if (!labels.every((label) => LABEL.test(label))) return "format";
  if (!TLD.test(labels[labels.length - 1]!)) return "format";
  return null;
}

export type NameProblem = "empty" | "too_long" | "characters";

/** A display name: 1 to 120 characters once trimmed, with no control or bidirectional override characters. */
export function nameProblem(value: string): NameProblem | null {
  const name = value.trim();
  if (name.length === 0) return "empty";
  if ([...name].length > NAME_MAX) return "too_long";
  // Controls, and the bidirectional overrides that can make a name read as something else.
  if (/[\p{Cc}\p{Cf}‪-‮⁦-⁩]/u.test(name)) return "characters";
  return null;
}

/** An emailed link's token: the API's own pattern (1 to 128 URL-safe characters). */
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
export const isToken = (value: string | null | undefined): value is string =>
  typeof value === "string" && TOKEN_PATTERN.test(value);
