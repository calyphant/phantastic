import { tick } from "svelte";
import { describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./data-table.fixture.svelte";
import WindowFixture from "./window.fixture.svelte";

const make = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ id: `t${i}`, name: `table_${i}`, size: i * 10 }));

const focused = () => document.activeElement as HTMLElement | null;
const header = (name: string) => page.getByRole("columnheader", { name });

describe("DataTable", () => {
  it("keeps the header with no rows, and says so beneath it, outside the grid", async () => {
    const onSort = vi.fn();
    const screen = await render(Fixture, { rows: [], onSort, emptyText: "Nothing here yet" });
    const grid = page.getByRole("grid", { name: "Tables" });
    await expect.element(grid.getByRole("columnheader", { name: /Name/ })).toBeVisible();
    await expect.element(page.getByTestId("grid-empty-body")).toHaveTextContent("Nothing here yet");
    expect(grid.getByText("Nothing here yet").elements()).toHaveLength(0);
    expect(page.getByTestId("grid-ghosts").elements()).toHaveLength(0);
    // The header still works: sorting an empty result is still asked of the server.
    await userEvent.click(header("Name"));
    await expect.element(header("Name")).toHaveAttribute("aria-sort", "ascending");
    expect(onSort).toHaveBeenCalledTimes(1);
    await expectNoAxeViolations(screen.container);
  });

  it("draws empty lines, not a message, when no message is given", async () => {
    await render(Fixture, { rows: [] });
    await expect.element(page.getByRole("grid", { name: "Tables" })).toBeVisible();
    expect(page.getByTestId("grid-empty-body").elements()).toHaveLength(0);
  });

  it("draws only the rows in view and reports the full count", async () => {
    const screen = await render(Fixture, { rows: make(1000), totalCount: 5000 });
    const grid = page.getByRole("grid", { name: "Tables" });
    await expect.element(grid).toHaveAttribute("aria-rowcount", "5001");
    await expect.element(page.getByText("table_0", { exact: true })).toBeVisible();
    const drawn = screen.container.querySelectorAll('[role="rowgroup"]:last-child [role="row"]');
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.length).toBeLessThan(40);
    await expectNoAxeViolations(screen.container);
  });

  it("moves through cells with the arrow keys, Home, End and the page keys", async () => {
    await render(Fixture, { rows: make(200) });
    (header("Name").element() as HTMLElement).focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(focused()?.dataset.cell).toBe("1:0");
    expect(focused()?.textContent?.trim()).toBe("table_0");
    await userEvent.keyboard("{End}");
    expect(focused()?.dataset.cell).toBe("1:1");
    await userEvent.keyboard("{Home}");
    expect(focused()?.dataset.cell).toBe("1:0");
    await userEvent.keyboard("{PageDown}");
    expect(Number(focused()?.dataset.cell?.split(":")[0])).toBeGreaterThan(2);
    await userEvent.keyboard("{Control>}{End}{/Control}");
    await vi.waitFor(() => expect(focused()?.dataset.cell).toBe("200:1"));
    expect(focused()?.textContent?.trim()).toBe("1990");
    await userEvent.keyboard("{Control>}{Home}{/Control}");
    await vi.waitFor(() => expect(focused()?.dataset.cell).toBe("0:0"));
  });

  it("keeps one tab stop in the grid", async () => {
    const screen = await render(Fixture, { rows: make(20) });
    const stops = screen.container.querySelectorAll('[role="grid"] [tabindex="0"]');
    expect(stops).toHaveLength(1);
  });

  it("asks the server to sort, cycling ascending, descending and off", async () => {
    const onSort = vi.fn();
    await render(Fixture, { rows: make(5), onSort });
    const name = header("Name");
    await expect.element(name).toHaveAttribute("aria-sort", "none");
    (name.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(name).toHaveAttribute("aria-sort", "ascending");
    await userEvent.click(name);
    await expect.element(name).toHaveAttribute("aria-sort", "descending");
    await userEvent.keyboard("{Enter}");
    expect(onSort.mock.calls.map(([s]) => s)).toEqual([
      { column: "name", direction: "asc" },
      { column: "name", direction: "desc" },
      null,
    ]);
    // An unsortable column says nothing about order.
    await expect.element(header("Size")).not.toHaveAttribute("aria-sort");
  });

  it("selects rows with Space and all loaded rows from the header", async () => {
    await render(Fixture, { rows: make(3), selectable: true });
    const out = page.getByTestId("selected");
    await expect.element(page.getByRole("grid")).toHaveAttribute("aria-multiselectable", "true");
    const first = page.getByRole("gridcell").first();
    (first.element() as HTMLElement).focus();
    await userEvent.keyboard(" ");
    await expect.element(out).toHaveTextContent("t0");
    await expect.element(page.getByRole("row").nth(1)).toHaveAttribute("aria-selected", "true");
    await userEvent.click(page.getByRole("checkbox", { name: "Select all loaded rows" }));
    await expect.element(out).toHaveTextContent("t0,t1,t2");
    await userEvent.click(page.getByRole("checkbox", { name: "Select all loaded rows" }));
    await expect.element(out).toHaveTextContent("");
  });

  it("reports filter text for the server to apply", async () => {
    await render(Fixture, { rows: make(3) });
    await userEvent.type(page.getByRole("searchbox", { name: "Filter Tables" }), "user");
    await expect.element(page.getByTestId("filter")).toHaveTextContent("user");
  });

  it("drops a repeated key instead of failing the list", async () => {
    const rows = [...make(3), { id: "t1", name: "repeat", size: 0 }];
    await render(Fixture, { rows });
    await expect.element(page.getByText("table_2")).toBeVisible();
    expect(page.getByText("repeat").elements()).toHaveLength(0);
  });

  it("asks for the next page once when the last loaded row comes into view", async () => {
    const onEndReached = vi.fn();
    const screen = await render(Fixture, { rows: make(100), totalCount: 300, onEndReached });
    expect(onEndReached).not.toHaveBeenCalled();
    const grid = screen.container.querySelector<HTMLElement>('[role="grid"]')!.parentElement!;
    grid.scrollTop = grid.scrollHeight;
    await vi.waitFor(() => expect(onEndReached).toHaveBeenCalledOnce());
    // The header row stays stuck to the top of the scrolled grid.
    const head = grid.querySelector<HTMLElement>('[role="rowgroup"]')!;
    expect(head.getBoundingClientRect().top).toBeCloseTo(
      grid.getBoundingClientRect().top + grid.clientTop,
      0
    );
    grid.scrollTop = grid.scrollHeight - 50;
    await new Promise((r) => setTimeout(r, 50));
    expect(onEndReached).toHaveBeenCalledOnce();
  });

  it("numbers rows in a frozen gutter of row headers", async () => {
    await render(Fixture, { rows: make(5), rowNumbers: true });
    const headers = page.getByRole("rowheader");
    await expect.element(headers.first()).toHaveTextContent("1");
    await expect.element(page.getByRole("columnheader", { name: "Row" })).toBeInTheDocument();
    await expectNoAxeViolations(document.body);
  });

  it("resizes a column with Alt and the arrows, and reports the width", async () => {
    const onColumnResize = vi.fn();
    await render(Fixture, { rows: make(3), onColumnResize });
    const name = header("Name");
    const before = name.element().getBoundingClientRect().width;
    (name.element() as HTMLElement).focus();
    await userEvent.keyboard("{Alt>}{ArrowRight}{ArrowRight}{/Alt}");
    expect(onColumnResize).toHaveBeenLastCalledWith("name", 192);
    expect(name.element().getBoundingClientRect().width).toBeCloseTo(before + 32, 0);
    await userEvent.keyboard("{Alt>}" + "{ArrowLeft}".repeat(20) + "{/Alt}");
    expect(onColumnResize).toHaveBeenLastCalledWith("name", 56);
  });

  it("keeps a frozen column in view while scrolling sideways", async () => {
    const screen = await render(Fixture, { rows: make(5), wide: true, rowNumbers: true });
    const scroller = screen.container.querySelector<HTMLElement>('[role="grid"]')!.parentElement!;
    const cell = page.getByText("table_0", { exact: true }).element().parentElement!;
    const left = cell.getBoundingClientRect().left;
    scroller.scrollLeft = 600;
    await vi.waitFor(() => expect(scroller.scrollLeft).toBeGreaterThan(0));
    expect(cell.getBoundingClientRect().left).toBeCloseTo(left, 0);
    // A scrolling column did move.
    const extra = page.getByText("t0-0", { exact: true }).element();
    expect(extra.getBoundingClientRect().left).toBeLessThan(left + 400);
  });

  it("shows the row count, the selection and the sort in the status bar", async () => {
    await render(Fixture, { rows: make(40), totalCount: 120, selectable: true, statusBar: true });
    await expect.element(page.getByText("40 of 120 rows loaded")).toBeVisible();
    await userEvent.click(page.getByRole("checkbox", { name: "Select all loaded rows" }));
    await expect.element(page.getByText("40 selected")).toBeVisible();
    await userEvent.click(header("Name"));
    await expect.element(page.getByText("Sorted by Name")).toBeVisible();
  });

  describe("window mode (Phase 4 task 21, D4)", () => {
    const drawnRows = (container: HTMLElement) =>
      container.querySelectorAll('[role="rowgroup"]:last-child [role="row"]');

    it("sizes 100,000 rows from the total and draws fewer than 100 row elements", async () => {
      const screen = await render(WindowFixture, { total: 100_000, loaded: () => true });
      const grid = page.getByRole("grid", { name: "Rows of public.big" });
      await expect.element(grid).toHaveAttribute("aria-rowcount", "100001");
      await expect.element(page.getByText("row_0", { exact: true })).toBeVisible();
      expect(drawnRows(screen.container).length).toBeLessThan(100);
      await expectNoAxeViolations(screen.container);
    });

    it("draws a busy placeholder for an index that is not loaded", async () => {
      const screen = await render(WindowFixture, { total: 50, loaded: (i) => i < 2 });
      await expect.element(page.getByText("row_1", { exact: true })).toBeVisible();
      const busy = screen.container.querySelectorAll('[role="row"][aria-busy="true"]');
      expect(busy.length).toBeGreaterThan(0);
      expect(busy[0].getAttribute("aria-rowindex")).toBe("4");
      await expectNoAxeViolations(screen.container);
    });

    it("reports the drawn range and moves with Page Down across an unloaded gap", async () => {
      const ranges: [number, number][] = [];
      const screen = await render(WindowFixture, {
        total: 100_000,
        loaded: (i) => i < 5,
        onRangeChange: (start: number, end: number) => ranges.push([start, end]),
      });
      await expect.poll(() => ranges.length).toBeGreaterThan(0);
      expect(ranges[0][0]).toBe(0);
      (header("Name").element() as HTMLElement).focus();
      await userEvent.keyboard("{ArrowDown}{PageDown}{PageDown}{PageDown}");
      const row = Number(focused()?.dataset.cell?.split(":")[0]);
      expect(row).toBeGreaterThan(5);
      expect(focused()?.closest('[role="row"]')?.getAttribute("aria-busy")).toBe("true");
      await expect.poll(() => ranges.at(-1)?.[1] ?? 0).toBeGreaterThan(row - 1);
      await userEvent.keyboard("{Control>}{End}{/Control}");
      await expect
        .poll(() => focused()?.closest('[role="row"]')?.getAttribute("aria-rowindex"))
        .toBe("100001");
      expect(drawnRows(screen.container).length).toBeLessThan(100);
    });
  });

  describe("selection and copy", () => {
    const cellAt = (at: string) =>
      document.querySelector<HTMLElement>(`[data-cell="${at}"]`) as HTMLElement;
    const picked = () =>
      [...document.querySelectorAll<HTMLElement>('[role="gridcell"][aria-selected="true"]')].map(
        (cell) => cell.dataset.cell
      );
    const copy = () => {
      const data = new DataTransfer();
      focused()?.dispatchEvent(
        new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true })
      );
      return data.getData("text/plain");
    };

    it("grows a range with Shift and the arrows, copies it as TSV, and Escape clears it", async () => {
      await render(Fixture, { rows: make(20), statusBar: true });
      (header("Name").element() as HTMLElement).focus();
      await userEvent.keyboard("{ArrowDown}{Shift>}{ArrowDown}{ArrowRight}{/Shift}");
      expect(focused()?.dataset.cell).toBe("2:1");
      expect(picked()).toEqual(["1:0", "1:1", "2:0", "2:1"]);
      // Only the size: a sum over the rows loaded would misstate a table that is not all here.
      const size = page.getByTestId("range-size");
      await expect.element(size).toHaveTextContent("2 × 2");

      expect(copy()).toBe("table_0\t0\ntable_1\t10");
      await expect.element(page.getByText("Copied 4 cells")).toBeVisible();

      await userEvent.keyboard("{Escape}");
      expect(picked()).toEqual([]);
      await expect.element(size).not.toBeInTheDocument();
      // With no range, a copy takes the active cell alone.
      expect(copy()).toBe("10");
    });

    it("takes every row with Ctrl+A and keeps the active cell where it is", async () => {
      await render(Fixture, { rows: make(50), statusBar: true });
      (header("Name").element() as HTMLElement).focus();
      await userEvent.keyboard("{ArrowDown}{Control>}a{/Control}");
      expect(focused()?.dataset.cell).toBe("1:0");
      await expect.element(page.getByTestId("range-size")).toHaveTextContent("50 × 2");
    });

    it("drags a range with the pointer and extends it with Shift and a click", async () => {
      await render(Fixture, { rows: make(20), statusBar: true });
      const press = (at: string, init: PointerEventInit = {}) =>
        cellAt(at).dispatchEvent(
          new PointerEvent("pointerdown", { button: 0, buttons: 1, bubbles: true, ...init })
        );
      press("1:0");
      cellAt("1:0").focus();
      cellAt("3:0").dispatchEvent(new PointerEvent("pointerenter", { buttons: 1 }));
      window.dispatchEvent(new PointerEvent("pointerup"));
      await expect.poll(picked).toEqual(["1:0", "2:0", "3:0"]);
      // Entering a cell after the release no longer drags.
      cellAt("4:0").dispatchEvent(new PointerEvent("pointerenter", { buttons: 0 }));
      await tick();
      expect(picked()).toEqual(["1:0", "2:0", "3:0"]);

      press("3:1", { shiftKey: true });
      expect(focused()?.dataset.cell).toBe("3:1");
      await expect.poll(picked).toEqual(["1:0", "1:1", "2:0", "2:1", "3:0", "3:1"]);
    });

    it("edits with Enter, F2 or a double click, never from a stray typed key", async () => {
      const onCellActivate = vi.fn();
      await render(Fixture, { rows: make(5), onCellActivate });
      (header("Name").element() as HTMLElement).focus();
      await userEvent.keyboard("{ArrowDown}x5");
      expect(onCellActivate).not.toHaveBeenCalled();
      await userEvent.keyboard("{F2}");
      expect(onCellActivate).toHaveBeenLastCalledWith(make(5)[0], "name");
      await userEvent.keyboard("{Enter}");
      expect(onCellActivate).toHaveBeenCalledTimes(2);
      await userEvent.dblClick(page.getByText("table_1", { exact: true }));
      expect(onCellActivate).toHaveBeenLastCalledWith(make(5)[1], "name");
    });

    it("lets a guest move through cells but not select a range or copy", async () => {
      await render(Fixture, { rows: make(20), statusBar: true, copyable: false });
      (header("Name").element() as HTMLElement).focus();
      await userEvent.keyboard("{ArrowDown}{Shift>}{ArrowDown}{ArrowRight}{/Shift}");
      expect(focused()?.dataset.cell).toBe("2:1");
      expect(picked()).toEqual([]);
      await userEvent.keyboard("{Control>}a{/Control}");
      expect(picked()).toEqual([]);
      cellAt("1:0").dispatchEvent(
        new PointerEvent("pointerdown", { button: 0, buttons: 1, bubbles: true })
      );
      cellAt("3:0").dispatchEvent(new PointerEvent("pointerenter", { buttons: 1 }));
      await tick();
      expect(picked()).toEqual([]);

      const data = new DataTransfer();
      const event = new ClipboardEvent("copy", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      });
      focused()?.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      expect(data.getData("text/plain")).toBe("");
      await expect.element(page.getByTestId("range-size")).not.toBeInTheDocument();
    });

    it("draws empty lines under the last row to the bottom edge, hidden from the reader", async () => {
      const screen = await render(Fixture, { rows: make(2) });
      const ghosts = page.getByTestId("grid-ghosts");
      await expect.element(ghosts).toHaveAttribute("aria-hidden", "true");
      expect((ghosts.element() as HTMLElement).children.length).toBeGreaterThan(1);
      expect(screen.container.querySelectorAll('[role="row"]').length).toBe(3);
      await expectNoAxeViolations(screen.container);
    });

    it("refuses a copy whose rows are not all loaded, rather than copy part of it", async () => {
      await render(WindowFixture, { total: 100_000, loaded: (i: number) => i < 5 });
      (header("Name").element() as HTMLElement).focus();
      await userEvent.keyboard("{ArrowDown}{Control>}a{/Control}");
      expect(copy()).toBe("");
      await expect
        .element(page.getByText(/^Not copied: 99,995 rows in the selection are not loaded yet/))
        .toBeVisible();
    });
  });
});
