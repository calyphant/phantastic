// A password generator for the sign-up and reset forms. It draws from `crypto.getRandomValues`
// (never `Math.random`, which is predictable) and removes modulo bias by rejection sampling.

import { DIGITS, LOWER, SYMBOLS, UPPER } from "./charsets.ts";

export { DIGITS, LOWER, SYMBOLS, UPPER };

export const GENERATED_LENGTH = 12;

/** Fills the bytes with random values (the return value is not used). */
type Random = (bytes: Uint8Array<ArrayBuffer>) => unknown;

const fromCrypto: Random = (bytes) => crypto.getRandomValues(bytes);

/** An unbiased integer in `[0, max)`. */
function below(max: number, random: Random): number {
  // The largest multiple of `max` that fits in a byte; anything above it is redrawn.
  const limit = 256 - (256 % max);
  const byte = new Uint8Array(1);
  for (;;) {
    random(byte);
    if (byte[0]! < limit) return byte[0]! % max;
  }
}

const pick = (set: string, random: Random): string => set[below(set.length, random)]!;

/**
 * A 12 character password with at least one lowercase letter, one uppercase letter, one digit and
 * one symbol (Aa1#). One of each is placed first and the rest drawn from all four sets, then the
 * whole is shuffled (Fisher-Yates), so the guaranteed characters do not sit at fixed positions.
 */
export function generatePassword(length = GENERATED_LENGTH, random: Random = fromCrypto): string {
  if (!Number.isInteger(length) || length < 4) throw new RangeError("length must be at least 4");
  const all = LOWER + UPPER + DIGITS + SYMBOLS;
  const chars = [
    pick(LOWER, random),
    pick(UPPER, random),
    pick(DIGITS, random),
    pick(SYMBOLS, random),
  ];
  while (chars.length < length) chars.push(pick(all, random));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = below(i + 1, random);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join("");
}
