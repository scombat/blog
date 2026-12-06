#!/usr/bin/env node
// Stop hook: at the end of each Claude turn, reminds what is left on the content
// changed on this branch: failing checks and translations missing, not stamped or
// stale. It runs `pnpm content:status --changed --json` (the same report Steve gets
// by hand) and shows the problems to Steve as a message. A reminder only: it never
// keeps Claude working and never blocks anything.
import { answer, isMain, readInput, runTask } from "./lib.mjs";

/** The reminder text for a `content:status --json` report, or undefined. */
export function reminder(status) {
  const pieces = (status?.changed ?? []).filter((p) => p.problems?.length);
  if (!pieces.length) return undefined;
  const lines = pieces.map(
    (p) => `- ${p.rel}${p.draft ? " (draft)" : ""}: ${p.problems.join("; ")}`,
  );
  return [
    "Content changed on this branch still needs work:",
    ...lines,
    "Details: pnpm content:status",
  ].join("\n");
}

export function main(input, run = runTask) {
  // Already continuing because of a Stop hook: say nothing more.
  if (input?.stop_hook_active) return undefined;
  const { status, output } = run("content:status", ["--changed", "--json"], {
    timeout: 50_000,
  });
  if (status !== 0) return undefined;
  let report;
  try {
    report = JSON.parse(output.slice(output.indexOf("{")));
  } catch {
    return undefined;
  }
  const text = reminder(report);
  return text ? { systemMessage: text } : undefined;
}

if (isMain(import.meta.url)) {
  const output = main(readInput());
  if (output) answer(output);
}
