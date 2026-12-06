// Structure of the Claude layer (decision 9 of the writing method): the skills and
// commands have the expected shape, every path and task they name exists, and every
// hook is wired in settings.json and tested. The behaviour of each skill is tried on a
// reference text and noted in its PR; no LLM evaluation runs here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKILLS = join(ROOT, ".claude/skills");
const HOOKS = join(ROOT, ".claude/hooks");

/** Model-invoked skills (knowledge) and commands Steve launches. */
const KNOWLEDGE = ["content-workflow", "editorial-line", "formats", "method"];
const COMMANDS = ["review-content", "translate"];

/** Frontmatter keys Claude Code reads (code.claude.com/docs/en/skills). */
const KEYS = new Set([
  "name",
  "description",
  "when_to_use",
  "argument-hint",
  "arguments",
  "disable-model-invocation",
  "user-invocable",
  "allowed-tools",
  "disallowed-tools",
  "model",
  "effort",
  "context",
  "agent",
  "background",
  "paths",
]);

/** Flat `key: value` frontmatter (the only shape the skills use) and the body. */
export function parseSkill(source) {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(source);
  if (!m) throw new Error("no frontmatter");
  const data = {};
  for (const line of (m[1] ?? "").split("\n")) {
    const kv = /^([a-z][a-z-_]*):\s*(.*)$/.exec(line);
    if (!kv) throw new Error(`not a flat "key: value" line: ${line}`);
    let value = kv[2] ?? "";
    if (/^".*"$/.test(value)) value = JSON.parse(value);
    else if (/^'.*'$/.test(value))
      value = value.slice(1, -1).replaceAll("''", "'");
    data[kv[1] ?? ""] = value;
  }
  return { data, body: m[2] ?? "" };
}

const skills = readdirSync(SKILLS, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();
const read = (name) => readFileSync(join(SKILLS, name, "SKILL.md"), "utf8");
const scripts = Object.keys(
  JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).scripts,
);

test("the skills are the ones of the inventory", () => {
  assert.deepEqual(skills, [...KNOWLEDGE, ...COMMANDS].sort());
});

for (const name of skills) {
  const dir = join(SKILLS, name);
  const source = read(name);
  const { data, body } = parseSkill(source);
  const files = readdirSync(dir).filter((f) => f.endsWith(".md"));
  const texts = files.map((f) => readFileSync(join(dir, f), "utf8"));

  test(`${name}: frontmatter`, () => {
    for (const key of Object.keys(data))
      assert.ok(KEYS.has(key), `unknown key ${key}`);
    assert.equal(data.name, name, "name is the folder name");
    assert.match(name, /^[a-z]+(-[a-z]+)*$/);
    assert.ok(
      data.description && data.description.length > 40,
      "a real description",
    );
    assert.doesNotMatch(
      data.description,
      /[<>]/,
      "no angle brackets in the description",
    );
    const listed = `${data.description} ${data.when_to_use ?? ""}`;
    assert.ok(
      listed.length <= 1536,
      "description + when_to_use fit the listing",
    );
    assert.ok(source.split("\n").length < 500, "SKILL.md under 500 lines");
    assert.ok(body.trim().startsWith("# "), "the body starts with a title");
  });

  test(`${name}: who launches it`, () => {
    if (COMMANDS.includes(name)) {
      assert.equal(
        data["disable-model-invocation"],
        "true",
        "Steve launches it",
      );
      assert.ok(data["argument-hint"], "an argument hint");
      assert.match(body, /\$ARGUMENTS/, "uses its arguments");
    } else {
      assert.equal(data["disable-model-invocation"], undefined);
      assert.equal(data.context, undefined, "knowledge loads in the session");
    }
  });

  test(`${name}: every repo path it names exists`, () => {
    for (const text of texts) {
      for (const [, path] of text.matchAll(
        /`((?:docs|apps|packages|scripts|\.claude)\/[^`\s]*)`/g,
      )) {
        if (/[<*]|\.\.\./.test(path ?? "")) continue;
        assert.ok(existsSync(join(ROOT, path ?? "")), `${path} exists`);
      }
      for (const [, link] of text.matchAll(/\]\(([^)#\s]+\.md)\)/g)) {
        assert.ok(existsSync(join(dir, link ?? "")), `${link} exists`);
      }
    }
  });

  test(`${name}: every pnpm task it names exists`, () => {
    for (const text of texts) {
      for (const [, task] of text.matchAll(
        /\bpnpm (?:run )?([a-z][a-z0-9:-]*)/g,
      )) {
        if (["exec", "install"].includes(task ?? "")) continue;
        if (task?.endsWith(":")) continue; // a family: pnpm translate:*
        assert.ok(scripts.includes(task ?? ""), `pnpm ${task} is a root task`);
      }
    }
  });
}

test("review-content: a cold reading that never edits", () => {
  const { data, body } = parseSkill(read("review-content"));
  assert.equal(data.context, "fork", "separate context (decision 8)");
  assert.equal(
    data.background,
    "false",
    "the report comes back in the same turn",
  );
  for (const tool of ["Edit", "Write"]) {
    assert.ok(data["disallowed-tools"]?.split(/[\s,]+/).includes(tool));
  }
  const axes = [...body.matchAll(/^(\d+)\. \*\*/gm)].map((m) => Number(m[1]));
  assert.deepEqual(
    axes,
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    "the ten axes of decision 8",
  );
  assert.match(body, /Say what was not verified/);
  assert.match(body, /## Non vérifié/);
});

test("translate: Steve reads everything before the stamp", () => {
  const { body } = parseSkill(read("translate"));
  assert.match(body, /whole English text/);
  const read7 = body.indexOf("## 7.");
  assert.ok(
    read7 > body.indexOf("## 6."),
    "the stamp comes after Steve's reading",
  );
  assert.ok(
    body.indexOf("pnpm translate:stamp") > read7,
    "translate:stamp only appears in the last step",
  );
});

const settings = JSON.parse(
  readFileSync(join(ROOT, ".claude/settings.json"), "utf8"),
);
const commands = Object.entries(settings.hooks).flatMap(([event, groups]) =>
  groups.flatMap((g) =>
    g.hooks.map((h) => ({ event, matcher: g.matcher, command: h.command })),
  ),
);

test("every hook command runs an existing script", () => {
  for (const { command } of commands) {
    const m = /"\$CLAUDE_PROJECT_DIR"\/(\S+)/.exec(command);
    assert.ok(m, `${command} names a repo script`);
    assert.ok(existsSync(join(ROOT, m[1] ?? "")), `${m[1]} exists`);
  }
});

test("every hook script is wired and tested", () => {
  const hooks = readdirSync(HOOKS).filter(
    (f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs") && f !== "lib.mjs",
  );
  for (const hook of hooks) {
    assert.ok(
      commands.some((c) => c.command.includes(`.claude/hooks/${hook}`)),
      `${hook} is in settings.json`,
    );
    assert.ok(
      existsSync(join(HOOKS, hook.replace(/\.mjs$/, ".test.mjs"))),
      `${hook} has a test`,
    );
  }
});

test("the session start shows the context and the method review", () => {
  const start = commands.find((c) => c.event === "SessionStart");
  assert.ok(start, "a session start hook");
  const script = readFileSync(join(ROOT, "scripts/session-start.sh"), "utf8");
  assert.match(script, /scripts\/session\/context\.mjs/);
  assert.ok(scripts.includes("session:context"), "pnpm session:context");
  assert.ok(scripts.includes("method:review"), "pnpm method:review");
});

test("the writing hooks listen to the right events", () => {
  const find = (event, script) =>
    commands.find((c) => c.event === event && c.command.includes(script));
  const draft = find("PreToolUse", "guard-draft.mjs");
  for (const tool of ["Edit", "Write", "MultiEdit", "Bash"]) {
    assert.ok(
      draft?.matcher?.split("|").includes(tool),
      `guard-draft sees ${tool}`,
    );
  }
  const check = find("PostToolUse", "check-content.mjs");
  for (const tool of ["Edit", "Write", "MultiEdit"]) {
    assert.ok(
      check?.matcher?.split("|").includes(tool),
      `check-content sees ${tool}`,
    );
  }
  assert.ok(find("Stop", "turn-reminder.mjs"), "end-of-turn reminder");
  const method = find("PostToolUse", "method-change.mjs");
  for (const tool of ["Edit", "Write", "MultiEdit"]) {
    assert.ok(
      method?.matcher?.split("|").includes(tool),
      `method-change sees ${tool}`,
    );
  }
  assert.ok(find("PreToolUse", "guard-bash.mjs"), "command guard");
});
