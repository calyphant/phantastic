import type { Cookies } from "@sveltejs/kit";
import { describe, expect, it } from "vitest";
import { setNotice, takeNotice } from "./notice.ts";

function fakeCookies(initial: Record<string, string> = {}) {
  const jar = new Map(Object.entries(initial));
  const options = new Map<string, unknown>();
  const cookies = {
    get: (name: string) => jar.get(name),
    set: (name: string, value: string, opts: unknown) => {
      jar.set(name, value);
      options.set(name, opts);
    },
    delete: (name: string) => void jar.delete(name),
  } as unknown as Cookies;
  return { jar, options, cookies };
}

describe("notice cookie", () => {
  it("carries a code once, httpOnly and short-lived", () => {
    const { cookies, options } = fakeCookies();
    setNotice(cookies, "workspace_deleted");
    expect(options.get("notice")).toMatchObject({ httpOnly: true, maxAge: 60, path: "/" });
    expect(takeNotice(cookies)).toBe("workspace_deleted");
    expect(takeNotice(cookies)).toBeNull();
  });

  it("drops a value that is not a notice code instead of showing it", () => {
    const { cookies, jar } = fakeCookies({ notice: "<b>free text</b>" });
    expect(takeNotice(cookies)).toBeNull();
    expect(jar.has("notice")).toBe(false);
  });

  it("is not a session cookie, so sign-out leaves it for the next page", () => {
    const { cookies, jar } = fakeCookies();
    setNotice(cookies, "workspace_access_ended");
    expect([...jar.keys()].some((name) => name.startsWith("caly_"))).toBe(false);
  });
});
