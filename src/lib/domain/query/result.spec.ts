import { describe, expect, it } from "vitest";
import {
  committedBatchResponse,
  ddlExecuteResponse,
  rlsErrorResponse,
  rolledBackBatchResponse,
  truncatedRowsResponse,
} from "#lib/testing/api/fixtures/query.ts";
import { classifyExecuteResponse } from "./result.ts";

describe("classifyExecuteResponse", () => {
  it("prioritises migration over everything else", () => {
    const res = classifyExecuteResponse(ddlExecuteResponse);
    expect(res.kind).toBe("migration");
  });

  it("classifies committed and rolled-back batches with firstErrorIndex", () => {
    const ok = classifyExecuteResponse(committedBatchResponse);
    expect(ok.kind).toBe("batch");
    if (ok.kind === "batch") {
      expect(ok.transaction).toBe("committed");
      expect(ok.firstErrorIndex).toBeNull();
    }

    const rolled = classifyExecuteResponse(rolledBackBatchResponse);
    expect(rolled.kind).toBe("batch");
    if (rolled.kind === "batch") {
      expect(rolled.transaction).toBe("rolled_back");
      expect(rolled.firstErrorIndex).toBe(1);
    }
  });

  it("classifies error_code and timeout detection, and preserves server row_count on truncated rows", () => {
    const err = classifyExecuteResponse(rlsErrorResponse);
    expect(err).toMatchObject({ kind: "error", errorCode: "RLS_VIOLATION", isTimeout: false });

    const timeout = classifyExecuteResponse({
      ...rlsErrorResponse,
      error: "canceling statement due to statement timeout",
      error_code: null,
    });
    expect(timeout).toMatchObject({ kind: "error", isTimeout: true });

    const rows = classifyExecuteResponse(truncatedRowsResponse);
    expect(rows.kind).toBe("rows");
    if (rows.kind === "rows") {
      expect(rows.rowCount).toBe(100);
      expect(rows.rows.length).toBe(2);
      expect(rows.truncated).toBe(true);
    }
  });
});
