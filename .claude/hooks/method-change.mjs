#!/usr/bin/env node
// PostToolUse hook (Edit, Write, MultiEdit): when Claude changes a method file
// (CLAUDE.md or anything under .claude/), tells Claude once per session that a method
// review is now due (flow 12). The review itself follows the skill `method`, on top of
// `pnpm method:review`, which also sees the change at the next session start.
// It only adds context for Claude: it never blocks the tool call.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isMethodFile } from "../../scripts/method/review.mjs";
import { answer, isMain, readInput, repoPath } from "./lib.mjs";

/** The text Claude gets after its first change of a method file in a session. */
export function notice(file) {
  return [
    `${file} is part of the method: a method review is due.`,
    "Before the pull request of this change, follow the skill method (method review):",
    "pnpm method:review, report outdated or contradictory rules to Steve, then",
    "pnpm method:review --done and commit .claude/method-review.json with the change.",
  ].join("\n");
}

/** Remembers, per session, that the notice was given. */
export function onceStore(
  sessionId,
  dir = join(tmpdir(), "claude-blog-hooks"),
) {
  const file = join(dir, `method-${String(sessionId).replace(/\W/g, "_")}`);
  return {
    seen: () => existsSync(file),
    mark: () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(file, "");
    },
  };
}

export function main(input, store = onceStore(input?.session_id ?? "unknown")) {
  const file = repoPath(input?.tool_input?.file_path ?? "");
  if (!file || !isMethodFile(file) || store.seen()) return undefined;
  store.mark();
  return {
    hookSpecificOutput: {
      hookEventName: "PostToolUse",
      additionalContext: notice(file),
    },
  };
}

if (isMain(import.meta.url)) {
  const output = main(readInput());
  if (output) answer(output);
}
