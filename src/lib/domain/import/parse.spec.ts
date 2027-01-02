import { describe, expect, it } from "vitest";
import {
  detectCsvDelimiter,
  inferPgType,
  normalizeSpreadsheetRows,
  parseCsv,
  parseJsonImport,
  sanitizeIdentifier,
  suggestTableName,
} from "./parse.ts";

describe("CSV detection and parsing", () => {
  it("detects semicolon, tab, and pipe delimiters outside quotes", () => {
    expect(detectCsvDelimiter('a;b;c\n"1,2";3;4')).toBe(";");
    expect(detectCsvDelimiter("a\tb\tc\n1\t2\t3")).toBe("\t");
    expect(detectCsvDelimiter("a|b|c\n1|2|3")).toBe("|");
    expect(detectCsvDelimiter("single_column\nvalue")).toBe(",");
  });

  it("parses RFC4180 CSV with BOM, escaped quotes, embedded newlines, and ragged rows", () => {
    const raw = '\uFEFFid,note,extra\r\n1,"line one\n""quoted""",ok\r\n2,short\r\n';
    const parsed = parseCsv(raw);
    expect(parsed.headers).toEqual(["id", "note", "extra"]);
    expect(parsed.rows).toEqual([
      ["1", 'line one\n"quoted"', "ok"],
      ["2", "short", null],
    ]);
    expect(parsed.warnings).toEqual(["ragged_rows"]);
  });

  it("generates column_N names when hasHeader is false", () => {
    const parsed = parseCsv("10,alice\n20,bob", { hasHeader: false });
    expect(parsed.headers).toEqual(["column_1", "column_2"]);
    expect(parsed.rows).toEqual([
      ["10", "alice"],
      ["20", "bob"],
    ]);
  });
});

describe("JSON and spreadsheet parsing", () => {
  it("parses JSON arrays and unions sparse keys in order", () => {
    const parsed = parseJsonImport('[{"id":1,"name":"Ada"},{"id":2,"active":true}]');
    expect(parsed.headers).toEqual(["id", "name", "active"]);
    expect(parsed.rows).toEqual([
      [1, "Ada", null],
      [2, null, true],
    ]);
  });

  it("parses NDJSON and reports the failing 1-based line", () => {
    const ok = parseJsonImport('{"id":1}\n{"id":2,"tag":"pro"}\n');
    expect(ok.rows).toEqual([
      [1, null],
      [2, "pro"],
    ]);
    expect(() => parseJsonImport('{"id":1}\nbad-json')).toThrow(/line 2/);
  });

  it("normalizes spreadsheet dates and drops trailing empty rows", () => {
    const midnight = new Date(Date.UTC(2026, 11, 30, 0, 0, 0));
    const withTime = new Date(Date.UTC(2026, 11, 30, 14, 30, 0));
    const normalized = normalizeSpreadsheetRows([
      ["id", "created_on", "logged_at"],
      [1, midnight, withTime],
      [null, "", null],
    ]);
    expect(normalized.headers).toEqual(["id", "created_on", "logged_at"]);
    expect(normalized.rows).toEqual([[1, "2026-12-30", "2026-12-30T14:30:00.000Z"]]);
  });
});

describe("PG type inference and identifier helpers", () => {
  it("infers boolean, uuid, date, timestamptz, integer, bigint, numeric, jsonb, and text", () => {
    expect(inferPgType(["true", "false", ""])).toEqual({ dataType: "boolean", nullable: true });
    expect(inferPgType(["00000000-0000-4000-8000-000000000001"])).toEqual({
      dataType: "uuid",
      nullable: false,
    });
    expect(inferPgType(["2026-12-30", "2026-12-31"])).toEqual({
      dataType: "date",
      nullable: false,
    });
    expect(inferPgType(["2026-12-30T12:00:00Z"])).toEqual({
      dataType: "timestamptz",
      nullable: false,
    });
    expect(inferPgType(["1", "42"])).toEqual({ dataType: "integer", nullable: false });
    expect(inferPgType(["9007199254740993"])).toEqual({ dataType: "bigint", nullable: false });
    expect(inferPgType(["12.50", "9.99"])).toEqual({ dataType: "numeric", nullable: false });
    expect(inferPgType(['{"a":1}', "[1,2]"])).toEqual({ dataType: "jsonb", nullable: false });
    expect(inferPgType(["hello", "42"])).toEqual({ dataType: "text", nullable: false });
  });

  it("preserves BIGINT and high-precision NUMERIC lexemes in JSON and NDJSON", () => {
    const arr = parseJsonImport('[{"id":9007199254740993,"amount":1234567890123456.7891}]');
    expect(arr.rows).toEqual([["9007199254740993", "1234567890123456.7891"]]);
    const ndjson = parseJsonImport('{"id":9007199254740993}\n');
    expect(ndjson.rows).toEqual([["9007199254740993"]]);
  });

  it("handles embedded newlines in quotes during delimiter detection and empty delimiter fallback", () => {
    expect(detectCsvDelimiter('a;b\n"line1,a\nline2,b";val')).toBe(";");
    const parsed = parseCsv("a,b\n1,2", { delimiter: "" });
    expect(parsed.headers).toEqual(["a", "b"]);
    expect(parsed.rows).toEqual([["1", "2"]]);
  });

  it("treats leading-zero multi-digit strings as text", () => {
    expect(inferPgType(["02138", "00421"])).toEqual({ dataType: "text", nullable: false });
  });

  it("sanitizes filenames and column headers to valid PostgreSQL identifiers", () => {
    expect(suggestTableName("Q4 Orders (2026).xlsx")).toBe("q4_orders_2026");
    expect(sanitizeIdentifier("123_code", "column_1")).toBe("col_123_code");
  });
});
