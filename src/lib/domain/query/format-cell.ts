import { formatAbsolute } from "#lib/domain/format/time.ts";
import { MASK_PLACEHOLDER } from "#lib/domain/values/decode.ts";
import { CELL_TEXT_LIMIT, type CellDisplay } from "#lib/features/tables/cell-format.ts";

// Ad-hoc query results carry no TableDetailResponse or ColumnInfo metadata, so cell formatting
// preserves wire fidelity without coercing big integers or numeric strings to JS Number (D10).

const ISO_INSTANT_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/;
const NUMERIC_STRING_RE = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const SPECIAL_FLOATS: Record<string, string> = {
  NaN: "NaN",
  Infinity: "∞",
  "-Infinity": "−∞",
};

export interface AdhocCellContext {
  locale: string;
  zone: string | undefined;
}

const cut = (value: string) =>
  value.length > CELL_TEXT_LIMIT
    ? { text: `${value.slice(0, CELL_TEXT_LIMIT - 1)}…`, full: value }
    : { text: value, full: null };

function textDisplay(
  value: string,
  extra: Partial<Extract<CellDisplay, { kind: "text" }>> = {}
): CellDisplay {
  return {
    kind: "text",
    ...cut(value),
    align: "start",
    datetime: null,
    mono: false,
    ...extra,
  };
}

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

function formatDateOnly(iso: string, locale: string): string | null {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(date);
}

/**
 * Format a single cell from an ad-hoc query result.
 *
 * Keeps `bigint`/`numeric` strings verbatim right-aligned in monospace, preserves `MASK_PLACEHOLDER`,
 * distinguishes `null` from `undefined`, and exposes `<time datetime>` metadata for ISO timestamps.
 */
export function formatAdhocCell(
  wire: unknown,
  kind: "numeric" | "temporal" | "categorical" | null | undefined,
  context: AdhocCellContext
): CellDisplay {
  if (wire === undefined) return { kind: "unknown" };
  if (wire === null) return { kind: "null" };

  if (typeof wire === "boolean") {
    return textDisplay(wire ? "true" : "false", { mono: true });
  }

  if (typeof wire === "number") {
    if (Number.isNaN(wire)) return textDisplay("NaN", { align: "end", mono: true });
    if (!Number.isFinite(wire)) {
      return textDisplay(wire < 0 ? "−∞" : "∞", { align: "end", mono: true });
    }
    return textDisplay(String(wire), { align: "end", mono: true });
  }

  if (typeof wire === "string") {
    if (wire === MASK_PLACEHOLDER) return { kind: "masked" };
    if (Object.hasOwn(SPECIAL_FLOATS, wire)) {
      return textDisplay(SPECIAL_FLOATS[wire], { align: "end", mono: true });
    }
    if (kind === "numeric" || (kind == null && NUMERIC_STRING_RE.test(wire) && wire.length > 0)) {
      return textDisplay(wire, { align: "end", mono: true });
    }
    if (DATE_ONLY_RE.test(wire)) {
      const formatted = formatDateOnly(wire, context.locale);
      if (formatted) return textDisplay(formatted, { datetime: wire });
      return textDisplay(wire, { datetime: wire, mono: true });
    }
    if (kind === "temporal" || ISO_INSTANT_RE.test(wire)) {
      const formatted = formatAbsolute(wire, context.zone, context.locale);
      if (formatted) return textDisplay(formatted, { datetime: wire });
      return textDisplay(wire, { datetime: wire, mono: true });
    }
    return textDisplay(wire);
  }

  if (Array.isArray(wire) || typeof wire === "object") {
    try {
      return textDisplay(JSON.stringify(wire), { mono: true });
    } catch {
      return { kind: "unknown" };
    }
  }

  return textDisplay(String(wire));
}

/** Plain text representation of an ad-hoc cell for clipboard copy (full uncut value). */
export function adhocCellCopyText(display: CellDisplay): string {
  switch (display.kind) {
    case "text":
      return display.full ?? display.text;
    case "masked":
      return MASK_PLACEHOLDER;
    default:
      return "";
  }
}
