import { describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { ApiError } from "#lib/api/index.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./async-view.fixture.svelte";

const query = (
  over: Partial<{
    status: "pending" | "error" | "success";
    data: string[];
    error: unknown;
    refetch: () => unknown;
  }>
) => ({
  status: "success" as const,
  data: undefined,
  error: null,
  ...over,
});

describe("AsyncView", () => {
  it("shows a busy skeleton while loading", async () => {
    await render(Fixture, { query: query({ status: "pending" }) });
    await expect.element(page.getByRole("status")).toHaveAttribute("aria-busy", "true");
    await expectNoAxeViolations(document.body);
  });

  it("shows the empty state, never an empty list", async () => {
    await render(Fixture, { query: query({ data: [] }) });
    await expect.element(page.getByText("No tables")).toBeVisible();
    expect(page.getByRole("list").elements()).toHaveLength(0);
  });

  it("renders the data, with the answer's warnings above it", async () => {
    await render(Fixture, { query: query({ data: ["a", "b", "c"] }) });
    await expect.element(page.getByText("Only the first rows are shown")).toBeVisible();
    await expect.element(page.getByText("c", { exact: true })).toBeVisible();
    await expectNoAxeViolations(document.body);
  });

  it("shows the blocker instead of the data when access is refused", async () => {
    await render(Fixture, {
      query: query({ data: ["secret"] }),
      access: {
        allowed: false,
        presentation: "disabled",
        blocker: { code: "plan_limit", label: "Your plan's limit is reached" },
      },
    });
    await expect.element(page.getByText("Your plan's limit is reached")).toBeVisible();
    expect(page.getByText("secret").elements()).toHaveLength(0);
  });

  it("presents a transient read failure with Retry and the request id", async () => {
    const refetch = vi.fn();
    const error = new ApiError({ status: 503, code: "UPSTREAM", requestId: "req-42" });
    await render(Fixture, { query: query({ status: "error", error, refetch }) });
    await expect.element(page.getByText("Something went wrong.")).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalledOnce();
    await userEvent.click(page.getByText("Details"));
    await expect.element(page.getByText("req-42")).toBeVisible();
    await expectNoAxeViolations(document.body);
  });

  it("offers no Retry for a refusal", async () => {
    const error = new ApiError({ status: 400, code: "BAD", requestId: null });
    await render(Fixture, { query: query({ status: "error", error, refetch: vi.fn() }) });
    await expect.element(page.getByText("Something went wrong.")).toBeVisible();
    expect(page.getByRole("button", { name: "Try again" }).elements()).toHaveLength(0);
    expect(page.getByText("Details").elements()).toHaveLength(0);
  });
});
