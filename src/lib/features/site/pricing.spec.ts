import { describe, expect, it } from "vitest";
import { CURRENCIES, formatPrice, SITE_PLANS } from "./pricing.ts";

// Intl separates some symbols from the amount with a no-break space; compare on plain spaces.
const plain = (text: string) => text.replace(/\s/g, " ");

describe("pricing", () => {
  it("shows a whole-unit price with its local symbol and no decimals", () => {
    expect(formatPrice(29, "USD", "en")).toBe("$29");
    expect(formatPrice(34_800, "NGN", "en")).toBe("₦34,800");
    expect(plain(formatPrice(34_800, "NGN", "de"))).toBe("34.800 ₦");
  });

  it("prices every paid plan in every currency the page offers", () => {
    for (const plan of SITE_PLANS) {
      if (plan.price === null || plan.price === "contact") continue;
      for (const currency of CURRENCIES) expect(plan.price[currency]).toBeGreaterThan(0);
    }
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
});
