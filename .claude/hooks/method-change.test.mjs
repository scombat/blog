import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ROOT } from "./lib.mjs";
import { main, onceStore } from "./method-change.mjs";

const memory = () => {
  let seen = false;
  return { seen: () => seen, mark: () => (seen = true) };
};
const edit = (file) => ({
  session_id: "s1",
  tool_name: "Edit",
  tool_input: { file_path: join(ROOT, file) },
});

test("a method file change makes the review due, once per session", () => {
  const store = memory();
  const out = main(edit(".claude/skills/formats/SKILL.md"), store);
  assert.equal(out?.hookSpecificOutput?.hookEventName, "PostToolUse");
  assert.match(
    out?.hookSpecificOutput?.additionalContext ?? "",
    /^\.claude\/skills\/formats\/SKILL\.md is part of the method/,
  );
  assert.match(
    out?.hookSpecificOutput?.additionalContext ?? "",
    /skill method/,
  );
  assert.equal(out?.decision, undefined, "never blocks");
  assert.equal(main(edit("CLAUDE.md"), store), undefined, "said once");
});

test("CLAUDE.md counts, other files and the review record do not", () => {
  assert.ok(main(edit("CLAUDE.md"), memory()));
  assert.equal(main(edit("docs/authoring.md"), memory()), undefined);
  assert.equal(main(edit(".claude/method-review.json"), memory()), undefined);
  assert.equal(main(edit(".claude/settings.local.json"), memory()), undefined);
  assert.equal(main({ tool_input: {} }, memory()), undefined);
  assert.equal(
    main({ tool_input: { file_path: "/etc/hosts" } }, memory()),
    undefined,
  );
});

test("the session store survives between hook runs", () => {
  const dir = mkdtempSync(join(tmpdir(), "method-hook-"));
  try {
    assert.equal(onceStore("a b", dir).seen(), false);
    onceStore("a b", dir).mark();
    assert.equal(onceStore("a b", dir).seen(), true);
    assert.equal(onceStore("other", dir).seen(), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("as a real hook: JSON in, JSON out", () => {
  const script = fileURLToPath(new URL("./method-change.mjs", import.meta.url));
  const input = JSON.stringify({
    ...edit("CLAUDE.md"),
    session_id: `test-${process.pid}-${Date.now()}`,
    hook_event_name: "PostToolUse",
  });
  const run = spawnSync("node", [script], { input, encoding: "utf8" });
  assert.equal(run.status, 0);
  const out = JSON.parse(run.stdout);
  assert.match(
    out.hookSpecificOutput.additionalContext,
    /CLAUDE\.md is part of the method/,
  );
});
