import { test } from "node:test";
import assert from "node:assert/strict";
import { main, reminder } from "./turn-reminder.mjs";

const piece = (rel, problems, draft = true) => ({ rel, draft, problems });

test("no changed content, or nothing left: no reminder", () => {
  assert.equal(reminder({ changed: [] }), undefined);
  assert.equal(reminder({ changed: [piece("notes/fr/a.md", [])] }), undefined);
  assert.equal(reminder(undefined), undefined);
});

test("lists the pieces that still need work", () => {
  const text = reminder({
    changed: [
      piece("notes/fr/a.md", [
        "check:content: 2 error(s)",
        "translation: missing",
      ]),
      piece("notes/fr/b.md", []),
      piece("articles/fr/c.md", ["translation: stale"], false),
    ],
  });
  assert.match(
    text,
    /^- notes\/fr\/a\.md \(draft\): check:content: 2 error\(s\); translation: missing$/m,
  );
  assert.match(text, /^- articles\/fr\/c\.md: translation: stale$/m);
  assert.doesNotMatch(text, /b\.md/);
  assert.match(text, /pnpm content:status/);
});

test("main shows the reminder to Steve without keeping Claude working", () => {
  const status = {
    changed: [piece("notes/fr/a.md", ["translation: missing"])],
  };
  const calls = [];
  const out = main({ stop_hook_active: false }, (task, args) => {
    calls.push([task, ...args]);
    return {
      status: 0,
      output: `$ node status.mjs\n${JSON.stringify(status)}`,
    };
  });
  assert.deepEqual(calls, [["content:status", "--changed", "--json"]]);
  assert.match(out.systemMessage, /notes\/fr\/a\.md/);
  assert.equal(out.decision, undefined, "never blocks the stop");
  assert.equal(out.hookSpecificOutput, undefined, "never continues the turn");
});

test("main stays silent when already continuing or when the task fails", () => {
  assert.equal(
    main({ stop_hook_active: true }, () => assert.fail("not run")),
    undefined,
  );
  assert.equal(
    main({}, () => ({ status: 1, output: "error" })),
    undefined,
  );
  assert.equal(
    main({}, () => ({ status: 0, output: "not json" })),
    undefined,
  );
});
