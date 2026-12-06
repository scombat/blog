// pnpm content:status: where the writing work stands (branches, changed content,
// checks, translation, drafts). Read by the skill content-workflow and the end-of-turn
// hook of Claude Code (.claude/hooks/turn-reminder.mjs).
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, test } from "vitest";
import { loadContent } from "../../scripts/content/lib.mjs";
import {
  changedContentFiles,
  contentBranches,
  describePieces,
  formatStatus,
  gitIn,
  mainRef,
  problemsOf,
} from "../../scripts/content/status.mjs";

const CONTENT = "apps/site/src/content";

const piece = (fields: string, body = "Texte.\n") =>
  `---\ntitle: Titre\ndescription: Résumé.\ndate: 2026-12-01\n${fields}\n---\n\n${body}`;

/** A git repo in a temp dir with a main branch holding `files`. */
function repo(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "status-"));
  const run = (...args: string[]) =>
    execFileSync("git", args, { cwd: dir, encoding: "utf8" });
  run("init", "-q", "-b", "main");
  run("config", "user.email", "test@example.com");
  run("config", "user.name", "Test");
  run("config", "commit.gpgsign", "false");
  write(dir, { "README.md": "x\n", ...files });
  run("add", "-A");
  run("commit", "-q", "-m", "main");
  return { dir, run, git: gitIn(dir) };
}

function write(dir: string, files: Record<string, string>) {
  for (const [rel, source] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), source);
  }
}

describe("changed content", () => {
  test("committed, modified and untracked content since main", () => {
    const { dir, run, git } = repo({
      [`${CONTENT}/notes/fr/ancienne.md`]: piece("draft: false"),
      [`${CONTENT}/notes/fr/intacte.md`]: piece("draft: false"),
    });
    run("checkout", "-q", "-b", "content/nouvelle");
    write(dir, { [`${CONTENT}/notes/fr/nouvelle.md`]: piece("draft: true") });
    run("add", "-A");
    run("commit", "-q", "-m", "new");
    write(dir, {
      [`${CONTENT}/notes/fr/ancienne.md`]: piece("draft: false", "Modifié.\n"),
      [`${CONTENT}/notes/en/new-one.md`]: piece("translationOf: nouvelle"),
      [`${CONTENT}/notes/fr/image.png`]: "png",
      "docs/x.md": "doc\n",
    });
    expect(mainRef(git)).toBe("main");
    expect(changedContentFiles(git, "main")).toEqual([
      `${CONTENT}/notes/en/new-one.md`,
      `${CONTENT}/notes/fr/ancienne.md`,
      `${CONTENT}/notes/fr/nouvelle.md`,
    ]);
  });

  test("without main, only the uncommitted changes", () => {
    const { dir, git } = repo({
      [`${CONTENT}/notes/fr/a.md`]: piece("draft: true"),
    });
    write(dir, {
      [`${CONTENT}/notes/fr/a.md`]: piece("draft: true", "Autre.\n"),
    });
    expect(changedContentFiles(git, undefined)).toEqual([
      `${CONTENT}/notes/fr/a.md`,
    ]);
  });

  test("content branches not merged into main", () => {
    const { dir, run, git } = repo({});
    run("branch", "content/fusionnee");
    run("checkout", "-q", "-b", "content/en-cours");
    write(dir, { "a.txt": "a\n" });
    run("add", "-A");
    run("commit", "-q", "-m", "wip");
    run("checkout", "-q", "main");
    run("branch", "feat/autre");
    const branches = contentBranches(git, "main");
    expect(branches.map((b) => b.name)).toEqual(["content/en-cours"]);
    expect(branches[0]).toMatchObject({ local: true, remote: false });
    expect(branches[0]?.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("state of the changed pieces", () => {
  async function describeFiles(
    files: Record<string, string>,
    changed: string[],
    writing = {},
  ) {
    const dir = mkdtempSync(join(tmpdir(), "status-content-"));
    write(dir, files);
    const pieces = await loadContent(dir);
    return describePieces(
      pieces,
      changed.map((f) => join(dir, f)),
      dir,
      writing,
      dir,
    );
  }

  test("a French draft without translation", async () => {
    const [p] = await describeFiles({ "notes/fr/a.md": piece("draft: true") }, [
      "notes/fr/a.md",
    ]);
    expect(p).toMatchObject({
      rel: "notes/fr/a.md",
      draft: true,
      title: "Titre",
      translation: { state: "missing" },
    });
    expect(p?.problems).toEqual(["translation: missing"]);
  });

  test("check errors, writing findings and translation errors", async () => {
    const [p] = await describeFiles(
      {
        "notes/fr/a.md": piece("draft: false", "![](./x.png)\n"),
      },
      ["notes/fr/a.md"],
      { spelling: { "notes/fr/a.md": 2 }, style: { "notes/fr/a.md": 1 } },
    );
    expect(p?.check.errors.join("\n")).toMatch(/image without alt text/);
    expect(p?.problems).toEqual([
      `check:content: ${p?.check.errors.length} error(s)`,
      "translation: missing",
      "spelling: 2 finding(s)",
      "style: 1 error(s)",
    ]);
  });

  test("an English file reports its own translation errors, not the state", async () => {
    const pieces = await describeFiles(
      {
        "notes/fr/a.md": piece("draft: true"),
        "notes/en/a-en.md": piece("draft: true\ntranslationOf: a").replace(
          "2026-12-01",
          "2026-12-02",
        ),
      },
      ["notes/en/a-en.md"],
    );
    const [en] = pieces;
    expect(en?.translation.state).toBe("unstamped");
    expect(
      en?.problems.some((m: string) => m.startsWith("translation: not")),
    ).toBe(false);
    expect(en?.problems.join()).toMatch(/translation: \d+ error/);
  });

  test("a translated, stamped piece has nothing left", () => {
    expect(
      problemsOf({
        locale: "fr",
        check: { errors: [], warnings: 2 },
        translation: { state: "up-to-date", errors: [], warnings: 0 },
        spelling: 0,
        style: null,
      }),
    ).toEqual([]);
  });
});

test("formatStatus: the human report", () => {
  const text = formatStatus({
    branch: "content/a",
    main: "origin/main",
    branches: [
      { name: "content/a", local: true, remote: true, date: "2026-12-06" },
    ],
    changed: [
      {
        rel: "notes/fr/a.md",
        draft: true,
        title: "Titre",
        problems: ["translation: missing"],
      },
      {
        rel: "notes/en/b.md",
        locale: "en",
        draft: false,
        title: "B",
        translation: { state: "up-to-date" },
        problems: [],
      },
      {
        rel: "notes/en/c.md",
        locale: "en",
        draft: true,
        translation: { state: "unstamped" },
        problems: [],
      },
    ],
    writing: { spelling: "run", style: "not run" },
    drafts: ["notes/fr/a.md"],
  });
  expect(text).toContain("Branch: content/a (compared with origin/main)");
  expect(text).toContain("content/a (local, origin, 2026-12-06)");
  expect(text).toContain(
    'notes/fr/a.md (draft) "Titre"\n    - translation: missing',
  );
  expect(text).toContain(
    'notes/en/b.md "B"\n    - checks pass, translation up to date',
  );
  expect(text).toContain(
    "notes/en/c.md (draft)\n    - checks pass; translation not stamped",
  );
  expect(text).toContain("(style not run: the tool is not installed)");
  expect(text).toContain("Drafts (1): notes/fr/a.md");
});
