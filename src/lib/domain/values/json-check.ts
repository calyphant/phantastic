// JSON as PostgreSQL reads it, with the place it stops. `JSON.parse` accepts documents that
// PostgreSQL refuses (a `\u` escape that is half a surrogate pair; for `jsonb`, `\u0000` and
// numbers past `numeric`'s limits), and its error text differs per browser and has no position
// in some. This scanner follows RFC 8259, which is the grammar both `json` and `jsonb` parse, and
// names the first problem with its offset so the editor can mark it.

export type JsonProblem =
  | "empty"
  | "unexpected_end"
  | "expected_value"
  | "expected_key"
  | "expected_colon"
  | "expected_comma_or_bracket"
  | "expected_comma_or_brace"
  | "bad_escape"
  | "control_character"
  | "bad_number"
  | "trailing_text"
  | "lone_surrogate"
  | "null_character"
  | "number_out_of_range";

export interface JsonFinding {
  problem: JsonProblem;
  /** Offsets into the text, in UTF-16 code units: where the problem starts and ends. */
  from: number;
  to: number;
  /** 1-based, for the person reading it. */
  line: number;
  column: number;
}

// `numeric`, which `jsonb` stores every number as: "up to 131072 digits before the decimal point;
// up to 16383 digits after" (PostgreSQL, "Numeric Types").
const MAX_WHOLE_DIGITS = 131072;
const MAX_SCALE = 16383;

const isSpace = (c: number) => c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d;
const isDigit = (c: number) => c >= 0x30 && c <= 0x39;
const isHex = (c: number) => isDigit(c) || (c >= 0x41 && c <= 0x46) || (c >= 0x61 && c <= 0x66);
const isHigh = (u: number) => u >= 0xd800 && u <= 0xdbff;
const isLow = (u: number) => u >= 0xdc00 && u <= 0xdfff;

class Stop {
  constructor(
    readonly problem: JsonProblem,
    readonly from: number,
    readonly to: number
  ) {}
}

/**
 * The first reason PostgreSQL would refuse `text` as `json` (or `jsonb` when `binary`), or `null`
 * when it would accept it. Nesting is walked with a stack, so a deep document cannot overflow.
 */
export function checkJson(text: string, binary: boolean): JsonFinding | null {
  try {
    scan(text, binary);
    return null;
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
    return {
      ...position(text, error.from),
      problem: error.problem,
      from: error.from,
      to: error.to,
    };
  }
}

function position(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let start = 0;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text.charCodeAt(i) === 0x0a) {
      line++;
      start = i + 1;
    }
  }
  return { line, column: offset - start + 1 };
}

function scan(text: string, binary: boolean) {
  const n = text.length;
  let i = 0;
  const skip = () => {
    while (i < n && isSpace(text.charCodeAt(i))) i++;
  };
  /** Stop at `i`, or at the end when the text ran out. */
  const stop = (problem: JsonProblem, width = 1): never => {
    if (i >= n) throw new Stop("unexpected_end", n, n);
    throw new Stop(problem, i, Math.min(n, i + width));
  };

  function string() {
    i++; // the opening quote
    let pendingHigh = -1; // where an escaped high surrogate started, waiting for its low half
    while (true) {
      if (i >= n) throw new Stop("unexpected_end", n, n);
      const c = text.charCodeAt(i);
      if (c === 0x22) {
        if (pendingHigh >= 0) throw new Stop("lone_surrogate", pendingHigh, pendingHigh + 6);
        i++;
        return;
      }
      if (c < 0x20) stop("control_character");
      if (c !== 0x5c) {
        if (pendingHigh >= 0) throw new Stop("lone_surrogate", pendingHigh, pendingHigh + 6);
        // A raw unpaired surrogate cannot be sent as UTF-8 at all.
        if (isHigh(c)) {
          if (!isLow(text.charCodeAt(i + 1))) stop("lone_surrogate");
          i += 2;
          continue;
        }
        if (isLow(c)) stop("lone_surrogate");
        i++;
        continue;
      }
      const escape = text.charCodeAt(i + 1);
      if (escape !== 0x75) {
        if (pendingHigh >= 0) throw new Stop("lone_surrogate", pendingHigh, pendingHigh + 6);
        // " \ / b f n r t
        if (![0x22, 0x5c, 0x2f, 0x62, 0x66, 0x6e, 0x72, 0x74].includes(escape)) {
          stop("bad_escape", 2);
        }
        i += 2;
        continue;
      }
      for (let k = 2; k < 6; k++) if (!isHex(text.charCodeAt(i + k))) stop("bad_escape", k + 1);
      const unit = parseInt(text.slice(i + 2, i + 6), 16);
      if (pendingHigh >= 0) {
        if (!isLow(unit)) throw new Stop("lone_surrogate", pendingHigh, pendingHigh + 6);
        pendingHigh = -1;
      } else if (isHigh(unit)) {
        pendingHigh = i;
      } else if (isLow(unit)) {
        stop("lone_surrogate", 6);
      } else if (unit === 0 && binary) {
        stop("null_character", 6);
      }
      i += 6;
    }
  }

  function number() {
    const start = i;
    if (text.charCodeAt(i) === 0x2d) i++;
    const wholeStart = i;
    if (text.charCodeAt(i) === 0x30) {
      i++;
    } else if (isDigit(text.charCodeAt(i))) {
      while (isDigit(text.charCodeAt(i))) i++;
    } else {
      stop("bad_number");
    }
    const whole = text.slice(wholeStart, i);
    let fraction = "";
    if (text.charCodeAt(i) === 0x2e) {
      i++;
      const from = i;
      if (!isDigit(text.charCodeAt(i))) stop("bad_number");
      while (isDigit(text.charCodeAt(i))) i++;
      fraction = text.slice(from, i);
    }
    let exponent = 0;
    const e = text.charCodeAt(i);
    if (e === 0x65 || e === 0x45) {
      i++;
      const from = i;
      const sign = text.charCodeAt(i);
      if (sign === 0x2b || sign === 0x2d) i++;
      if (!isDigit(text.charCodeAt(i))) stop("bad_number");
      while (isDigit(text.charCodeAt(i))) i++;
      // Clamped: anything this large is out of range whatever the digits are.
      exponent = Math.max(-1e9, Math.min(1e9, Number(text.slice(from, i))));
    }
    if (binary && !fitsNumeric(whole, fraction, exponent)) {
      throw new Stop("number_out_of_range", start, i);
    }
  }

  function literal(word: string) {
    if (text.startsWith(word, i)) {
      i += word.length;
      return;
    }
    stop("expected_value");
  }

  /** One value that is not a container; `[` and `{` are handled by the loop below. */
  function scalar() {
    const c = text.charCodeAt(i);
    if (c === 0x22) return string();
    if (c === 0x2d || isDigit(c)) return number();
    if (c === 0x74) return literal("true");
    if (c === 0x66) return literal("false");
    if (c === 0x6e) return literal("null");
    stop("expected_value");
  }

  skip();
  if (i >= n) throw new Stop("empty", 0, n);

  // The containers still open, innermost last.
  const open: ("array" | "object")[] = [];
  // Read one value; containers push and are continued by the loop.
  const value = () => {
    skip();
    const c = text.charCodeAt(i);
    if (c === 0x5b || c === 0x7b) {
      const kind = c === 0x5b ? "array" : "object";
      i++;
      skip();
      const close = kind === "array" ? 0x5d : 0x7d;
      if (text.charCodeAt(i) === close) {
        i++;
        return false;
      }
      open.push(kind);
      if (kind === "object") member();
      else return true;
      return false;
    }
    scalar();
    return false;
  };
  // A key and its colon, leaving `i` at the member's value.
  const member = () => {
    skip();
    if (text.charCodeAt(i) !== 0x22) stop("expected_key");
    string();
    skip();
    if (text.charCodeAt(i) !== 0x3a) stop("expected_colon");
    i++;
    pendingValue = true;
  };
  let pendingValue = false;

  if (value()) pendingValue = true;
  while (open.length > 0 || pendingValue) {
    if (pendingValue) {
      pendingValue = false;
      if (value()) pendingValue = true;
      continue;
    }
    skip();
    const kind = open[open.length - 1];
    const c = text.charCodeAt(i);
    const close = kind === "array" ? 0x5d : 0x7d;
    if (c === 0x2c) {
      i++;
      if (kind === "array") pendingValue = true;
      else member();
    } else if (c === close) {
      i++;
      open.pop();
    } else {
      stop(kind === "array" ? "expected_comma_or_bracket" : "expected_comma_or_brace");
    }
  }
  skip();
  if (i < n) throw new Stop("trailing_text", i, n);
}

/** Whether a number fits `numeric`: whole digits, and the scale it would be stored with. */
function fitsNumeric(whole: string, fraction: string, exponent: number): boolean {
  const digits = (whole + fraction).replace(/^0+/, "");
  // The scale counts every written fraction digit, zeros included: `0.000…0` keeps them.
  if (fraction.length - exponent > MAX_SCALE) return false;
  if (digits === "") return true;
  const leadingZeros = whole.length + fraction.length - digits.length;
  const wholeDigits = whole.length - leadingZeros + exponent;
  return wholeDigits <= MAX_WHOLE_DIGITS;
}
