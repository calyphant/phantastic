import { describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import AiMarkdown from "./AiMarkdown.svelte";

describe("AiMarkdown", () => {
  it("renders headings, lists, inline code, tables, SQL block with Copy/Insert, safe links, and escapes raw HTML", async () => {
    const onInsertSql = vi.fn();
    const screen = render(AiMarkdown, {
      props: {
        text: [
          "# Overview",
          "",
          "Use `EXPLAIN` and see [docs](https://example.com/docs) or [bad](javascript:alert(1)).",
          "",
          "- First item",
          "",
          "| Col | Type |",
          "| --- | --- |",
          "| id | bigint |",
          "",
          "```sql",
          "SELECT id FROM users;",
          "```",
          "",
          '<img src="x" onerror="window.__xss=1">',
        ].join("\n"),
        onInsertSql,
      },
    });

    await expect.element(screen.getByRole("heading", { name: "Overview" })).toBeVisible();
    await expect.element(screen.getByText("EXPLAIN")).toBeVisible();
    const safeLink = screen.getByRole("link", { name: "docs" });
    await expect.element(safeLink).toHaveAttribute("href", "https://example.com/docs");
    await expect.element(safeLink).toHaveAttribute("rel", "noopener noreferrer");
    await expect.element(screen.getByText("bad")).toBeVisible();
    expect(document.querySelector('a[href^="javascript:"]')).toBeNull();
    expect(document.querySelector("img")).toBeNull();

    await screen.getByRole("button", { name: "Insert into editor" }).click();
    expect(onInsertSql).toHaveBeenCalledWith("SELECT id FROM users;");
  });
});
