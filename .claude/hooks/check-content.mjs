#!/usr/bin/env node
// PostToolUse hook (Edit, Write, MultiEdit): after Claude changes a piece of real
// content, runs the commit checks on that file and tells Claude at once.
//   - pnpm check:content <file>: errors (schema, internal links, alt text, code fence
//     language, Mermaid title) come back as a block, to fix before going on;
//   - pnpm check:spelling and pnpm check:style <file>: findings come back as warnings
//     (they block at commit, not while writing);
//   - pnpm translate:status <file>: the translation state is reported only when it
//     changes during the session (nothing new, nothing said); other translation
//     findings come back as warnings.
// Grammar (LanguageTool) is not run here: it is a CI report.
// Never fails the tool call: the file is already written.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  answer,
  isContentFile,
  isMain,
  readInput,
  repoPath,
  runTask,
} from "./lib.mjs";

const MAX_LINES = 40;

/** Finding lines of a tool output: drops summaries and blank lines. */
export function findings(output) {
  return output
    .split("\n")
    .map((line) => line.trimEnd())
    .filter(
      (line) =>
        line.trim() &&
        !/^\$ /.test(line) &&
        !/piece\(s\)( checked)?:/.test(line) &&
        !/^CSpell: Files checked/.test(line) &&
        !/^[✔✖] \d+ errors?,/.test(line.trim()),
    );
}

const clip = (lines) =>
  lines.length > MAX_LINES
    ? [...lines.slice(0, MAX_LINES), `... ${lines.length - MAX_LINES} more`]
    : lines;

/** The translation state line of `pnpm translate:status` ("…: stale"). */
export function translationState(output) {
  const line = output
    .split("\n")
    .find((l) =>
      /: (missing|not stamped|stale|up to date|translates nothing)$/.test(l),
    );
  return line?.replace(/^.*: /, "");
}

const STATE_FINDING =
  /no English version|not stamped yet|changed since the translation/;

/**
 * The hook answer for one file, from the outputs of the four tasks and the
 * translation state already known for this file in the session.
 * Returns { output, state }: output is undefined when there is nothing to say.
 */
export function evaluate(file, runs, previousState) {
  // Every finding names the file Claude just changed: drop that prefix.
  const own = (lines) => lines.map((l) => l.replace(`${file}: `, ""));
  const errors =
    runs.content.status !== 0 ? own(findings(runs.content.output)) : [];
  const warnings = [];
  if (runs.content.status === 0) {
    const w = own(findings(runs.content.output));
    if (w.length) warnings.push("Content warnings:", ...w);
  }
  if (runs.spelling.status !== 0) {
    warnings.push(
      "Spelling (blocks at commit; real words go to packages/writing/dictionary/project-words.txt, glossary terms to packages/glossary/data):",
      ...own(findings(runs.spelling.output)),
    );
  }
  const style = findings(runs.style.output).filter(
    (l) => !l.trim().startsWith(file),
  );
  if (style.length) {
    warnings.push(
      "House style (rules at level error block at commit):",
      ...style,
    );
  }
  const state = translationState(runs.translation.output);
  if (state && state !== previousState) {
    warnings.push(`Translation of this piece: ${state}.`);
  }
  const other = own(findings(runs.translation.output)).filter(
    (l) => /(^|: )(error|warning): /.test(l) && !STATE_FINDING.test(l),
  );
  if (other.length) warnings.push("Translation:", ...other);

  if (!errors.length && !warnings.length) return { output: undefined, state };
  const text = [
    ...(errors.length
      ? [`pnpm check:content ${file} found errors to fix now:`, ...clip(errors)]
      : []),
    ...clip(warnings),
  ].join("\n");
  const output = errors.length
    ? { decision: "block", reason: text }
    : {
        hookSpecificOutput: {
          hookEventName: "PostToolUse",
          additionalContext: text,
        },
      };
  return { output, state };
}

/** Translation states seen in a session, kept in the temp dir. */
export function stateStore(
  sessionId,
  dir = join(tmpdir(), "claude-blog-hooks"),
) {
  const file = join(
    dir,
    `translation-${String(sessionId).replace(/\W/g, "_")}.json`,
  );
  const read = () => {
    try {
      return JSON.parse(readFileSync(file, "utf8"));
    } catch {
      return {};
    }
  };
  return {
    get: (key) => read()[key],
    set: (key, value) => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(file, JSON.stringify({ ...read(), [key]: value }));
    },
  };
}

export function main(input, run = runTask) {
  const file = repoPath(input?.tool_input?.file_path ?? "");
  if (!isContentFile(file)) return undefined;
  const runs = {
    content: run("check:content", [file]),
    spelling: run("check:spelling", [file]),
    style: run("check:style", [file]),
    translation: run("translate:status", [file]),
  };
  const store = stateStore(input.session_id ?? "unknown");
  const { output, state } = evaluate(file, runs, store.get(file));
  if (state) store.set(file, state);
  return output;
}

if (isMain(import.meta.url)) {
  const output = main(readInput());
  if (output) answer(output);
}
