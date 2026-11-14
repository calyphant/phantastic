#!/usr/bin/env node
// Commits and PRs in this repo carry the owner's name and no AI attribution
// (`.claude/settings.json` sets `attribution` to empty). That setting only stops the lines Claude
// Code adds by itself; it cannot stop an agent from typing a trailer or committing under its own
// name, so this script refuses them at commit time (lefthook `commit-msg`) and again in CI.
//
//   node scripts/check-attribution.mjs --message <file>   a commit message about to be written
//   node scripts/check-attribution.mjs --range <a>..<b>   every commit in a range (CI)
//   node scripts/check-attribution.mjs --env <NAME>       text in an env var, e.g. a PR body (CI)
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const BANNED_LINES = [
  [/^\s*Claude-Session:/im, 'a "Claude-Session:" trailer'],
  [/^\s*Co-Authored-By:.*(claude|anthropic)/im, 'a Claude "Co-Authored-By:" trailer'],
  [/claude\.ai\/code\/session_/i, "a claude.ai session link"],
  [/Generated (with|by) \[?Claude Code/i, 'a "Generated with/by Claude Code" line'],
];

/** @param {string} text @returns {string[]} */
function textProblems(text) {
  return BANNED_LINES.filter(([re]) => re.test(text)).map(([, what]) => `contains ${what}`);
}

/**
 * Git drops `#` comment lines from a message being written, so they cannot leak. Only that mode
 * strips them: in a PR body a `#` line is a markdown heading and is checked like any other.
 * @param {string} text
 */
function withoutGitComments(text) {
  return text
    .split("\n")
    .filter((line) => !line.startsWith("#"))
    .join("\n");
}

/** @param {string} role @param {string} name @param {string} email @returns {string[]} */
function identityProblems(role, name, email) {
  const bot = /^claude$/i.test(name.trim()) || /@anthropic\.com$/i.test(email.trim());
  return bot ? [`${role} is "${name} <${email}>", not the repo owner`] : [];
}

/** @param {string} ident a `git var` ident: "Name <email> 1700000000 +0000" */
function parseIdent(ident) {
  const match = /^(.*) <([^>]*)>/.exec(ident);
  return match ? { name: match[1], email: match[2] } : { name: ident, email: "" };
}

/** @param {string[]} args */
function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" });
}

/** @param {string} label @param {string[]} problems */
function report(label, problems) {
  for (const problem of problems) console.error(`✖ ${label}: ${problem}`);
  return problems.length;
}

const [mode, value] = process.argv.slice(2);
let failures = 0;

if (mode === "--message" && value) {
  failures += report(
    "commit message",
    textProblems(withoutGitComments(readFileSync(value, "utf8")))
  );
  for (const role of ["author", "committer"]) {
    const { name, email } = parseIdent(git("var", `GIT_${role.toUpperCase()}_IDENT`).trim());
    failures += report("commit", identityProblems(role, name, email));
  }
} else if (mode === "--range" && value) {
  const log = git("log", "--format=%H%x00%an%x00%ae%x00%cn%x00%ce%x00%B%x1e", value);
  for (const record of log.split("\x1e")) {
    const [sha, an, ae, cn, ce, body] = record.replace(/^\n/, "").split("\x00");
    if (!sha) continue;
    failures += report(sha.slice(0, 7), [
      ...identityProblems("author", an, ae),
      ...identityProblems("committer", cn, ce),
      ...textProblems(body ?? ""),
    ]);
  }
} else if (mode === "--env" && value) {
  failures += report(value, textProblems(process.env[value] ?? ""));
} else {
  console.error("usage: check-attribution.mjs --message <file> | --range <a>..<b> | --env <NAME>");
  process.exit(2);
}

if (failures) {
  console.error(
    "\nThis repo takes no AI attribution: commits are authored by the owner and carry no\n" +
      'Claude-Session, Co-Authored-By Claude or session links (AGENTS.md, "Commits and PRs").'
  );
  process.exit(1);
}
