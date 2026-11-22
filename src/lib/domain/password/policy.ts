import { DIGITS, LOWER, SYMBOLS, UPPER } from "./charsets.ts";

// The password rules for choosing a new password (sign-up, reset, change). The API accepts 8 to
// 128 characters of anything; the console asks for more when a person picks one, and never when
// they sign in (a legacy password must still work, and a wrong one must give the one credential
// message, C11).

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

/** A few of the most used passwords, matched after lowercasing and removing non-letters. */
const COMMON = [
  "password",
  "passw0rd",
  "qwerty",
  "letmein",
  "welcome",
  "iloveyou",
  "admin",
  "abc123",
  "monkey",
  "dragon",
  "football",
  "postgres",
  "calyphant",
];

export type PasswordRule = "length" | "lower" | "upper" | "digit" | "symbol";

export interface PasswordChecks {
  length: boolean;
  lower: boolean;
  upper: boolean;
  digit: boolean;
  symbol: boolean;
}

const has = (value: string, set: string) => [...value].some((c) => set.includes(c));
/** Any character that is not a letter or a digit counts as a symbol (`é` is a letter). */
const hasSymbol = (value: string) =>
  [...value].some((c) => !/[\p{L}\p{N}]/u.test(c) && c !== " ") || has(value, SYMBOLS);

export function checksOf(value: string): PasswordChecks {
  return {
    length: value.length >= PASSWORD_MIN,
    lower: /\p{Ll}/u.test(value) || has(value, LOWER),
    upper: /\p{Lu}/u.test(value) || has(value, UPPER),
    digit: has(value, DIGITS),
    symbol: hasSymbol(value),
  };
}

export type PasswordProblem =
  PasswordRule | "too_long" | "whitespace" | "common" | "repeats" | "contains_email";

/**
 * Everything wrong with a new password, in the order the form shows it. `email` is optional: when
 * given, a password that holds the part before the `@` (3 or more characters) is refused.
 */
export function problemsOf(value: string, email?: string): PasswordProblem[] {
  const problems: PasswordProblem[] = [];
  const checks = checksOf(value);
  for (const rule of ["length", "lower", "upper", "digit", "symbol"] as const) {
    if (!checks[rule]) problems.push(rule);
  }
  if (value.length > PASSWORD_MAX) problems.push("too_long");
  if (value !== value.trim()) problems.push("whitespace");
  const letters = value.toLowerCase().replace(/[^a-z]/g, "");
  if (COMMON.some((word) => letters === word || letters.startsWith(word))) problems.push("common");
  if (/^(.)\1+$/.test(value) || /(.)\1{3,}/.test(value)) problems.push("repeats");
  const local = email?.split("@")[0]?.toLowerCase() ?? "";
  if (local.length >= 3 && value.toLowerCase().includes(local)) problems.push("contains_email");
  return problems;
}
