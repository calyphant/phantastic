import { describe, expect, it } from "vitest";
import { formatRemaining, localDeadline } from "./deadline.ts";

const received = Date.parse("2026-11-21T12:00:00Z");

describe("localDeadline", () => {
  it("counts a relative lifetime from when the answer arrived", () => {
    expect(localDeadline({ expiresInSeconds: 90 }, received)).toBe(received + 90_000);
  });

  it("corrects a browser clock that runs ahead of the server", () => {
    // The browser reads 12:00:00 when the server says 11:59:00, so it is a minute ahead.
    const deadline = localDeadline(
      { expiresAt: "2026-11-21T12:04:00Z", serverNow: "2026-11-21T11:59:00Z" },
      received
    );
    expect(deadline - received).toBe(5 * 60_000);
  });

  it("takes the server's time as is without a server clock", () => {
    expect(localDeadline({ expiresAt: "2026-11-21T12:01:00Z" }, received)).toBe(received + 60_000);
  });

  it("treats an unreadable time as already expired", () => {
    expect(localDeadline({ expiresAt: "soon" }, received)).toBe(received);
    expect(localDeadline({ expiresInSeconds: Number.NaN }, received)).toBe(received);
  });
});

describe("formatRemaining", () => {
  it.each([
    [0, "0:00"],
    [-5, "0:00"],
    [1, "0:01"],
    [59_001, "1:00"],
    [65_000, "1:05"],
    [3_600_000, "1:00:00"],
    [3_725_000, "1:02:05"],
  ])("%i ms reads %s", (ms, text) => {
    expect(formatRemaining(ms)).toBe(text);
  });
});
