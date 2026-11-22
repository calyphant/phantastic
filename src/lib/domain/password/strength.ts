import { checksOf, PASSWORD_MAX, problemsOf } from "./policy.ts";

// A strength signal for the bar under the field. It is an estimate for the person, not a gate:
// the gate is `problemsOf`. The estimate is the size of the character pool the password draws
// from, raised to its length, lowered for patterns that make a password guessable.

export type StrengthLevel = 0 | 1 | 2 | 3 | 4;

export interface Strength {
  /** 0 (empty or refused) to 4 (strong). The bar fills this many segments. */
  level: StrengthLevel;
  /** Estimated bits of entropy, rounded; 0 when empty. */
  bits: number;
}

const POOLS: readonly [RegExp, number][] = [
  [/\p{Ll}/u, 26],
  [/\p{Lu}/u, 26],
  [/\p{N}/u, 10],
  [/[^\p{L}\p{N}]/u, 32],
];

/** A run such as `abcd`, `4321` or `1111`: each step adds almost nothing for an attacker. */
function patternPenalty(value: string): number {
  let penalty = 0;
  const codes = [...value].map((c) => c.codePointAt(0)!);
  for (let i = 2; i < codes.length; i++) {
    const a = codes[i - 2]!;
    const b = codes[i - 1]!;
    const c = codes[i]!;
    if (b - a === c - b && Math.abs(b - a) <= 1) penalty += 1;
  }
  return penalty;
}

export function strengthOf(value: string, email?: string): Strength {
  if (value.length === 0) return { level: 0, bits: 0 };
  const pool = POOLS.reduce((sum, [pattern, size]) => sum + (pattern.test(value) ? size : 0), 0);
  const unique = new Set(value).size;
  // Repeated characters count once for most of their weight.
  const effective = unique + (value.length - unique) * 0.25 - patternPenalty(value);
  const bits = Math.max(0, Math.round(Math.log2(Math.max(pool, 2)) * Math.max(effective, 0)));

  const refused = problemsOf(value, email).some((p) => p === "common" || p === "contains_email");
  const checks = checksOf(value);
  const classes = [checks.lower, checks.upper, checks.digit, checks.symbol].filter(Boolean).length;

  let level: StrengthLevel = 1;
  if (bits >= 32 && classes >= 2) level = 2;
  if (bits >= 48 && classes >= 3 && value.length >= 10) level = 3;
  if (bits >= 60 && classes === 4 && value.length >= 12) level = 4;
  if (refused || value.length < 8 || value.length > PASSWORD_MAX)
    level = Math.min(level, 1) as StrengthLevel;
  return { level, bits };
}
