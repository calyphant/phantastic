// The character sets a password is built from. Kept apart from the generator so the policy and
// the strength estimate can read them without importing it.

export const LOWER = "abcdefghijklmnopqrstuvwxyz";
export const UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
export const DIGITS = "0123456789";
/** Symbols that survive a password field, a shell and most sites; no quotes, backslash or space. */
export const SYMBOLS = "!@#$%^&*()-_=+[]{};:,.?";
