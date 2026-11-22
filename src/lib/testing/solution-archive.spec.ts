import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The solution archive is only useful if a grep finds every entry and every listed entry exists
// (`.agents/resources/solution/AGENTS.md`, "Keeping entries current").

const DIR = ".agents/resources/solution";

describe("solution archive index", () => {
  const index = readFileSync(`${DIR}/AGENTS.md`, "utf8");
  const listed = [...index.matchAll(/\]\(([a-z0-9-]+\.md)\)/g)].map((match) => match[1]);
  const files = readdirSync(DIR).filter((name) => name.endsWith(".md") && name !== "AGENTS.md");

  it("lists every entry once", () => {
    expect(files.filter((file) => !listed.includes(file))).toEqual([]);
    expect(listed.filter((file, i) => listed.indexOf(file) !== i)).toEqual([]);
  });

  it("lists nothing that does not exist", () => {
    expect(listed.filter((file) => !files.includes(file))).toEqual([]);
  });

  it("gives every entry the frontmatter a grep matches on", () => {
    for (const file of files) {
      const text = readFileSync(`${DIR}/${file}`, "utf8");
      expect(text, file).toMatch(new RegExp(`^---\\nname: ${file.replace(/\.md$/, "")}\\n`));
      expect(text, file).toMatch(/\ndescription: .+\n/);
      expect(text, file).toMatch(/\ntags: .+\n/);
    }
  });
});
