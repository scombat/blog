#!/usr/bin/env node
// pnpm check:grammar [--changed[=<ref>]] [files...] — grammar report of the published
// content with LanguageTool. A report only: findings never fail (exit code 0); an
// unreachable server does (exit code 1).
//
// Needs a LanguageTool server: `pnpm languagetool:start` (Java 17+ and Maven), or any
// server given by LANGUAGETOOL_URL (default http://localhost:8081). The public
// LanguageTool API is not used: its terms forbid automated requests.
//
//   pnpm check:grammar                  every piece of apps/site/src/content
//   pnpm check:grammar <file>...        only these files
//   pnpm check:grammar --changed        content changed since the merge base with
//                                       origin/main (what CI reports on a PR)
//   pnpm check:grammar --list ...       print the files that would be checked, and
//                                       stop (CI starts the server only if any)
//
// In GitHub Actions, findings also become annotations on the PR diff and a table in
// the job summary.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { contentFiles, languageOf } from "../src/content.mjs";
import {
  DEFAULT_URL,
  checkFile,
  formatAnnotations,
  formatSummary,
  formatText,
} from "../src/languagetool.mjs";
import { ROOT } from "../src/vale.mjs";

const args = process.argv.slice(2);
const changed = args.find((arg) => arg.startsWith("--changed"));
let given = args.filter((arg) => !arg.startsWith("--"));
if (changed) {
  const ref = changed.split("=")[1] ?? "origin/main";
  const git = (...argv) =>
    execFileSync("git", argv, { cwd: ROOT, encoding: "utf8" }).trim();
  const base = git("merge-base", ref, "HEAD");
  given = git("diff", "--name-only", "--diff-filter=AM", base, "--")
    .split("\n")
    .filter(Boolean);
}
const files = contentFiles(given);
if (args.includes("--list")) {
  if (files.length) console.log(files.join("\n"));
  process.exit(0);
}
if (!files.length) {
  console.log("check:grammar: no content to check.");
  process.exit(0);
}

const url = process.env.LANGUAGETOOL_URL ?? DEFAULT_URL;
const results = [];
for (const file of files) {
  try {
    results.push({
      file,
      findings: await checkFile(`${ROOT}${file}`, languageOf(file), { url }),
    });
  } catch (error) {
    console.error(
      `check:grammar: LanguageTool unreachable at ${url} (${error.cause?.code ?? error.message}).\n` +
        "Start it with `pnpm languagetool:start`, or set LANGUAGETOOL_URL.",
    );
    process.exit(1);
  }
}

for (const { file, findings } of results) {
  for (const line of formatText(file, findings)) console.log(line);
  if (process.env.GITHUB_ACTIONS)
    for (const line of formatAnnotations(file, findings)) console.log(line);
}
const summary = formatSummary(results);
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
const total = results.reduce((n, r) => n + r.findings.length, 0);
console.log(
  `check:grammar: ${total} finding(s) in ${files.length} file(s), report only.`,
);
