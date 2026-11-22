import { describe, expect, it } from "vitest";
import { COMPARISON, CURRENCIES, formatAmount, formatPrice, SITE_PLANS } from "./pricing.ts";

// Intl separates some symbols from the amount with a no-break space; compare on plain spaces.
const plain = (text: string) => text.replace(/\s/g, " ");

describe("pricing", () => {
  it("shows a whole-unit price with its local symbol and no decimals", () => {
    expect(formatPrice(39, "USD", "en")).toBe("$39");
    expect(formatPrice(46_800, "NGN", "en")).toBe("₦46,800");
    expect(plain(formatPrice(46_800, "NGN", "de"))).toBe("46.800 ₦");
  });

  it("carries the docs' prices, naira at 1,200 to the dollar", () => {
    // what-is-calyphant.md, "Pricing by currency".
    const prices = Object.fromEntries(
      SITE_PLANS.map((plan) => [
        plan.code,
        plan.price.kind === "monthly"
          ? plan.price.amount
          : plan.price.kind === "sales"
            ? plan.price.from
            : null,
      ])
    );
    expect(prices).toEqual({
      explorer: null,
      team: { USD: 39, NGN: 46_800 },
      business: { USD: 149, NGN: 178_800 },
      enterprise: { USD: 499, NGN: 598_800 },
    });
    for (const amount of Object.values(prices)) {
      if (amount) expect(amount.NGN).toBe(amount.USD * 1_200);
    }
    expect(CURRENCIES).toEqual(["USD", "NGN"]);
  });

  it("lists the plans in climbing order, each building on the one before", () => {
    expect(SITE_PLANS.map((plan) => plan.code)).toEqual([
      "explorer",
      "team",
      "business",
      "enterprise",
    ]);
    SITE_PLANS.slice(1).forEach((plan, index) => expect(plan.builds).toBe(SITE_PLANS[index].code));
  });

  it("never takes away on a higher plan what a lower one has", () => {
    const size = (cell: unknown) =>
      typeof cell === "number"
        ? cell
        : typeof cell === "object" && cell !== null && "value" in cell
          ? null
          : null;
    for (const row of COMPARISON.flatMap((group) => group.rows)) {
      row.cells.forEach((value, index) => {
        const previous = row.cells[index - 1];
        if (previous === true) expect(value, row.id).toBe(true);
        const [now, before] = [size(value), size(previous)];
        if (now !== null && before !== null) expect(now, row.id).toBeGreaterThanOrEqual(before);
      });
    }
  });

  it("writes amounts with their unit in the page's language", () => {
    expect(formatAmount(1_500, "en")).toBe("1,500");
    expect(formatAmount({ value: 14, unit: "day" }, "en")).toBe("14 days");
    expect(formatAmount({ value: 14, unit: "day" }, "de")).toBe("14 Tage");
    expect(plain(formatAmount({ value: 5, unit: "terabyte" }, "en"))).toBe("5 TB");
    expect(formatAmount({ value: 60, unit: "second" }, "en")).toBe("60 seconds");
  });
});
