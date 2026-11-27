import { describe, expect, it } from "vitest";
import {
  decimal,
  float,
  fraction,
  ipAddress,
  macAddress,
  sparseVector,
  typingRule,
  utcOffset,
  uuid,
  wholeNumber,
} from "./typing.ts";

const takes = (rule: (t: string) => boolean, ...texts: string[]) =>
  texts.forEach((text) => expect(rule(text), text).toBe(true));
const refuses = (rule: (t: string) => boolean, ...texts: string[]) =>
  texts.forEach((text) => expect(rule(text), text).toBe(false));

describe("typing rules", () => {
  it("takes digits and a leading minus for a whole number, and no letter or point", () => {
    takes(wholeNumber, "", "-", "0", "-42", "9223372036854775807");
    refuses(wholeNumber, "4a", "e", "1.5", "1-", "--1", " 1", "1,000");
  });

  it("holds a decimal to the column's precision and scale", () => {
    const money = decimal(5, 2);
    takes(money, "", "-", ".", "1.", "123.45", "-123.4", "000123.45");
    refuses(money, "1234.5", "1.234", "1.2.3", "1a", "1e3");
    refuses(decimal(4, 0), "1.");
    takes(decimal(null, null), "123456789012345678901234567890.123456789");
    takes(decimal(5, 2), "NaN", "-Infinity");
  });

  it("takes an exponent and the special values for a float, and no other letter", () => {
    takes(float, "1e", "1e-", "1.5e-3", "-.5", "NaN", "Infinity", "-Infinity");
    refuses(float, "1x", "e1e", "1e5e", "1..2", "In");
  });

  it("keeps formatted text types to their own characters", () => {
    takes(uuid, "a0eebc99-9c0b", "{A0EEBC99-9C0B-4EF8-BB6D-6BB9BD380A11}");
    refuses(uuid, "g", "a0eebc99 9c0b", "x".repeat(39));
    takes(ipAddress, "192.168.0.1/24", "2001:db8::1");
    refuses(ipAddress, "192.168.0.x", "host.example");
    takes(macAddress, "08:00:2b:01:02:03", "0800.2b01.0203", "08-00-2b-01-02-03");
    refuses(macAddress, "08:00:zz");
    takes(sparseVector, "{1:0.5,3:2}/5");
    refuses(sparseVector, "{a:1}");
  });

  it("keeps fractional seconds and offsets to digits in their place", () => {
    takes(fraction(3), "", "1", "123");
    refuses(fraction(3), "1234", "1a");
    takes(utcOffset, "", "+", "+05", "+05:", "+05:30", "-08");
    refuses(utcOffset, "+5:300", "UTC", "+0530x");
  });

  it("picks a rule per editor, and none for free text", () => {
    expect(typingRule({ kind: "integer", type: "bigint" })).toBe(wholeNumber);
    expect(typingRule({ kind: "float" })).toBe(float);
    expect(typingRule({ kind: "address", type: "cidr" })).toBe(ipAddress);
    expect(typingRule({ kind: "address", type: "macaddr8" })).toBe(macAddress);
    expect(typingRule({ kind: "text", maxLength: null })).toBeNull();
    expect(typingRule({ kind: "json", binary: true })).toBeNull();
  });
});
