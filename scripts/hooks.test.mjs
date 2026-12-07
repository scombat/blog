// Checks on the git hooks (lefthook.yml): pnpm test:scripts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const lefthook = readFileSync(
  new URL("../lefthook.yml", import.meta.url),
  "utf8",
);

/** The commands of the file: [{ name, run }]. */
const commands = [
  ...lefthook.matchAll(/^ {4}([\w-]+):\n(?: {6}.*\n)*?^ {6}run: (.+)$/gm),
].map(([, name, run]) => ({ name, run }));

// Incident of 2026-12-07: `git commit -a` failed with "invalid object … for
// 'notes/fr/a.md'". With -a or a path, git builds the commit in a temporary index and
// gives hooks its absolute path in GIT_INDEX_FILE; the tests that run git in a temporary
// repository (translation history, session context) then staged their own files in the
// commit in progress. Test commands never need the index of the commit.
test("test commands do not receive the index of the commit in progress", () => {
  const tests = commands.filter((c) =>
    /\bpnpm (--filter \S+ )?test\b/.test(c.run),
  );
  assert.ok(tests.length >= 5, "the test commands of the hooks are found");
  for (const { name, run } of tests) {
    assert.match(run, /^env -u GIT_INDEX_FILE pnpm /, `${name}: ${run}`);
  }
});

test("commands that read what is staged keep the index of the commit", () => {
  const secrets = commands.find((c) => c.name === "secrets");
  assert.match(secrets.run, /^gitleaks git .*--staged/);
});
