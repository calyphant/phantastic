import { describe, expect, it } from "vitest";
import {
  encodeImportRow,
  MAX_IMPORT_CHUNK_BYTES,
  MAX_IMPORT_CHUNK_ROWS,
  splitImportChunks,
  validateColumnMappings,
  type ImportColumnMapping,
} from "./chunk.ts";

const mappings: ImportColumnMapping[] = [
  {
    sourceIndex: 0,
    sourceName: "id",
    targetName: "id",
    pgType: "integer",
    nullable: false,
    include: true,
  },
  {
    sourceIndex: 1,
    sourceName: "active",
    targetName: "active",
    pgType: "boolean",
    nullable: true,
    include: true,
  },
  {
    sourceIndex: 2,
    sourceName: "skip",
    targetName: "skip",
    pgType: "text",
    nullable: true,
    include: false,
  },
];

describe("import column mapping validation", () => {
  it("refuses empty selections, invalid identifiers, duplicates, masked, and non-updatable columns", () => {
    expect(validateColumnMappings([{ ...mappings[0]!, include: false }])).toEqual({
      ok: false,
      errors: ["select_at_least_one_column"],
    });
    expect(
      validateColumnMappings([
        { ...mappings[0]!, targetName: "bad name" },
        { ...mappings[1]!, targetName: "secret", isMasked: true },
      ])
    ).toEqual({
      ok: false,
      errors: ["invalid_identifier:bad name", "masked_column:secret"],
    });
    expect(
      validateColumnMappings([
        { ...mappings[0]!, targetName: "id" },
        { ...mappings[1]!, targetName: "id", isUpdatable: false },
      ])
    ).toEqual({
      ok: false,
      errors: ["duplicate_target:id", "readonly_column:id"],
    });
  });
});

describe("encodeImportRow", () => {
  it("encodes valid primitives using target PostgreSQL types", () => {
    expect(
      encodeImportRow(
        ["42", "true", "ignored"],
        mappings.filter((m) => m.include)
      )
    ).toEqual({
      ok: true,
      record: { id: 42, active: true },
    });
  });

  it("reports per-column failures for invalid values and missing non-null fields", () => {
    expect(
      encodeImportRow(
        ["", "maybe", "ignored"],
        mappings.filter((m) => m.include)
      )
    ).toEqual({
      ok: false,
      errors: [
        { column: "id", reason: "required" },
        { column: "active", reason: "not_a_boolean" },
      ],
    });
  });

  it("preserves JSON arrays for PostgreSQL array columns and expands scientific notation", () => {
    const encoded = encodeImportRow(
      [["a", "b"], 0.0000001],
      [
        {
          sourceIndex: 0,
          sourceName: "tags",
          targetName: "tags",
          pgType: "text[]",
          nullable: true,
          include: true,
        },
        {
          sourceIndex: 1,
          sourceName: "rate",
          targetName: "rate",
          pgType: "numeric",
          nullable: true,
          include: true,
        },
      ]
    );
    expect(encoded.ok).toBe(true);
    if (!encoded.ok) return;
    expect(encoded.record.tags).toEqual(["a", "b"]);
    expect(encoded.record.rate).toBe("0.0000001");
  });

  it("rejects reserved prototype keys and more than 500 columns in validation", () => {
    expect(validateColumnMappings([{ ...mappings[0]!, targetName: "__proto__" }])).toEqual({
      ok: false,
      errors: ["reserved_column:__proto__"],
    });
    const tooMany = Array.from({ length: 501 }, (_, i) => ({
      ...mappings[0]!,
      sourceIndex: i,
      targetName: `col_${i}`,
    }));
    expect(validateColumnMappings(tooMany)).toEqual({
      ok: false,
      errors: ["too_many_columns:500"],
    });
    const safeProto = encodeImportRow(["42"], [{ ...mappings[0]!, targetName: "__proto__" }]);
    expect(safeProto.ok).toBe(true);
    if (!safeProto.ok) return;
    expect(Object.hasOwn(safeProto.record, "__proto__")).toBe(true);
    expect(Object.getPrototypeOf(safeProto.record)).toBe(null);
  });
});

describe("splitImportChunks", () => {
  it("caps chunk row count at 5000 even when maxRows is larger", () => {
    const rows = Array.from({ length: 5002 }, (_, i) => ({ id: i }));
    const res = splitImportChunks(rows, { maxRows: 9000 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.chunks).toHaveLength(2);
    expect(res.chunks[0]?.rows).toHaveLength(MAX_IMPORT_CHUNK_ROWS);
    expect(res.chunks[1]?.rows).toHaveLength(2);
    expect(res.chunks[1]?.chunkIndex).toBe(1);
  });

  it("splits batches before hitting the byte ceiling and fails cleanly on single oversized rows", () => {
    const payload = "x".repeat(600_000);
    const rows = Array.from({ length: 4 }, (_, i) => ({ id: i, body: payload }));
    const res = splitImportChunks(rows, { maxBytes: 1_500_000 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.chunks.length).toBeGreaterThanOrEqual(2);
    for (const chunk of res.chunks) {
      expect(chunk.byteLength).toBeLessThan(1_500_000);
    }

    const huge = [{ body: "x".repeat(MAX_IMPORT_CHUNK_BYTES) }];
    const fail = splitImportChunks(huge);
    expect(fail).toMatchObject({ ok: false, reason: "row_too_large", rowIndex: 0 });
  });
});
