import { describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { queryHistoryResponse } from "#lib/testing/api/fixtures/query.ts";
import HistoryPanel from "./HistoryPanel.svelte";

describe("HistoryPanel", () => {
  it("shows failed badge, pages with Load more, loads SQL on click, and clears via ConfirmDialog", async () => {
    const onLoadMore = vi.fn();
    const onSelect = vi.fn();
    const onClear = vi.fn(async () => {});

    const screen = render(HistoryPanel, {
      props: {
        items: queryHistoryResponse.history,
        hasMore: true,
        onLoadMore,
        onSelect,
        onClear,
      },
    });

    await expect.element(screen.getByText("Failed")).toBeVisible();
    await screen.getByRole("button", { name: "Load more" }).click();
    expect(onLoadMore).toHaveBeenCalledOnce();

    await screen.getByRole("button", { name: /SELECT 1 \/ 0;/ }).click();
    expect(onSelect).toHaveBeenCalledWith("SELECT 1 / 0;");

    await screen.getByRole("button", { name: "Clear history" }).click();
    await expect.element(screen.getByRole("alertdialog")).toBeVisible();
    await screen.getByRole("alertdialog").getByRole("button", { name: "Clear history" }).click();
    expect(onClear).toHaveBeenCalledOnce();
    screen.unmount();
  });
});
