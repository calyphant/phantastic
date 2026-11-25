import { describe, expect, it } from "vitest";
import { pemProblem, PEM_MAX_BYTES } from "./pem.ts";

const PEM = "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n";

describe("pemProblem", () => {
  it("accepts a PEM inside the bounds", () => {
    expect(pemProblem(PEM)).toBeNull();
  });

  it("refuses under 27 characters, whitespace not counted", () => {
    expect(pemProblem("   short   ")).toBe("too_small");
  });

  it("counts UTF-8 bytes, not characters, against 32 KiB", () => {
    expect(pemProblem("a".repeat(PEM_MAX_BYTES))).toBeNull();
    expect(pemProblem("a".repeat(PEM_MAX_BYTES + 1))).toBe("too_large");
    expect(pemProblem("é".repeat(PEM_MAX_BYTES / 2 + 1))).toBe("too_large");
  });
});
