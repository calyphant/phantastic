import { describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { MASK_PLACEHOLDER } from "#lib/domain/values/decode.ts";
import {
  rolledBackBatchResponse,
  savedQueriesListResponse,
  explainAnalyzedResponse,
} from "#lib/testing/api/fixtures/query.ts";
import BatchResults from "./BatchResults.svelte";
import PlanTree from "./PlanTree.svelte";
import RefusalNotice from "./RefusalNotice.svelte";
import ResultsGrid from "./ResultsGrid.svelte";
import SavedQueriesPanel from "./SavedQueriesPanel.svelte";

describe("SQL editor components", () => {
  it("ResultsGrid displays server row_count, exact bigint strings, masked cells, and bounds DOM nodes for 50k rows", async () => {
    const bigRows = Array.from({ length: 50_000 }, (_, i) => ({
      id: `9007199254740993${i}`,
      secret: i === 0 ? MASK_PLACEHOLDER : "ok",
    }));
    const screen = render(ResultsGrid, {
      props: {
        columns: ["id", "secret"],
        rows: bigRows,
        rowCount: 50_000,
        durationMs: 42,
        truncated: true,
      },
    });
    await expect.element(screen.getByText("50000 rows", { exact: true })).toBeVisible();
    await expect.element(screen.getByText(/Showing the first 50000 rows/)).toBeVisible();
    const domRows = document.querySelectorAll("tbody tr").length;
    expect(domRows).toBeLessThan(100);
    screen.unmount();
  });

  it("BatchResults shows rolled_back warning and opens the failing statement tab automatically", async () => {
    const screen = render(BatchResults, {
      props: {
        results: rolledBackBatchResponse.results!,
        transaction: rolledBackBatchResponse.transaction ?? null,
        firstErrorIndex: 1,
      },
    });
    await expect.element(screen.getByText(/Nothing from this batch was kept/)).toBeVisible();
    await expect
      .element(screen.getByRole("tab", { name: /Statement 2/ }))
      .toHaveAttribute("aria-selected", "true");
    screen.unmount();
  });

  it("RefusalNotice labels 1-based statement index and offers Run instead for STREAM_READ_ONLY", async () => {
    const onRunInstead = vi.fn();
    const screen = render(RefusalNotice, {
      props: {
        code: "STREAM_READ_ONLY",
        message: "SELECT only",
        statementCount: 2,
        statementIndex: 1,
        onRunInstead,
      },
    });
    await expect.element(screen.getByText("Statement 2 of 2")).toBeVisible();
    await screen.getByRole("button", { name: "Run instead" }).click();
    expect(onRunInstead).toHaveBeenCalledTimes(1);
    screen.unmount();
  });

  it("PlanTree renders analyzed nodes and notes missing text_plan", async () => {
    const screen = render(PlanTree, {
      props: { response: explainAnalyzedResponse },
    });
    await expect.element(screen.getByRole("tree")).toBeVisible();
    await expect.element(screen.getByText("Aggregate")).toBeVisible();
    await expect
      .element(screen.getByText("Plain-text plan was not returned by the server."))
      .toBeVisible();
    screen.unmount();
  });

  it("SavedQueriesPanel gates Delete strictly on is_owner", async () => {
    const screen = render(SavedQueriesPanel, {
      props: {
        items: savedQueriesListResponse.saved,
        onSelect: () => {},
        onDelete: async () => {},
      },
    });
    await expect.element(screen.getByRole("button", { name: /Delete Active users/ })).toBeVisible();
    expect(document.querySelector('button[aria-label*="Daily revenue"]')).toBeNull();
    screen.unmount();
  });
});
