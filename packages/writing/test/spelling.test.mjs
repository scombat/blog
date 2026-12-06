// cspell configuration against examples: pnpm --filter @blog/writing test
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import { ROOT } from "../src/vale.mjs";

const FIXTURES = "packages/writing/test/fixtures/spelling/articles";

/** Unknown words reported by cspell for one fixture. */
function unknownWords(file) {
  const result = spawnSync(
    join(ROOT, "node_modules/.bin/cspell"),
    [
      "--no-progress",
      "--no-summary",
      "--config",
      "cspell.config.yaml",
      `${FIXTURES}/${file}`,
    ],
    { cwd: ROOT, encoding: "utf8" },
  );
  assert.ok(result.status === 0 || result.status === 1, result.stderr);
  return [...result.stdout.matchAll(/Unknown word \(([^)]+)\)/g)].map(
    (m) => m[1],
  );
}

test("French prose with glossary terms, code, links and math passes", () => {
  assert.deepEqual(unknownWords("fr/correct.md"), []);
});

test("French typos are reported, in the frontmatter and the body", () => {
  assert.deepEqual(unknownWords("fr/fautes.md"), ["erreurr", "dévelopement"]);
});

test("English prose with glossary terms passes", () => {
  assert.deepEqual(unknownWords("en/correct.md"), []);
});

test("English typos and British spellings are reported", () => {
  assert.deepEqual(unknownWords("en/mistakes.md"), ["developement", "colour"]);
});
