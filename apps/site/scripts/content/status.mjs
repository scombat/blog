#!/usr/bin/env node
// pnpm content:status [--changed] [--json] — where the writing work stands, without
// reading the history of a session: the current branch, the content branches not merged
// yet, the content changed on this branch with the state of its checks and of its
// translation, and the drafts.
//
// It runs the same checks as the commit, on the changed content only:
//   - pnpm check:content (errors), pnpm translate:check (state and errors);
//   - spelling (cspell) and house style at level error (Vale), when the tools are
//     installed ("not run" otherwise).
// It never fails (exit code 0): it reports, the commit and CI block.
//
// "Changed on this branch": content files added or modified since the merge base with
// origin/main (main when there is no remote), committed or not, plus untracked ones.
//
// Usage:
//   pnpm content:status             the whole picture
//   pnpm content:status --changed   only the changed content (the end-of-turn reminder
//                                   of the Claude Code session shows its problems)
//   pnpm content:status --json      the same data, for the Claude Code hooks
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { evaluate } from "../translate/lib.mjs";
import { checkPieces } from "./check.mjs";
import { CONTENT_DIR, SITE_DIR, loadContent } from "./lib.mjs";

export const ROOT = resolve(SITE_DIR, "..", "..");

/** Runs git in a directory; undefined when the command fails. */
export function gitIn(cwd) {
  return (args) => {
    try {
      return execFileSync("git", args, {
        cwd,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
    } catch {
      return undefined;
    }
  };
}

/** The main branch to compare with: origin/main, else main. */
export function mainRef(git) {
  for (const ref of ["origin/main", "main"]) {
    if (git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]))
      return ref;
  }
  return undefined;
}

const isContentPath = (rel) =>
  /^apps\/site\/src\/content\/[^/]+\/[^/]+\/[^/]+\.mdx?$/.test(rel);

/**
 * Content files changed on this branch, relative to the repo root: added or modified
 * since the merge base with `main` (working tree included), and untracked ones.
 */
export function changedContentFiles(git, main) {
  const base = main ? git(["merge-base", main, "HEAD"]) : undefined;
  const lines = [];
  if (base) {
    lines.push(
      ...(git(["diff", "--name-only", "--diff-filter=AMR", base, "--"]) ?? "")
        .split("\n")
        .filter(Boolean),
    );
  } else {
    // No main to compare with: only the uncommitted changes.
    lines.push(
      ...(git(["diff", "--name-only", "--diff-filter=AMR", "HEAD", "--"]) ?? "")
        .split("\n")
        .filter(Boolean),
    );
  }
  lines.push(
    ...(git(["ls-files", "--others", "--exclude-standard"]) ?? "")
      .split("\n")
      .filter(Boolean),
  );
  return [...new Set(lines.filter(isContentPath))].sort();
}

/**
 * Content branches (local or on origin) whose last commit is not in `main` yet.
 * Result: [{ name, local, remote, date }], sorted by name.
 */
export function contentBranches(git, main) {
  const out =
    git([
      "for-each-ref",
      "--format=%(refname)|%(committerdate:short)",
      "refs/heads/content/",
      "refs/remotes/origin/content/",
    ]) ?? "";
  const branches = new Map();
  for (const line of out.split("\n").filter(Boolean)) {
    const [ref = "", date = ""] = line.split("|");
    if (main && git(["merge-base", "--is-ancestor", ref, main]) !== undefined)
      continue;
    const remote = ref.startsWith("refs/remotes/origin/");
    const name = ref.replace(/^refs\/(heads|remotes\/origin)\//, "");
    const entry = branches.get(name) ?? {
      name,
      local: false,
      remote: false,
      date,
    };
    if (remote) entry.remote = true;
    else entry.local = true;
    if (date > entry.date) entry.date = date;
    branches.set(name, entry);
  }
  return [...branches.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Spelling findings per file (cspell, blocking at commit), or undefined when cspell
 * cannot run. Keys and values are paths relative to the repo root.
 */
export function spellingFindings(files, root = ROOT) {
  if (!files.length) return {};
  const result = spawnSync(
    join(root, "node_modules/.bin/cspell"),
    [
      "--no-progress",
      "--no-summary",
      "--config",
      "cspell.config.yaml",
      ...files,
    ],
    { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  if (result.error || (result.status !== 0 && result.status !== 1))
    return undefined;
  return countByFile(files, result.stdout, (line, file) =>
    line.startsWith(`${file}:`),
  );
}

/**
 * House style findings at level error per file (Vale, blocking at commit), or
 * undefined when Vale cannot run.
 */
export function styleErrors(files, root = ROOT) {
  if (!files.length) return {};
  const result = spawnSync(
    "vale",
    ["--config", ".vale.ini", "--output=JSON", "--no-exit", ...files],
    { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  if (result.error || result.status !== 0) return undefined;
  let alerts;
  try {
    alerts = JSON.parse(result.stdout || "{}");
  } catch {
    return undefined;
  }
  const counts = {};
  for (const file of files) {
    const key = Object.keys(alerts).find(
      (k) => k === file || resolve(root, k) === resolve(root, file),
    );
    counts[file] = (key ? alerts[key] : []).filter(
      (a) => a.Severity === "error",
    ).length;
  }
  return counts;
}

function countByFile(files, output, matches) {
  const counts = Object.fromEntries(files.map((f) => [f, 0]));
  for (const line of output.split("\n")) {
    const file = files.find((f) => matches(line, f));
    if (file) counts[file] = (counts[file] ?? 0) + 1;
  }
  return counts;
}

const TRANSLATION_TODO = new Set(["missing", "unstamped", "stale"]);
/** Findings that only restate a missing, unstamped or stale translation. */
const STATE_MESSAGE =
  /^no English version|^not stamped yet|^the French version changed since the translation/;

/**
 * State of each piece of `files` (absolute paths): check errors, translation state
 * and errors, and the writing findings when given (keyed by paths relative to
 * `repoRoot`). Pure.
 */
export function describePieces(
  pieces,
  files,
  root,
  writing = {},
  repoRoot = ROOT,
) {
  const targets = pieces.filter((p) => files.includes(p.file));
  const checks = new Map(
    checkPieces(pieces, targets).map((r) => [r.piece.file, r]),
  );
  const { results } = evaluate(pieces, root);
  return targets.map((piece) => {
    const check = checks.get(piece.file);
    const translation = results.find(
      (r) => r.fr?.file === piece.file || r.en?.file === piece.file,
    );
    const relRoot = relative(repoRoot, piece.file).split(sep).join("/");
    const own = (findings) =>
      (findings ?? [])
        .filter((f) => f.file === piece.file)
        .map((f) => f.message);
    const entry = {
      file: relRoot,
      rel: piece.rel,
      locale: piece.locale,
      draft: piece.raw?.draft !== false,
      title: typeof piece.raw?.title === "string" ? piece.raw.title : undefined,
      check: {
        errors: check?.errors ?? [],
        warnings: check?.warnings.length ?? 0,
      },
      translation: {
        // The state belongs to the French piece; an English file reports its pair.
        state: translation?.state,
        errors: own(translation?.errors),
        warnings: own(translation?.warnings).length,
      },
      spelling: writing.spelling ? (writing.spelling[relRoot] ?? 0) : null,
      style: writing.style ? (writing.style[relRoot] ?? 0) : null,
    };
    entry.problems = problemsOf(entry);
    return entry;
  });
}

/** Short problem lines of a described piece (empty when nothing needs doing). */
export function problemsOf(entry) {
  const problems = [];
  const n = entry.check.errors.length;
  if (n) problems.push(`check:content: ${n} error(s)`);
  const { state, errors } = entry.translation;
  if (entry.locale === "fr" && TRANSLATION_TODO.has(state ?? "")) {
    problems.push(
      `translation: ${state === "unstamped" ? "not stamped" : state}`,
    );
  }
  const other = errors.filter((m) => !STATE_MESSAGE.test(m));
  if (other.length) problems.push(`translation: ${other.length} error(s)`);
  if (entry.spelling) problems.push(`spelling: ${entry.spelling} finding(s)`);
  if (entry.style) problems.push(`style: ${entry.style} error(s)`);
  return problems;
}

export async function collectStatus({
  root = CONTENT_DIR,
  git = gitIn(ROOT),
  changedOnly = false,
  writing = true,
} = {}) {
  const main = mainRef(git);
  const branch = git(["branch", "--show-current"]) || "(detached)";
  const pieces = existsSync(root) ? await loadContent(root) : [];
  const changedRel = changedContentFiles(git, main);
  const changedAbs = changedRel.map((f) => resolve(ROOT, f));
  const present = changedRel.filter((f) => existsSync(resolve(ROOT, f)));
  const findings = writing
    ? { spelling: spellingFindings(present), style: styleErrors(present) }
    : {};
  const status = {
    branch,
    main: main ?? null,
    changed: describePieces(pieces, changedAbs, root, findings),
    writing: {
      spelling: writing ? (findings.spelling ? "run" : "not run") : "skipped",
      style: writing ? (findings.style ? "run" : "not run") : "skipped",
    },
  };
  if (!changedOnly) {
    status.branches = contentBranches(git, main);
    status.drafts = pieces
      .filter((p) => p.raw && p.raw.draft !== false)
      .map((p) => p.rel);
  }
  return status;
}

const STATE_LABELS = {
  missing: "missing",
  unstamped: "not stamped",
  stale: "stale",
  "up-to-date": "up to date",
  orphan: "translates nothing",
};

/** The line of a piece with no problem. An English file still shows its state. */
function allClear(p) {
  const state = p.translation?.state;
  if (p.locale === "en" && state && state !== "up-to-date")
    return `checks pass; translation ${STATE_LABELS[state] ?? state}`;
  return "checks pass, translation up to date";
}

export function formatStatus(status) {
  const lines = [];
  if (status.branches) {
    lines.push(
      `Branch: ${status.branch}${status.main ? ` (compared with ${status.main})` : ""}`,
    );
    lines.push(
      status.branches.length
        ? `Content branches not merged: ${status.branches
            .map(
              (b) =>
                `${b.name} (${[b.local && "local", b.remote && "origin"].filter(Boolean).join(", ")}, ${b.date})`,
            )
            .join("; ")}`
        : "Content branches not merged: none",
    );
  }
  if (!status.changed.length) {
    lines.push("Changed on this branch: no content.");
  } else {
    lines.push(`Changed on this branch (${status.changed.length}):`);
    for (const p of status.changed) {
      const title = p.title ? ` "${p.title}"` : "";
      lines.push(`  ${p.rel}${p.draft ? " (draft)" : ""}${title}`);
      if (p.problems.length) {
        for (const problem of p.problems) lines.push(`    - ${problem}`);
      } else {
        lines.push(`    - ${allClear(p)}`);
      }
    }
    for (const tool of ["spelling", "style"]) {
      if (status.writing[tool] === "not run")
        lines.push(`  (${tool} not run: the tool is not installed)`);
    }
    if (status.changed.some((p) => p.problems.length)) {
      lines.push(
        "  Details: pnpm check:content, pnpm translate:status, pnpm check:spelling, pnpm check:style with the files.",
      );
    }
  }
  if (status.drafts) {
    lines.push(
      status.drafts.length
        ? `Drafts (${status.drafts.length}): ${status.drafts.join(", ")}`
        : "Drafts: none",
    );
  }
  return lines.join("\n");
}

async function main() {
  const args = process.argv.slice(2);
  for (const arg of args) {
    if (!["--changed", "--json"].includes(arg))
      throw new Error(
        `unknown option ${arg} (pnpm content:status [--changed] [--json])`,
      );
  }
  const status = await collectStatus({
    changedOnly: args.includes("--changed"),
  });
  console.log(
    args.includes("--json")
      ? JSON.stringify(status, null, 2)
      : formatStatus(status),
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    await main();
  } catch (error) {
    console.error(`error: ${error.message}`);
    process.exit(1);
  }
}
