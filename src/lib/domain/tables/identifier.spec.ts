import { describe, expect, it } from "vitest";
import { isIdentifier } from "./identifier";

describe("isIdentifier (D1)", () => {
  it.each(["users", "Order_Items", "t2", "_private", "2024_logs"])("accepts %j", (name) => {
    expect(isIdentifier(name)).toBe(true);
  });

  it.each(["", "Order-Items", "my table", 'say"hi', "naïve", "表", "users;", "a.b", " users"])(
    "refuses %j",
    (name) => {
      expect(isIdentifier(name)).toBe(false);
    }
  );
});
