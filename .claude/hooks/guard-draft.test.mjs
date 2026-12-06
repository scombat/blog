import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { contentAfter, decide, isDraft } from "./guard-draft.mjs";
import { ROOT } from "./lib.mjs";

const file = join(ROOT, "apps/site/src/content/articles/fr/exemple.md");
const draft = "---\ntitle: Titre\ndraft: true\n---\n\nTexte.\n";
const published = draft.replace("draft: true", "draft: false");
const noField = "---\ntitle: Titre\n---\n\nTexte.\n";

const edit = (tool_input, extra = {}) => ({
  tool_name: "Edit",
  permission_mode: "default",
  tool_input: { file_path: file, ...tool_input },
  ...extra,
});
const decision = (out) => out?.hookSpecificOutput?.permissionDecision;

test("isDraft follows the schema default", () => {
  assert.equal(isDraft(draft), true);
  assert.equal(isDraft(published), false);
  assert.equal(isDraft(noField), true, "no field: draft (default true)");
  assert.equal(isDraft("---\ndraft: 'false' # ready\n---\n"), false);
  assert.equal(isDraft("Texte sans frontmatter, draft: false.\n"), true);
  assert.equal(
    isDraft("---\ntitle: x\n---\n\ndraft: false\n"),
    true,
    "body ignored",
  );
  assert.equal(isDraft(undefined), true, "a new file");
});

test("contentAfter applies Edit, MultiEdit and Write", () => {
  assert.equal(
    contentAfter("Edit", { old_string: "true", new_string: "false" }, draft),
    published,
  );
  assert.equal(
    contentAfter(
      "MultiEdit",
      {
        edits: [
          { old_string: "Titre", new_string: "Autre" },
          { old_string: "draft: true", new_string: "draft: false" },
        ],
      },
      draft,
    ),
    published.replace("Titre", "Autre"),
  );
  assert.equal(contentAfter("Write", { content: "x" }, draft), "x");
  assert.equal(
    contentAfter(
      "Edit",
      { old_string: "a", new_string: "b", replace_all: true },
      "aXa",
    ),
    "bXb",
  );
});

test("asks Steve when an edit publishes a draft", () => {
  const out = decide(
    edit({ old_string: "draft: true", new_string: "draft: false" }),
    () => draft,
  );
  assert.equal(decision(out), "ask");
  assert.match(
    out.hookSpecificOutput.permissionDecisionReason,
    /Steve's decision/,
  );
  assert.match(
    out.hookSpecificOutput.permissionDecisionReason,
    /articles\/fr\/exemple\.md/,
  );
});

test("asks for a draft without the field turned published", () => {
  const out = decide(
    edit({
      old_string: "title: Titre\n",
      new_string: "title: Titre\ndraft: false\n",
    }),
    () => noField,
  );
  assert.equal(decision(out), "ask");
});

test("asks for a Write that creates or rewrites a published piece", () => {
  const write = (content) => ({
    tool_name: "Write",
    permission_mode: "acceptEdits",
    tool_input: { file_path: file, content },
  });
  assert.equal(decision(decide(write(published), () => draft)), "ask");
});

test("lets through everything that does not publish", () => {
  const cases = [
    [edit({ old_string: "Texte.", new_string: "Autre texte." }), draft],
    [edit({ old_string: "Texte.", new_string: "Autre texte." }), published],
    [
      edit({ old_string: "draft: false", new_string: "draft: true" }),
      published,
    ],
    [
      {
        ...edit({ old_string: "draft: true", new_string: "draft: false" }),
        tool_input: {
          file_path: join(
            ROOT,
            "apps/site/tests/fixtures/content/notes/fr/x.md",
          ),
          old_string: "draft: true",
          new_string: "draft: false",
        },
      },
      draft,
    ],
    [
      {
        tool_name: "Edit",
        tool_input: {
          file_path: join(ROOT, "docs/authoring.md"),
          old_string: "x",
          new_string: "draft: false",
        },
      },
      "x",
    ],
    [{ tool_name: "Read", tool_input: { file_path: file } }, draft],
  ];
  for (const [input, before] of cases) {
    assert.equal(
      decide(input, () => before),
      undefined,
      JSON.stringify(input),
    );
  }
});

test("refuses instead of asking where no prompt can be shown", () => {
  for (const mode of ["bypassPermissions", "dontAsk"]) {
    const out = decide(
      edit(
        { old_string: "draft: true", new_string: "draft: false" },
        { permission_mode: mode },
      ),
      () => draft,
    );
    assert.equal(decision(out), "deny");
    assert.match(out.hookSpecificOutput.permissionDecisionReason, /ask Steve/);
  }
});

test("shell commands that write draft: false ask too", () => {
  const bash = (command) => ({
    tool_name: "Bash",
    permission_mode: "default",
    tool_input: { command },
  });
  for (const command of [
    "sed -i 's/draft: true/draft: false/' apps/site/src/content/notes/fr/x.md",
    `python3 -c "print('draft:false')" > x.md`,
    "perl -pi -e 's/^draft: .*/draft: False/' x.md",
    "grep -l 'draft: true' a.md | xargs sed -i 's/draft: true/draft: false/'",
  ]) {
    assert.equal(decision(decide(bash(command))), "ask", command);
  }
  for (const command of [
    "grep -rl 'draft: false' apps/site/src/content",
    "rg 'draft: false' apps/site",
    "git log -S 'draft: false'",
    "pnpm check:content",
  ]) {
    assert.equal(decide(bash(command)), undefined, command);
  }
});
