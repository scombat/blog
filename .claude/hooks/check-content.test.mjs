import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  evaluate,
  findings,
  main,
  stateStore,
  translationState,
} from "./check-content.mjs";

const file = "apps/site/src/content/articles/fr/exemple.md";
const ok = { status: 0, output: "" };
const clean = {
  content: {
    status: 0,
    output: "1 piece(s) checked: 0 error(s), 0 warning(s).",
  },
  spelling: {
    status: 0,
    output: "CSpell: Files checked: 1, Issues found: 0 in 0 files.",
  },
  style: {
    status: 0,
    output: "✔ 0 errors, 0 warnings and 0 suggestions in 1 file.",
  },
  translation: {
    status: 0,
    output:
      "articles/exemple (draft): missing\n1 piece(s): 0 error(s), 1 warning(s).",
  },
};

test("findings drop summaries and the pnpm echo", () => {
  assert.deepEqual(
    findings(
      "$ node x.mjs\nfile: error: a\n\n1 piece(s) checked: 1 error(s), 0 warning(s).\n ✖ 1 error, 0 warnings and 0 suggestions in 1 file.",
    ),
    ["file: error: a"],
  );
});

test("translationState reads the state line of translate:status", () => {
  assert.equal(translationState(clean.translation.output), "missing");
  assert.equal(
    translationState("articles/a (draft) → b (draft): not stamped\n"),
    "not stamped",
  );
  assert.equal(
    translationState("0 piece(s): 0 error(s), 0 warning(s)."),
    undefined,
  );
});

test("content errors block, with the file prefix removed", () => {
  const { output } = evaluate(
    file,
    {
      ...clean,
      content: {
        status: 1,
        output: `${file}: error: line 3: image without alt text\n\n1 piece(s) checked: 1 error(s), 0 warning(s).`,
      },
    },
    "missing",
  );
  assert.equal(output.decision, "block");
  assert.match(output.reason, /found errors to fix now/);
  assert.match(output.reason, /^error: line 3: image without alt text$/m);
});

test("spelling, style and content warnings come back as context", () => {
  const { output } = evaluate(
    file,
    {
      ...clean,
      content: {
        status: 0,
        output: `${file}: warning: line 9: heading level skipped\n1 piece(s) checked: 0 error(s), 1 warning(s).`,
      },
      spelling: {
        status: 1,
        output: `${file}:4:2 - Unknown word (kubernetess)`,
      },
      style: {
        status: 0,
        output: ` ${file}\n 12:5  warning  Préférer une date.  House.TempsFlou\n\n✖ 0 errors, 1 warning and 0 suggestions in 1 file.`,
      },
    },
    "missing",
  );
  assert.equal(output.decision, undefined);
  const text = output.hookSpecificOutput.additionalContext;
  assert.equal(output.hookSpecificOutput.hookEventName, "PostToolUse");
  assert.match(text, /warning: line 9: heading level skipped/);
  assert.match(text, /Spelling[\s\S]*4:2 - Unknown word \(kubernetess\)/);
  assert.match(text, /House style[\s\S]*House\.TempsFlou/);
  assert.doesNotMatch(text, /Translation of this piece/);
});

test("the translation state is said once, then only when it changes", () => {
  const first = evaluate(file, clean, undefined);
  assert.match(
    first.output.hookSpecificOutput.additionalContext,
    /Translation of this piece: missing/,
  );
  assert.equal(first.state, "missing");
  assert.equal(
    evaluate(file, clean, "missing").output,
    undefined,
    "nothing new",
  );
  const stale = {
    ...clean,
    translation: {
      status: 0,
      output: `articles/exemple → example: stale\n${file.replace("/fr/", "/en/").replace("exemple", "example")}: warning: the French version changed since the translation: pnpm translate:diff example shows what to retranslate`,
    },
  };
  const changed = evaluate(file, stale, "up to date");
  const text = changed.output.hookSpecificOutput.additionalContext;
  assert.match(text, /Translation of this piece: stale/);
  assert.doesNotMatch(
    text,
    /^Translation:$/m,
    "the state finding is not repeated",
  );
});

test("other translation findings are reported", () => {
  const { output } = evaluate(
    file,
    {
      ...clean,
      translation: {
        status: 1,
        output: `articles/exemple → example: up to date\napps/site/src/content/articles/en/example.md: error: date differs from the French version`,
      },
    },
    "up to date",
  );
  assert.match(output.hookSpecificOutput.additionalContext, /date differs/);
});

test("main ignores files that are not real content", () => {
  const run = () => assert.fail("no task for this file");
  for (const path of [
    "docs/authoring.md",
    "apps/site/tests/fixtures/content/notes/fr/x.md",
    "apps/site/src/content/LICENSE.md",
    "/etc/passwd",
  ]) {
    assert.equal(
      main({ session_id: "t", tool_input: { file_path: path } }, run),
      undefined,
    );
  }
});

test("main runs the four repo tasks on the file", () => {
  const calls = [];
  const run = (task, args) => {
    calls.push([task, ...args]);
    return task === "translate:status" ? clean.translation : ok;
  };
  main(
    {
      session_id: `test-${process.pid}-${Date.now()}`,
      tool_input: { file_path: file },
    },
    run,
  );
  assert.deepEqual(calls, [
    ["check:content", file],
    ["check:spelling", file],
    ["check:style", file],
    ["translate:status", file],
  ]);
});

test("the state store keeps one map per session", () => {
  const dir = mkdtempSync(join(tmpdir(), "hooks-"));
  const a = stateStore("a/b", dir);
  const b = stateStore("other", dir);
  assert.equal(a.get(file), undefined);
  a.set(file, "stale");
  assert.equal(a.get(file), "stale");
  assert.equal(b.get(file), undefined);
});
