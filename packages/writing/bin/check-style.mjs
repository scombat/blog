#!/usr/bin/env node
// pnpm check:style [--warn-only] [files...] — house style of the published content
// with Vale (.vale.ini): the house rules (packages/writing/vale/styles/House) and the
// rules generated from the glossary (Glossary, GlossaryEN).
//
// A rule at level error fails (exit code 1); warnings are shown and never fail.
// Run by the pre-commit hook on the staged content and by `pnpm run ci` on all of it.
// --warn-only reports without failing. Without files, checks every piece of
// apps/site/src/content.
import { parseArgs, runTool } from "../src/cli.mjs";

const { files, warnOnly } = parseArgs();
if (!files.length) {
  console.log("check:style: no content to check.");
  process.exit(0);
}
runTool(
  "vale",
  ["--config", ".vale.ini", ...(warnOnly ? ["--no-exit"] : []), ...files],
  {
    warnOnly,
    missing:
      "Vale is not installed: run `mise install` (version pinned in .mise.toml).",
  },
);
