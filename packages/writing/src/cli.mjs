// Shared command-line handling of the writing checks.
import { spawnSync } from "node:child_process";
import { contentFiles } from "./content.mjs";
import { ROOT } from "./vale.mjs";

/**
 * Parses `[--warn-only] [files...]` and resolves the content files to check.
 * @returns {{ files: string[], warnOnly: boolean }}
 */
export function parseArgs(argv = process.argv.slice(2)) {
  const warnOnly = argv.includes("--warn-only");
  const given = argv.filter((arg) => !arg.startsWith("--"));
  return { files: contentFiles(given), warnOnly };
}

/**
 * Runs a tool on the files from the repo root, output shown as is, and exits with
 * its status (0 with --warn-only).
 */
export function runTool(command, args, { warnOnly, missing }) {
  const result = spawnSync(command, args, { cwd: ROOT, stdio: "inherit" });
  if (result.error?.code === "ENOENT") {
    console.error(missing);
    process.exit(1);
  }
  if (result.error) throw result.error;
  process.exit(warnOnly ? 0 : (result.status ?? 1));
}
