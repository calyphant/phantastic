import { afterEach, describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "./axe";

let host: HTMLElement | null = null;

function mount(html: string): HTMLElement {
  host = document.createElement("main");
  host.innerHTML = html;
  document.body.appendChild(host);
  return host;
}

afterEach(() => {
  host?.remove();
  host = null;
});

describe("expectNoAxeViolations", () => {
  it("fails on a button with no accessible name and names the rule", async () => {
    const container = mount(`<button type="button"></button>`);
    await expect(expectNoAxeViolations(container)).rejects.toThrow(/button-name/);
  });

  it("passes once the button has a name", async () => {
    const container = mount(`<button type="button">Save</button>`);
    await expect(expectNoAxeViolations(container)).resolves.toBeUndefined();
  });
});
