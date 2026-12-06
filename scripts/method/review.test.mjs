import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ROOT,
  STATE_FILE,
  brokenReferences,
  compare,
  daysBetween,
  fingerprint,
  fingerprints,
  format,
  isMethodFile,
  methodBrokenReferences,
  methodFiles,
  readState,
  record,
  report,
} from "./review.mjs";

test("method files: CLAUDE.md and .claude/, without the record and local settings", () => {
  assert.ok(isMethodFile("CLAUDE.md"));
  assert.ok(isMethodFile(".claude/skills/method/SKILL.md"));
  assert.ok(isMethodFile(".claude/settings.json"));
  assert.ok(!isMethodFile(STATE_FILE));
  assert.ok(!isMethodFile(".claude/settings.local.json"));
  assert.ok(!isMethodFile("docs/authoring.md"));
  assert.ok(!isMethodFile("apps/CLAUDE.md"));
});

test("a fingerprint ignores line endings and sees any other change", () => {
  assert.equal(fingerprint("a\r\nb\n"), fingerprint("a\nb\n"));
  assert.notEqual(fingerprint("a\nb\n"), fingerprint("a\nc\n"));
  assert.match(fingerprint(""), /^[0-9a-f]{16}$/);
});

test("compare lists added, changed and removed files", () => {
  assert.deepEqual(
    compare({ a: "1", b: "2", c: "3" }, { a: "1", b: "9", d: "4" }),
    {
      added: ["d"],
      changed: ["b"],
      removed: ["c"],
    },
  );
});

test("days between two dates", () => {
  assert.equal(daysBetween("2026-12-06", "2026-12-06"), 0);
  assert.equal(daysBetween("2026-11-01", "2026-12-06"), 35);
});

const files = { "CLAUDE.md": "aa", ".claude/settings.json": "bb" };

test("never reviewed: due", () => {
  const r = report({ state: undefined, now: files, date: "2026-12-06" });
  assert.equal(r.due, true);
  assert.deepEqual(r.reasons, ["never reviewed"]);
  assert.match(format(r), /No method review recorded yet/);
  assert.match(format(r), /pnpm method:review --done/);
});

test("recent review and nothing changed: not due", () => {
  const r = report({
    state: { reviewed: "2026-12-01", files },
    now: files,
    date: "2026-12-06",
  });
  assert.equal(r.due, false);
  assert.equal(r.ageDays, 5);
  assert.match(format(r), /No review due/);
  assert.doesNotMatch(format(r), /--done/);
});

test("30 days is still fine, 31 is due", () => {
  const state = { reviewed: "2026-11-06", files };
  assert.equal(report({ state, now: files, date: "2026-12-06" }).due, false);
  const late = report({ state, now: files, date: "2026-12-07" });
  assert.equal(late.due, true);
  assert.match(late.reasons[0] ?? "", /31 days ago/);
});

test("a method file changed since the review: due, and listed", () => {
  const r = report({
    state: { reviewed: "2026-12-05", files },
    now: {
      ...files,
      "CLAUDE.md": "cc",
      ".claude/skills/method/SKILL.md": "dd",
    },
    date: "2026-12-06",
  });
  assert.equal(r.due, true);
  assert.deepEqual(r.reasons, ["2 method file(s) changed since"]);
  assert.deepEqual(r.changed, ["CLAUDE.md"]);
  assert.deepEqual(r.added, [".claude/skills/method/SKILL.md"]);
  const text = format(r);
  assert.match(text, /^Changed:\n {2}CLAUDE\.md$/m);
  assert.match(text, /^Added:\n {2}\.claude\/skills\/method\/SKILL\.md$/m);
});

const refs = (text, tasks = ["new", "translate:status", "translate:check"]) =>
  brokenReferences(text, {
    scripts: new Set(tasks),
    exists: (p) => ["docs/authoring.md", "apps/site"].includes(p),
  });

test("broken references: unknown tasks in code", () => {
  assert.deepEqual(
    refs("Run `pnpm new` then `pnpm run translate:status`."),
    [],
  );
  assert.deepEqual(refs("`pnpm translate:status|check`"), []);
  assert.deepEqual(refs("`pnpm translate:status|stamp`"), [
    "pnpm translate:stamp: no such task in package.json",
  ]);
  assert.deepEqual(refs("```bash\npnpm old:task --flag\n```"), [
    "pnpm old:task: no such task in package.json",
  ]);
});

test("broken references: prose, pnpm's own commands and families are left out", () => {
  assert.deepEqual(refs("pnpm workspaces and a pnpm command"), []);
  assert.deepEqual(refs("`pnpm ci`, `pnpm install`, `pnpm exec prettier`"), []);
  assert.deepEqual(
    refs("`pnpm translate:*` and `pnpm --filter @blog/site test`"),
    [],
  );
});

test("broken references: repo paths that do not exist", () => {
  assert.deepEqual(refs("See `docs/authoring.md`, `apps/site`."), []);
  assert.deepEqual(refs("See `docs/old.md`."), ["docs/old.md: no such path"]);
  assert.deepEqual(
    refs("`docs/formats/<format>.md`, `apps/**/*.ts`, `docs/...`, `.env`"),
    [],
  );
});

test("the method of this repo has no broken reference", () => {
  assert.deepEqual(methodBrokenReferences(), []);
});

test("the review record of this repo is readable", () => {
  const state = readState();
  if (!state) return;
  for (const [rel, hash] of Object.entries(state.files)) {
    assert.ok(isMethodFile(rel), `${rel} is a method file`);
    assert.match(hash, /^[0-9a-f]{16}$/);
  }
});

test("--done records the fingerprints, and the review is no longer due", () => {
  const dir = mkdtempSync(join(tmpdir(), "method-review-"));
  try {
    const git = (...args) =>
      execFileSync("git", args, { cwd: dir, stdio: "ignore" });
    git("init", "-q");
    mkdirSync(join(dir, ".claude/skills/a"), { recursive: true });
    writeFileSync(join(dir, "CLAUDE.md"), "# Rules\n");
    writeFileSync(join(dir, ".claude/skills/a/SKILL.md"), "# A\n");
    writeFileSync(join(dir, ".claude/settings.local.json"), "{}\n");
    writeFileSync(join(dir, ".gitignore"), ".claude/settings.local.json\n");
    git("add", "CLAUDE.md");
    assert.deepEqual(methodFiles(dir), [
      ".claude/skills/a/SKILL.md",
      "CLAUDE.md",
    ]);

    record(dir, "2026-12-06");
    const state = readState(dir);
    assert.equal(state?.reviewed, "2026-12-06");
    assert.deepEqual(Object.keys(state?.files ?? {}), methodFiles(dir));
    const again = report({ state, now: fingerprints(dir), date: "2026-12-06" });
    assert.equal(again.due, false, "the record itself is not a method change");

    writeFileSync(join(dir, "CLAUDE.md"), "# Rules\n\n- a new rule\n");
    const after = report({ state, now: fingerprints(dir), date: "2026-12-07" });
    assert.deepEqual(after.changed, ["CLAUDE.md"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the repo root is the one with CLAUDE.md", () => {
  assert.ok(methodFiles(ROOT).includes("CLAUDE.md"));
});
