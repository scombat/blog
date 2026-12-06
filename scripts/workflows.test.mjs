// Checks on the GitHub workflows: pnpm test:scripts
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

const dir = new URL("../.github/workflows/", import.meta.url);
const workflows = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
const tasks = Object.keys(
  JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
    .scripts,
);

// pnpm commands that shadow a package.json script of the same name:
// `pnpm ci` is a clean install, not the `ci` task (incident of 2026-12-06:
// CI ran no check at all until then).
const builtins = [
  "ci",
  "install",
  "add",
  "update",
  "remove",
  "link",
  "publish",
  "pack",
  "audit",
  "outdated",
];

for (const file of workflows) {
  test(`${file}: repo tasks are called with pnpm run`, () => {
    // Comments may mention the wrong form on purpose: only check commands.
    const text = readFileSync(new URL(file, dir), "utf8")
      .split("\n")
      .map((line) => line.replace(/(^|\s)#.*$/, ""))
      .join("\n");
    for (const match of text.matchAll(/\bpnpm\s+([a-z][\w:-]*)/g)) {
      const name = match[1];
      if (builtins.includes(name) && tasks.includes(name)) {
        assert.fail(
          `${file}: "pnpm ${name}" runs pnpm's own command, not the task: use "pnpm run ${name}"`,
        );
      }
    }
  });
}
