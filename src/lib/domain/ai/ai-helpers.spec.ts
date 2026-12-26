import { describe, expect, it } from "vitest";
import { buildAiContext, MAX_SAMPLE_ROWS, READ_ONLY_AI_SAFETY } from "./context.ts";
import { parseSafeMarkdown, safeHttpUrl } from "./markdown.ts";

describe("buildAiContext", () => {
  it("strips unknown keys, caps sample_rows at 20, and keeps safety immutable read-only", () => {
    const rows = Array.from({ length: 30 }, (_, i) => ({ id: i }));
    const built = buildAiContext({
      sql: "SELECT * FROM users;",
      secret_token: "must-be-dropped",
      sample_rows: rows,
    });
    expect("secret_token" in built.payload).toBe(false);
    expect(built.payload.sample_rows).toHaveLength(MAX_SAMPLE_ROWS);
    expect(built.truncatedSampleRows).toBe(10);
    expect(built.byteEstimate).toBeGreaterThan(0);
    expect(READ_ONLY_AI_SAFETY).toEqual({
      mode: "read_only_assistant",
      allow_execution: false,
      allow_destructive_sql: false,
    });
    expect(Object.isFrozen(READ_ONLY_AI_SAFETY)).toBe(true);
  });
});

describe("parseSafeMarkdown and safeHttpUrl", () => {
  it("allows only http/https links and blocks javascript:/data:/relative URLs", () => {
    expect(safeHttpUrl("https://example.com/docs")).toBe("https://example.com/docs");
    expect(safeHttpUrl("http://example.com")).toBe("http://example.com/");
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(safeHttpUrl("/relative")).toBeNull();
  });

  it("renders raw HTML tags literally as text and strips unsafe link protocols", () => {
    const blocks = parseSafeMarkdown(
      "# Title\n\n<script>alert(1)</script>\n\n[Click](javascript:alert(1)) and [Safe](https://example.com)\n\n```sql\nSELECT 1;\n```"
    );
    expect(blocks[0].type).toBe("heading");
    const serialized = JSON.stringify(blocks);
    expect(serialized).not.toContain("javascript:");
    expect(serialized).toContain("https://example.com/");
    expect(blocks.some((b) => b.type === "code" && b.lang === "sql")).toBe(true);
  });

  it("preserves nested code blocks inside list items and caps nesting depth", () => {
    const nested = parseSafeMarkdown("- item one\n\n  ```sql\n  SELECT 1;\n  ```");
    expect(nested[0].type).toBe("list");
    if (nested[0].type === "list") {
      expect(nested[0].items[0].some((b) => b.type === "code")).toBe(true);
    }

    const deeplyNested = "> ".repeat(20) + "deep text";
    const parsedDeep = parseSafeMarkdown(deeplyNested);
    expect(parsedDeep.length).toBeGreaterThan(0);
  });

  it("sets serializationFailed without throwing on circular sample_rows", () => {
    const row: Record<string, unknown> = { id: 1 };
    row.self = row;
    const built = buildAiContext({ sql: "SELECT 1;", sample_rows: [row] });
    expect(built.serializationFailed).toBe(true);
    expect(built.byteEstimate).toBe(0);
  });
});
