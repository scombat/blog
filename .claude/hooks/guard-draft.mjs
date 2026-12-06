#!/usr/bin/env node
// PreToolUse hook (Edit, Write, MultiEdit, Bash): publishing is Steve's decision, never
// a side effect. A change that would turn a piece of real content from draft to
// published (`draft: false`) goes to the permission prompt, with the reason, so that
// Steve confirms it himself. Where no prompt can be shown (bypassPermissions, dontAsk),
// the change is refused and Claude asks Steve in the conversation instead.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  ROOT,
  answer,
  isContentFile,
  isMain,
  readInput,
  repoPath,
} from "./lib.mjs";

/**
 * `draft` of a Markdown source: true unless its frontmatter says `draft: false` (the
 * schema default is true, so a missing field is a draft).
 */
export function isDraft(source) {
  if (source === undefined) return true;
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(source);
  if (!m) return true;
  return !/^draft[ \t]*:[ \t]*(["']?)false\1[ \t]*(#.*)?$/m.test(m[1] ?? "");
}

function applyEdit(source, { old_string: from, new_string: to, replace_all }) {
  if (typeof from !== "string" || typeof to !== "string") return source;
  if (!source.includes(from)) return source;
  return replace_all
    ? source.split(from).join(to)
    : source.replace(from, () => to);
}

/** The file content after the tool call, or undefined when it cannot be known. */
export function contentAfter(toolName, toolInput, before) {
  if (toolName === "Write") return toolInput.content;
  if (toolName === "Edit") return applyEdit(before ?? "", toolInput);
  if (toolName === "MultiEdit") {
    return (toolInput.edits ?? []).reduce(applyEdit, before ?? "");
  }
  return undefined;
}

/** A shell command that mentions `draft: false` (sed, a heredoc, a script...). */
export const PUBLISH_COMMAND = /\bdraft\b["']?\s*[:=]\s*["']?false\b/i;
/** Searches that only read (no pipe, redirection or chained command). */
const READ_ONLY = /^\s*(grep|rg|git\s+(grep|log|diff|show))\b[^|>;&]*$/;

const REASON =
  "Publishing is Steve's decision: this change sets draft: false. Confirm only if Steve asked for it in this conversation.";

/** The hook decision for one tool call, or undefined to let it through. */
export function decide(
  input,
  read = (file) => (existsSync(file) ? readFileSync(file, "utf8") : undefined),
) {
  const toolName = input?.tool_name;
  const toolInput = input?.tool_input ?? {};
  let target;
  if (toolName === "Bash") {
    const command = String(toolInput.command ?? "");
    if (!PUBLISH_COMMAND.test(command) || READ_ONLY.test(command))
      return undefined;
    target = "a shell command";
  } else if (["Edit", "Write", "MultiEdit"].includes(toolName)) {
    const file = repoPath(toolInput.file_path ?? "");
    if (!isContentFile(file)) return undefined;
    const abs = resolve(ROOT, file);
    const before = read(abs);
    const after = contentAfter(toolName, toolInput, before);
    if (after === undefined || !isDraft(before) || isDraft(after))
      return undefined;
    target = file;
  } else {
    return undefined;
  }
  const noPrompt = ["bypassPermissions", "dontAsk"].includes(
    input.permission_mode,
  );
  return {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: noPrompt ? "deny" : "ask",
      permissionDecisionReason: noPrompt
        ? `${REASON} No permission prompt can be shown in this mode (${target}): ask Steve in the conversation; he sets draft: false himself.`
        : `${REASON} (${target})`,
    },
  };
}

if (isMain(import.meta.url)) {
  const output = decide(readInput());
  if (output) answer(output);
}
