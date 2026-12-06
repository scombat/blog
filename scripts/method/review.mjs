#!/usr/bin/env node
// pnpm method:review [--json] [--done] — the method review (flow 12 of the framing).
//
// The method is what tells Claude how to work on this repo: CLAUDE.md and everything
// under .claude/ (skills, commands, hooks, settings). It drifts as the repo changes:
// a task is renamed, a decision replaces a rule, two files start to disagree. The review
// is how it stays true; this tool is the checkable part of it, and runs without Claude.
//
// `.claude/method-review.json` records the last review: its date and the fingerprint
// of each method file at that time. Fingerprints rather than a commit, because squash
// merges rewrite commits and the review must also see changes not committed yet.
//
//   pnpm method:review          when the last review was, whether a review is due
//                               (never reviewed, more than 30 days, or method files
//                               added, changed or removed since), which files changed,
//                               and the broken references of the method (pnpm tasks and
//                               repo paths it names that do not exist)
//   pnpm method:review --json   the same data, for the session start hook
//   pnpm method:review --done   records a review made today: date and fingerprints
//
// It never fails (exit code 0): it reports. The test of this tool fails CI on a broken
// reference; deciding what an outdated or contradictory rule becomes is Steve's call.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** Where the last review is recorded (inside .claude/, but not a method file). */
export const STATE_FILE = ".claude/method-review.json";

/** Days after which a review is due even without any change. */
export const MAX_AGE_DAYS = 30;

/** Method files: CLAUDE.md and .claude/, except the review record and local settings. */
export function isMethodFile(rel) {
  if (rel === "CLAUDE.md") return true;
  if (!rel.startsWith(".claude/")) return false;
  return rel !== STATE_FILE && !/^\.claude\/settings\.local\.json$/.test(rel);
}

/** Tracked and untracked (not ignored) method files, sorted. */
export function methodFiles(root = ROOT) {
  const out = execFileSync(
    "git",
    [
      "ls-files",
      "--cached",
      "--others",
      "--exclude-standard",
      "--",
      "CLAUDE.md",
      ".claude",
    ],
    { cwd: root, encoding: "utf8" },
  );
  return [...new Set(out.split("\n").filter(Boolean))]
    .filter(isMethodFile)
    .filter((rel) => existsSync(join(root, rel)))
    .sort();
}

/** Fingerprint of a file: 16 hex characters of SHA-256, line endings normalized. */
export function fingerprint(text) {
  return createHash("sha256")
    .update(text.replace(/\r\n?/g, "\n"))
    .digest("hex")
    .slice(0, 16);
}

/** { path: fingerprint } of the method files. */
export function fingerprints(root = ROOT, files = methodFiles(root)) {
  return Object.fromEntries(
    files.map((rel) => [
      rel,
      fingerprint(readFileSync(join(root, rel), "utf8")),
    ]),
  );
}

/** The recorded review, or undefined when there is none. */
export function readState(root = ROOT) {
  const file = join(root, STATE_FILE);
  if (!existsSync(file)) return undefined;
  const state = JSON.parse(readFileSync(file, "utf8"));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(state?.reviewed ?? "")) {
    throw new Error(`${STATE_FILE}: "reviewed" must be a YYYY-MM-DD date`);
  }
  return { reviewed: state.reviewed, files: state.files ?? {} };
}

/** Files added, changed or removed between two fingerprint maps. */
export function compare(before, now) {
  const added = Object.keys(now).filter((f) => !(f in before));
  const changed = Object.keys(now).filter(
    (f) => f in before && before[f] !== now[f],
  );
  const removed = Object.keys(before).filter((f) => !(f in now));
  return { added, changed, removed };
}

/** Whole days between two YYYY-MM-DD dates. */
export function daysBetween(from, to) {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

/** Today as YYYY-MM-DD, in the local time zone. */
export function today(now = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** pnpm's own commands: naming them is not naming a repo task. */
const PNPM_COMMANDS = new Set([
  "add",
  "ci",
  "dlx",
  "exec",
  "install",
  "remove",
  "run",
  "update",
]);

/** Top-level folders a backquoted repo path may start with. */
const PATH_ROOTS =
  /^(?:\.claude|\.github|apps|docs|infra|packages|scripts|workers)\//;

/**
 * References of one method text that point nowhere: `pnpm <task>` in code with no such root
 * task (`a:b|c|d` stands for a:b, a:c and a:d; `pnpm --filter …` is left out), and
 * backquoted repo paths that do not exist (patterns and placeholders are left out).
 */
export function brokenReferences(text, { scripts, exists }) {
  const broken = [];
  // Only code names a task: fenced blocks and inline code, not prose ("pnpm workspaces").
  const code = [
    ...text.matchAll(/^```[^\n]*\n([\s\S]*?)^```/gm),
    ...text.replace(/^```[\s\S]*?^```/gm, "").matchAll(/`([^`\n]+)`/g),
  ]
    .map((m) => m[1])
    .join("\n");
  for (const [, name] of code.matchAll(
    /\bpnpm (?:run )?([a-z][a-z0-9:-]*(?:\|[a-z0-9-]+)*)/g,
  )) {
    const [first = "", ...rest] = name.split("|");
    if (first.endsWith(":")) continue; // a family: pnpm translate:*
    const family = first.includes(":") ? first.replace(/[^:]*$/, "") : "";
    const tasks = [first, ...rest.map((r) => `${family}${r}`)];
    for (const task of tasks) {
      if (PNPM_COMMANDS.has(task) || scripts.has(task)) continue;
      broken.push(`pnpm ${task}: no such task in package.json`);
    }
  }
  for (const [, path = ""] of text.matchAll(/`([^`\s]+)`/g)) {
    if (!PATH_ROOTS.test(path) || /[<>*{}|]|\.\.\./.test(path)) continue;
    if (!exists(path.replace(/[.,:;]$/, "")))
      broken.push(`${path}: no such path`);
  }
  return [...new Set(broken)];
}

/** Broken references of every Markdown method file. */
export function methodBrokenReferences(root = ROOT, files = methodFiles(root)) {
  const scripts = new Set(
    Object.keys(
      JSON.parse(readFileSync(join(root, "package.json"), "utf8")).scripts ??
        {},
    ),
  );
  const exists = (rel) => existsSync(join(root, rel));
  return files
    .filter((rel) => rel.endsWith(".md"))
    .flatMap((rel) =>
      brokenReferences(readFileSync(join(root, rel), "utf8"), {
        scripts,
        exists,
      }).map((problem) => `${rel}: ${problem}`),
    );
}

/** The review report: when, whether due and why, what changed, what is broken. */
export function report({ state, now, date, broken = [] }) {
  const changes = compare(state?.files ?? {}, now);
  const count =
    changes.added.length + changes.changed.length + changes.removed.length;
  const age = state ? daysBetween(state.reviewed, date) : undefined;
  const reasons = [];
  if (!state) reasons.push("never reviewed");
  else {
    if (age > MAX_AGE_DAYS)
      reasons.push(`last review ${age} days ago (more than ${MAX_AGE_DAYS})`);
    if (count) reasons.push(`${count} method file(s) changed since`);
  }
  return {
    reviewed: state?.reviewed,
    ageDays: age,
    due: reasons.length > 0,
    reasons,
    ...(state ? changes : { added: [], changed: [], removed: [] }),
    files: Object.keys(now),
    broken,
  };
}

/** The report as text. */
export function format(r) {
  const lines = [
    r.reviewed
      ? `Last method review: ${r.reviewed} (${r.ageDays} day(s) ago).`
      : "No method review recorded yet.",
    r.due
      ? `Review due: ${r.reasons.join("; ")}.`
      : "No review due: nothing changed and the last review is recent.",
  ];
  for (const [label, list] of [
    ["Added", r.added],
    ["Changed", r.changed],
    ["Removed", r.removed],
  ]) {
    if (list.length) lines.push(`${label}:`, ...list.map((f) => `  ${f}`));
  }
  if (r.broken.length) {
    lines.push(
      "Broken references in the method:",
      ...r.broken.map((b) => `  ${b}`),
    );
  }
  if (r.due) {
    lines.push(
      "Review: read what changed (everything when the last review is old or missing),",
      "report outdated or contradictory rules to Steve, then `pnpm method:review --done`.",
    );
  }
  return lines.join("\n");
}

/** Records a review made on `date`: the fingerprints of the method files now. */
export function record(root = ROOT, date = today()) {
  const state = { reviewed: date, files: fingerprints(root) };
  writeFileSync(join(root, STATE_FILE), `${JSON.stringify(state, null, 2)}\n`);
  return state;
}

export function main(argv = process.argv.slice(2), root = ROOT) {
  const unknown = argv.filter((a) => !["--json", "--done"].includes(a));
  if (unknown.length) {
    console.error(
      `Unknown argument(s): ${unknown.join(" ")}\nUsage: pnpm method:review [--json] [--done]`,
    );
    return 2;
  }
  if (argv.includes("--done")) {
    const state = record(root);
    console.log(
      `Method review recorded on ${state.reviewed} (${Object.keys(state.files).length} method files) in ${STATE_FILE}. Commit it in the review's pull request.`,
    );
    return 0;
  }
  const r = report({
    state: readState(root),
    now: fingerprints(root),
    date: today(),
    broken: methodBrokenReferences(root),
  });
  console.log(argv.includes("--json") ? JSON.stringify(r, null, 2) : format(r));
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
