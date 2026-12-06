// Finding, in the git history, the French version an English file was stamped
// against, to retranslate only what changed since.
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { splitFrontmatter, readData } from "./frontmatter.mjs";
import { sourceHash, translatableView } from "./hash.mjs";

/** Runs git in a folder and returns its output. */
export function gitIn(cwd) {
  return (args) =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 64 * 1024 * 1024,
    });
}

/** Source hash of a French source, or undefined when it cannot be read. */
export function hashOfSource(collection, source) {
  try {
    const data = readData(source);
    return sourceHash(collection, data, splitFrontmatter(source).body);
  } catch {
    return undefined;
  }
}

/**
 * The French source whose hash is `hash`: the working tree first, then every commit
 * that touched the file, following renames.
 * @param {{ git: (args: string[]) => string, file: string, collection: string, hash: string, current: string }} o
 *   file: path of the French file relative to the repository root
 * @returns {{ ref: string, source: string } | undefined}
 */
export function findSourceVersion({ git, file, collection, hash, current }) {
  if (hashOfSource(collection, current) === hash) {
    return { ref: "working tree", source: current };
  }
  let log;
  try {
    log = git([
      "log",
      "--follow",
      "--format=commit %H",
      "--name-only",
      "--",
      file,
    ]);
  } catch {
    return undefined;
  }
  let commit;
  for (const line of log.split("\n")) {
    const m = /^commit ([0-9a-f]{40})$/.exec(line);
    if (m) {
      commit = m[1];
      continue;
    }
    if (!line.trim() || !commit) continue;
    let source;
    try {
      source = git(["show", `${commit}:${line.trim()}`]);
    } catch {
      continue;
    }
    if (hashOfSource(collection, source) === hash) {
      return { ref: commit, source };
    }
    commit = undefined;
  }
  return undefined;
}

/** The translatable view as text: the fields as YAML-like lines, then the body. */
export function viewText(collection, source) {
  const data = readData(source);
  const view = translatableView(
    collection,
    data,
    splitFrontmatter(source).body,
  );
  const lines = [];
  for (const [key, value] of Object.entries(view)) {
    if (key === "body") continue;
    if (Array.isArray(value)) {
      lines.push(`${key}:`);
      for (const item of value) lines.push(`  - ${item}`);
    } else if (value !== null) {
      lines.push(`${key}: ${value}`);
    }
  }
  return `${lines.join("\n")}\n\n${view.body}\n`;
}

/**
 * Unified diff of the translatable text between two French sources. Empty when
 * nothing translatable changed.
 */
export function translatableDiff(collection, before, after, labels) {
  const dir = mkdtempSync(join(tmpdir(), "translate-diff-"));
  writeFileSync(join(dir, labels[0]), viewText(collection, before));
  writeFileSync(join(dir, labels[1]), viewText(collection, after));
  try {
    execFileSync(
      "git",
      ["diff", "--no-index", "--no-color", "--no-prefix", ...labels],
      { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
    return "";
  } catch (error) {
    // git diff --no-index exits with 1 when the files differ.
    if (error.status === 1) return String(error.stdout);
    throw error;
  }
}
