import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT, isContentFile, repoPath, runTask } from "./lib.mjs";

test("repoPath is relative to the repo root", () => {
  assert.equal(repoPath(join(ROOT, "docs/authoring.md")), "docs/authoring.md");
  assert.equal(repoPath("docs/authoring.md"), "docs/authoring.md");
  assert.equal(repoPath("/etc/passwd"), "");
  assert.equal(repoPath(""), "");
});

test("isContentFile only matches real content", () => {
  for (const yes of [
    "apps/site/src/content/articles/fr/a.md",
    join(ROOT, "apps/site/src/content/notes/en/b.mdx"),
  ]) {
    assert.ok(isContentFile(yes), yes);
  }
  for (const no of [
    "apps/site/src/content/LICENSE.md",
    "apps/site/src/content/articles/fr/image.png",
    "apps/site/src/content/articles/de/a.md",
    "apps/site/tests/fixtures/content/articles/fr/a.md",
    "docs/formats/articles.md",
  ]) {
    assert.ok(!isContentFile(no), no);
  }
});

test("runTask runs the package.json script with quoted arguments", () => {
  const root = mkdtempSync(join(tmpdir(), "hooks-task-"));
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({
      scripts: { echo: "printf '%s|'", fail: "echo nope >&2; exit 3" },
    }),
  );
  assert.deepEqual(runTask("echo", ["a b", "it's"], { root }), {
    status: 0,
    output: "a b|it's|",
  });
  assert.deepEqual(runTask("fail", [], { root }), {
    status: 3,
    output: "nope",
  });
  assert.throws(() => runTask("missing", [], { root }), /no task "missing"/);
});

test("the tasks the hooks run exist", () => {
  const { scripts } = JSON.parse(
    readFileSync(join(ROOT, "package.json"), "utf8"),
  );
  for (const task of [
    "check:content",
    "check:spelling",
    "check:style",
    "translate:status",
    "content:status",
  ]) {
    assert.ok(scripts[task], `pnpm ${task}`);
  }
});
