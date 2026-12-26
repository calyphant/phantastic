import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-svelte";
import { createApiClient } from "#lib/api/index.ts";
import { CONNECTION_ID, describeResponse } from "#lib/testing/api/fixtures/query.ts";
import { worker } from "#lib/testing/api/worker.ts";
import ChartTab from "./ChartTab.svelte";

const client = createApiClient({ baseUrl: globalThis.location.origin });

describe("ChartTab", () => {
  it("describes columns lazily on mount, renders axis pickers, and surfaces describe.error", async () => {
    let calls = 0;
    worker.use(
      http.post(`*/api/v1/query/${CONNECTION_ID}/describe`, async ({ request }) => {
        calls += 1;
        const body = (await request.json()) as { sql: string };
        if (body.sql.includes("FAIL")) {
          return HttpResponse.json({ columns: [], error: "Cannot describe query" });
        }
        return HttpResponse.json(describeResponse);
      })
    );

    const screen = render(ChartTab, {
      props: {
        client,
        connectionId: CONNECTION_ID,
        sql: "SELECT day, region, revenue FROM sales;",
        rows: [
          { day: "2026-12-01", region: "us", revenue: "100" },
          { day: "2026-12-02", region: "eu", revenue: "200" },
        ],
      },
    });
    await expect.element(screen.getByLabelText("Chart type")).toBeVisible();
    expect(calls).toBe(1);
    screen.unmount();

    const errScreen = render(ChartTab, {
      props: {
        client,
        connectionId: CONNECTION_ID,
        sql: "FAIL",
        rows: [],
      },
    });
    await expect.element(errScreen.getByText("Cannot describe query")).toBeVisible();
    errScreen.unmount();
  });
});
