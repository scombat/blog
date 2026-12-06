#!/usr/bin/env node
// pnpm check:spelling [--warn-only] [files...] — spelling of the published content
// with cspell (cspell.config.yaml): French and English dictionaries, the words of the
// glossary and the project dictionary (packages/writing/dictionary/project-words.txt).
//
// An unknown word fails (exit code 1): run by the pre-commit hook on the staged
// content and by `pnpm run ci` on all of it. --warn-only reports without failing.
// Without files, checks every piece of apps/site/src/content.
import { join } from "node:path";
import { parseArgs, runTool } from "../src/cli.mjs";
import { ROOT } from "../src/vale.mjs";

const { files, warnOnly } = parseArgs();
if (!files.length) {
  console.log("check:spelling: no content to check.");
  process.exit(0);
}
runTool(
  join(ROOT, "node_modules/.bin/cspell"),
  [
    "--no-progress",
    "--show-suggestions",
    "--config",
    "cspell.config.yaml",
    ...files,
  ],
  { warnOnly, missing: "cspell is not installed: run `pnpm install`." },
);
