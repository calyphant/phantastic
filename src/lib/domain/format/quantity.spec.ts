import { describe, expect, it } from "vitest";
import { formatBytes, formatCount, formatDuration, formatMoney } from "./quantity";

const plain = (text: string | null) => text?.replace(/\s/g, " ") ?? null;

describe("formatDuration", () => {
  it.each([
    [0, "0 ms"],
    [350, "350 ms"],
    [1530, "1.5 sec"],
    [125_000, "2 min 5 sec"],
    [3_600_000, "1 hr"],
    [90_061_000, "1 day 1 hr"],
    [-350, "-350 ms"],
  ])("%d ms is %j", (ms, text) => {
    expect(plain(formatDuration(ms, "en-US"))).toBe(text);
  });

  it("returns null for NaN and Infinity", () => {
    expect(formatDuration(Number.NaN, "en-US")).toBeNull();
    expect(formatDuration(Number.POSITIVE_INFINITY, "en-US")).toBeNull();
  });
});

describe("formatBytes", () => {
  it.each([
    [0, "0 bytes"],
    [1, "1 byte"],
    [512, "512 bytes"],
    [1536, "1.5 kB"],
    [5 * 1024 ** 3, "5 GB"],
    [-2048, "-2 kB"],
  ])("%d bytes is %j", (bytes, text) => {
    expect(plain(formatBytes(bytes, "en-US"))).toBe(text);
  });

  it("takes sizes past 2^53 as strings", () => {
    expect(plain(formatBytes("9007199254740993", "en-US"))).toBe("8 PB");
  });

  it("returns null for NaN, Infinity and text that is not a number", () => {
    expect(formatBytes(Number.NaN, "en-US")).toBeNull();
    expect(formatBytes(Number.NEGATIVE_INFINITY, "en-US")).toBeNull();
    expect(formatBytes("12 GB", "en-US")).toBeNull();
  });
});

describe("formatCount", () => {
  it("is exact up to 10,000 and compact above it", () => {
    expect(formatCount(0, "en-US")).toBe("0");
    expect(formatCount(9999, "en-US")).toBe("9,999");
    expect(formatCount(12_345, "en-US")).toBe("12.3K");
    expect(formatCount(-12_345, "en-US")).toBe("-12.3K");
    expect(formatCount("9007199254740993", "en-US")).toBe("9007.2T");
    expect(formatCount(9999, "de")).toBe("9.999");
  });

  it("returns null for NaN and Infinity", () => {
    expect(formatCount(Number.NaN, "en-US")).toBeNull();
    expect(formatCount(Number.POSITIVE_INFINITY, "en-US")).toBeNull();
  });
});

describe("formatMoney", () => {
  it("reads minor units in the invoice currency", () => {
    expect(formatMoney(2900, "USD", "en-US")).toBe("$29.00");
    expect(formatMoney(0, "USD", "en-US")).toBe("$0.00");
    expect(formatMoney(5, "USD", "en-US")).toBe("$0.05");
    expect(formatMoney(-2900, "USD", "en-US")).toBe("-$29.00");
    expect(plain(formatMoney(1500000, "NGN", "en-NG"))).toBe("₦15,000.00");
  });

  it("shows a zero-decimal currency as is", () => {
    expect(formatMoney(1200, "JPY", "en-US")).toBe("¥1,200");
  });

  it("keeps every digit of an amount past 2^53 sent as a string", () => {
    expect(formatMoney("900719925474099301", "USD", "en-US")).toBe("$9,007,199,254,740,993.01");
  });

  it("returns null for NaN, Infinity, fractions of a minor unit and unknown currencies", () => {
    expect(formatMoney(Number.NaN, "USD", "en-US")).toBeNull();
    expect(formatMoney(Number.POSITIVE_INFINITY, "USD", "en-US")).toBeNull();
    expect(formatMoney(12.5, "USD", "en-US")).toBeNull();
    expect(formatMoney(100, "NOPE1", "en-US")).toBeNull();
  });
});
