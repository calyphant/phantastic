import { describe, expect, it } from "vitest";
import { schemeAccepted, shortScheme, sslmodeOf, withScheme, withSslmode } from "./url.ts";

const SECRET = "postgresql://app:p%40ss%3Fw=rd@db.example.com:5432/app";

describe("schemeAccepted", () => {
  it.each([
    ["postgresql://u:p@h/d", true],
    ["postgresqls://u:p@h/d", true],
    ["postgresql+asyncpg://u:p@h/d", true],
    ["postgres://u:p@h/d", false],
    ["mysql://u:p@h/d", false],
    ["postgresql://", false],
    ["", false],
  ])("%s → %s", (url, expected) => {
    expect(schemeAccepted(url)).toBe(expected);
  });
});

describe("withScheme", () => {
  it("rewrites only a leading postgres://", () => {
    expect(withScheme("postgres://u:p@h/d?x=postgres://")).toBe(
      "postgresql://u:p@h/d?x=postgres://"
    );
    expect(shortScheme("postgres://u@h/d")).toBe(true);
    expect(withScheme("postgresql://u@h/d")).toBe("postgresql://u@h/d");
  });
});

describe("sslmodeOf", () => {
  it("reads the parameter, case-insensitively by name", () => {
    expect(sslmodeOf(`${SECRET}?sslmode=require`)).toBe("require");
    expect(sslmodeOf(`${SECRET}?a=1&SSLMODE=verify-ca`)).toBe("verify-ca");
    expect(sslmodeOf(SECRET)).toBeNull();
    expect(sslmodeOf(`${SECRET}?sslmode=`)).toBeNull();
    expect(sslmodeOf(`${SECRET}?a=1`)).toBeNull();
  });
});

describe("withSslmode", () => {
  it("appends when the URL has no query", () => {
    expect(withSslmode(SECRET, "verify-full")).toBe(`${SECRET}?sslmode=verify-full`);
  });

  it("appends after other parameters and keeps their bytes", () => {
    const url = `${SECRET}?application_name=a%20b&connect_timeout=10`;
    expect(withSslmode(url, "require")).toBe(`${url}&sslmode=require`);
  });

  it("rewrites in place and drops a repeat", () => {
    expect(withSslmode(`${SECRET}?sslmode=disable&x=1&sslmode=prefer`, "verify-ca")).toBe(
      `${SECRET}?sslmode=verify-ca&x=1`
    );
  });

  it("changes nothing but sslmode: the password and fragment stay byte for byte", () => {
    const url = `${SECRET}?sslmode=require#frag`;
    const next = withSslmode(url, "verify-full");
    expect(next).toBe(`${SECRET}?sslmode=verify-full#frag`);
    expect(next.replace("verify-full", "require")).toBe(url);
  });

  it("handles an empty query", () => {
    expect(withSslmode(`${SECRET}?`, "require")).toBe(`${SECRET}?sslmode=require`);
  });
});
