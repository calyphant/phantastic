// PostgreSQL range text (`[1,5)`, `(,10]`, `empty`, `["2026-01-01 00:00:00+00",infinity)`), split
// into what a range editor shows and joined back. Bounds are quoted only when they need it.

export interface RangeParts {
  empty: boolean;
  lower: string | null;
  upper: string | null;
  lowerInclusive: boolean;
  upperInclusive: boolean;
}

const unquote = (bound: string): string | null => {
  const text = bound.trim();
  if (text === "") return null;
  if (text.startsWith('"') && text.endsWith('"')) {
    return text.slice(1, -1).replace(/\\(.)/g, "$1").replace(/""/g, '"');
  }
  return text;
};

/** The parts of a range text; `null` when it is not one. */
export function parseRange(text: string): RangeParts | null {
  const trimmed = text.trim();
  if (trimmed.toLowerCase() === "empty") {
    return { empty: true, lower: null, upper: null, lowerInclusive: true, upperInclusive: false };
  }
  const match =
    /^([[(])((?:"(?:[^"\\]|\\.|"")*"|[^,])*),((?:"(?:[^"\\]|\\.|"")*"|[^\])])*)([\])])$/.exec(
      trimmed
    );
  if (!match) return null;
  return {
    empty: false,
    lower: unquote(match[2]),
    upper: unquote(match[3]),
    lowerInclusive: match[1] === "[",
    upperInclusive: match[4] === "]",
  };
}

const quote = (bound: string) =>
  /[\s,()[\]"\\]/.test(bound) ? `"${bound.replace(/(["\\])/g, "\\$1")}"` : bound;

/** The range text for the parts. An unbounded end is always exclusive, as Postgres writes it. */
export function formatRange(parts: RangeParts): string {
  if (parts.empty) return "empty";
  const lower = parts.lower === null ? "" : quote(parts.lower);
  const upper = parts.upper === null ? "" : quote(parts.upper);
  const open = parts.lower !== null && parts.lowerInclusive ? "[" : "(";
  const close = parts.upper !== null && parts.upperInclusive ? "]" : ")";
  return `${open}${lower},${upper}${close}`;
}

/** The ranges of a multirange text (`{[1,3),[5,9)}`), in order; `null` when it is not one. */
export function parseMultirange(text: string): string[] | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return null;
  const inner = trimmed.slice(1, -1).trim();
  if (inner === "") return [];
  const ranges = inner.match(/[[(](?:"(?:[^"\\]|\\.|"")*"|[^\])"])*[\])]|empty/gi);
  return ranges ?? null;
}

export const formatMultirange = (ranges: readonly string[]): string => `{${ranges.join(",")}}`;
