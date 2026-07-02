import { readdirSync } from "node:fs";
import { describe, it } from "vitest";

const scriptsDir = new URL("./", import.meta.url);

const contractScripts = readdirSync(scriptsDir)
  .filter((name) => name.endsWith(".mjs") && name !== "contracts.test.mjs")
  .sort();

describe("contract scripts", () => {
  for (const name of contractScripts) {
    it(name, async () => {
      await import(new URL(name, scriptsDir).href);
    });
  }
});
