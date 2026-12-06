// The house style rules against their examples: pnpm --filter @blog/writing test
// Needs Vale (pinned in .mise.toml).
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { ROOT, runVale } from "../src/vale.mjs";

const FIXTURES = fileURLToPath(new URL("fixtures/vale/", import.meta.url));

/** "line:Check" for every `<!-- expect: A, B -->` marker of a fixture. */
function expected(file) {
  const found = [];
  readFileSync(file, "utf8")
    .split("\n")
    .forEach((line, i) => {
      const marker = /<!-- expect: ([^>]+) -->/.exec(line);
      if (!marker) return;
      for (const check of marker[1].split(","))
        found.push(`${i + 1}:${check.trim()}`);
    });
  return found.sort();
}

function fixtures() {
  return readdirSync(FIXTURES, { recursive: true })
    .filter((path) => path.endsWith(".md"))
    .map((path) => join(FIXTURES, path));
}

for (const file of fixtures()) {
  test(`Vale raises exactly the expected alerts: ${file.slice(FIXTURES.length)}`, () => {
    const { alerts } = runVale([file], { cwd: ROOT });
    const actual = (alerts[file] ?? [])
      .map((a) => `${a.Line}:${a.Check}`)
      .sort();
    assert.deepEqual(actual, expected(file));
  });
}

test("every house rule has at least one example", () => {
  const rules = readdirSync(
    new URL("../vale/styles/House/", import.meta.url),
  ).map((file) => `House.${file.replace(/\.yml$/, "")}`);
  const covered = new Set(
    fixtures().flatMap((file) => expected(file).map((e) => e.split(":")[1])),
  );
  assert.deepEqual(
    rules.filter((rule) => !covered.has(rule)),
    [],
  );
});
