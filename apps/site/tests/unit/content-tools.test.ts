// Content tools: pnpm check:content, pnpm new, pnpm update:content.
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  checkHeadings,
  checkPieces,
  headingIds,
  parseBody,
} from "../../scripts/content/check.mjs";
import { loadContent, parseFrontmatter } from "../../scripts/content/lib.mjs";
import {
  nextEpisode,
  plan,
  renderTemplate,
} from "../../scripts/content/new.mjs";
import { applyUpdate } from "../../scripts/content/update.mjs";

const fixtures = new URL("../fixtures/content", import.meta.url).pathname;
const scripts = new URL("../../scripts/content/", import.meta.url).pathname;

/** A content root in a temp dir, from a map of relative path → source. */
function root(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "content-"));
  for (const [rel, source] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), source);
  }
  return dir;
}

const piece = (fields: string, body = "Texte.\n") =>
  `---\ntitle: Titre\ndescription: Résumé.\ndate: 2026-12-01\n${fields}\n---\n\n${body}`;

async function check(files: Record<string, string>, only?: string) {
  const dir = root(files);
  const pieces = await loadContent(dir);
  const targets = only ? pieces.filter((p) => p.rel === only) : pieces;
  return checkPieces(pieces, targets).map((r) => ({
    rel: r.piece.rel,
    errors: r.errors,
    warnings: r.warnings,
  }));
}

describe("check:content", () => {
  test("the fixtures pass", async () => {
    const pieces = await loadContent(fixtures);
    expect(pieces.length).toBeGreaterThan(10);
    for (const r of checkPieces(pieces)) expect(r.errors).toEqual([]);
  });

  test("validates the frontmatter with the build schema", async () => {
    const [r] = await check({
      "notes/fr/x.md": "---\ntitle: x\ntags: [Pas-Kebab]\n---\n",
    });
    expect(r?.errors.join("\n")).toMatch(/schema: description/);
    expect(r?.errors.join("\n")).toMatch(/tags are kebab-case/);
  });

  test("rejects files outside <format>/<lang>/<kebab-slug>.md", async () => {
    const results = await check({
      "posts/fr/x.md": piece("draft: true"),
      "notes/de/x.md": piece("draft: true"),
      "notes/fr/Pas_Un_Slug.md": piece("draft: true"),
    });
    const all = results.flatMap((r) => r.errors).join("\n");
    expect(all).toMatch(/unknown format folder "posts"/);
    expect(all).toMatch(/unknown language folder "de"/);
    expect(all).toMatch(/not a kebab-case slug/);
  });

  test("internal links resolve against the real content, drafts included", async () => {
    const results = await check(
      {
        "notes/fr/source.md": piece(
          "draft: false",
          [
            "## Une section",
            "",
            "[ok](/articles/cible/#epingler-par-empreinte), [page](/articles/), [tag](/tags/securite/),",
            "[ici](#une-section), [rss](/rss.xml), [favicon](/favicon.svg), [legal](/mentions-legales/),",
            "[cassé](/articles/absent/), [ancre](/articles/cible/#absente), [brouillon](/notes/brouillon/),",
            "[source](./autre.md), [image](./absente.png), [sans slash](/articles/cible)",
            "",
            "```text",
            "[dans du code](/ignore/)",
            "```",
          ].join("\n"),
        ),
        "articles/fr/cible.md": piece(
          "tags: [securite]\ndraft: false",
          "## Épingler par empreinte\n",
        ),
        "notes/fr/brouillon.md": piece("draft: true"),
      },
      "notes/fr/source.md",
    );
    const errors = results[0]?.errors ?? [];
    expect(errors).toHaveLength(5);
    expect(errors.join("\n")).toMatch(
      /broken internal link: \/articles\/absent\//,
    );
    expect(errors.join("\n")).toMatch(
      /no heading with the anchor \/articles\/cible\/#absente/,
    );
    expect(errors.join("\n")).toMatch(
      /link to a draft \(notes\/fr\/brouillon.md\)/,
    );
    expect(errors.join("\n")).toMatch(/link to a source file "\.\/autre\.md"/);
    expect(errors.join("\n")).toMatch(/file not found: \.\/absente\.png/);
    expect(results[0]?.warnings).toEqual([
      "line 13: internal link without its trailing slash: /articles/cible/",
    ]);
  });

  test("a draft may link to a draft", async () => {
    const results = await check({
      "notes/fr/a.md": piece("draft: true", "[b](/notes/b/)\n"),
      "notes/fr/b.md": piece("draft: true"),
    });
    for (const r of results) expect(r.errors).toEqual([]);
  });

  test("dossier and related", async () => {
    const results = await check({
      "notes/fr/a.md": piece(
        "dossier: absent\nepisode: 1\nrelated: [b, inconnu]\ndraft: true",
      ),
      "notes/fr/b.md": piece("dossier: d\nepisode: 1\ndraft: false"),
      "dossiers/fr/d.md": piece("draft: true"),
    });
    const by = Object.fromEntries(results.map((r) => [r.rel, r.errors]));
    expect(by["notes/fr/a.md"]).toEqual([
      'dossier "absent" not found (dossiers/fr/absent.md)',
      'related: "inconnu" not found in fr',
    ]);
    expect(by["notes/fr/b.md"]).toEqual([
      'dossier "d" is a draft: a published piece needs a published dossier',
    ]);
  });

  test("TODO(steve) blocks a published piece only", async () => {
    const results = await check({
      "notes/fr/a.md": piece("draft: true", "TODO(steve)\n"),
      "notes/fr/b.md": piece("draft: false", "TODO(steve)\n"),
    });
    expect(results[0]?.errors).toEqual([]);
    expect(results[1]?.errors).toEqual([
      "TODO(steve) placeholder left in a published piece",
    ]);
  });

  test("heading structure is a warning, with file line numbers", async () => {
    const body = "# Titre\n\n## Bien\n\n#### Saut.\n\n## Fin...\n";
    expect(checkHeadings(parseBody(body), 6)).toEqual([
      "line 6: level-1 heading in the body (the title is already the page's h1: use ##)",
      "line 10: heading level skipped (h2 then h4)",
      "line 10: heading ends with a period",
    ]);
    const [r] = await check({ "notes/fr/a.md": piece("draft: false", body) });
    expect(r?.errors).toEqual([]);
    expect(r?.warnings).toHaveLength(3);
  });

  test("anchor ids follow the site's heading plugin", () => {
    const ids = headingIds(
      parseBody(
        "## Épingler `par` empreinte\n\n### Épingler par empreinte\n\n#### Non\n",
      ),
    );
    expect([...ids]).toEqual([
      "epingler-par-empreinte",
      "epingler-par-empreinte-1",
    ]);
  });

  // Four node processes: more than the default 5 seconds on a busy CI runner.
  test(
    "the CLI fails on errors and passes on warnings",
    { timeout: 60_000 },
    () => {
      const dir = root({
        "notes/fr/ok.md": piece("draft: false", "#### Saut\n"),
        "notes/fr/ko.md": piece("draft: false", "[x](/nulle-part/)\n"),
      });
      const run = (...files: string[]) =>
        execFileSync(
          "node",
          [join(scripts, "check.mjs"), "--root", dir, ...files],
          {
            encoding: "utf8",
            stdio: "pipe",
          },
        );
      expect(run(join(dir, "notes/fr/ok.md"))).toMatch(
        /0 error\(s\), 1 warning/,
      );
      expect(() => run()).toThrow(/broken internal link/);
      // A check never passes because it checked nothing: a slug is not a file.
      expect(() => run(join(dir, "ok"))).toThrow(/no such file/);
      // A deleted content file staged in a commit: nothing to check.
      expect(run(join(dir, "notes/fr/deleted.md"))).toMatch(
        /0 piece\(s\) checked/,
      );
    },
  );
});

describe("pnpm new", () => {
  test("templates pass the schema, as drafts", async () => {
    for (const collection of ["articles", "labs", "notes", "dossiers"]) {
      const source = renderTemplate(collection, { date: "2026-12-06" });
      const dir = root({ [`${collection}/fr/x.md`]: source });
      const [p] = await loadContent(dir);
      expect(p?.problems).toEqual([]);
      expect(parseFrontmatter(source).data?.draft).toBe(true);
    }
  });

  test("keeps titles with YAML-sensitive characters", () => {
    const source = renderTemplate("notes", {
      title: "Durcir : « la » CI #1",
      date: "2026-12-06",
    });
    expect(parseFrontmatter(source).data?.title).toBe("Durcir : « la » CI #1");
  });

  test("attaches to a dossier with the next free episode", async () => {
    const dir = root({
      "dossiers/fr/d.md": piece("draft: true"),
      "labs/fr/e1.md": piece("dossier: d\nepisode: 1"),
      "labs/fr/e2.md": piece("dossier: d\nepisode: 2"),
    });
    const pieces = await loadContent(dir);
    expect(nextEpisode(pieces, "d")).toBe(3);
    expect(plan(pieces, dir, "labs", "e3", { dossier: "d" })).toMatchObject({
      dossier: "d",
      episode: 3,
    });
    expect(() =>
      plan(pieces, dir, "labs", "e3", { dossier: "d", episode: 2 }),
    ).toThrow(/episode 2 of "d" is already labs\/fr\/e2.md/);
    expect(() =>
      plan(pieces, dir, "labs", "e3", { dossier: "absent" }),
    ).toThrow(/dossier "absent" not found/);
    expect(() => plan(pieces, dir, "dossiers", "e3", { dossier: "d" })).toThrow(
      /cannot belong to a dossier/,
    );
  });

  test("refuses unknown formats, bad slugs and existing pieces", async () => {
    const dir = root({ "notes/en/pris.md": piece("draft: true") });
    const pieces = await loadContent(dir);
    expect(() => plan(pieces, dir, "note", "x", {})).toThrow(
      /did you mean "notes"/,
    );
    expect(() => plan(pieces, dir, "notes", "Pas_Un_Slug", {})).toThrow(
      /kebab-case/,
    );
    expect(() => plan(pieces, dir, "notes", "pris", {})).toThrow(
      /already exists/,
    );
  });

  test("creates the branch content/<slug> and the file", () => {
    const repo = mkdtempSync(join(tmpdir(), "repo-"));
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: "pipe" });
    git("init", "--quiet", "--initial-branch=main");
    git(
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@t",
      "commit",
      "--quiet",
      "--allow-empty",
      "-m",
      "init",
    );
    const content = join(repo, "content");
    const run = () =>
      execFileSync(
        "node",
        [
          join(scripts, "new.mjs"),
          "notes",
          "ma-note",
          "--root",
          content,
          "--title",
          "Ma note",
        ],
        {
          cwd: repo,
          encoding: "utf8",
          stdio: "pipe",
          env: { ...process.env, INIT_CWD: repo },
        },
      );
    expect(run()).toMatch(/Branch content\/ma-note created from main/);
    expect(git("branch", "--show-current").trim()).toBe("content/ma-note");
    const source = readFileSync(join(content, "notes/fr/ma-note.md"), "utf8");
    expect(source).toMatch(/^title: Ma note$/m);
    expect(source).toMatch(/^draft: true$/m);
    expect(run).toThrow(/already exists/);
  });
});

describe("pnpm update:content", () => {
  const published = piece(
    [
      "updated: 2027-01-03",
      "changes:",
      "  - date: 2027-01-03",
      "    note: Première note.",
      "tags: [securite, ci-cd] # kept as written",
      "draft: false",
    ].join("\n"),
  );

  test("sets updated, appends the note, keeps the rest as written", () => {
    const out = applyUpdate(published, "articles", {
      date: "2027-02-01",
      note: "Ajout : Renovate.",
    });
    expect(out).toBe(
      published
        .replace("updated: 2027-01-03", "updated: 2027-02-01")
        .replace(
          "    note: Première note.\n",
          '    note: Première note.\n  - date: 2027-02-01\n    note: "Ajout : Renovate."\n',
        ),
    );
  });

  test("is idempotent", () => {
    const once = applyUpdate(published, "notes", {
      date: "2027-02-01",
      note: "Note.",
    });
    expect(
      applyUpdate(once, "notes", { date: "2027-02-01", note: "Note." }),
    ).toBe(once);
  });

  test("creates changes on a first update, before draft", () => {
    const out = applyUpdate(piece("draft: false"), "labs", {
      date: "2027-02-01",
      note: "Note.",
    });
    expect(out).toMatch(
      /updated: 2027-02-01\nchanges:\n {2}- date: 2027-02-01\n {4}note: Note\.\ndraft: false\n---/,
    );
  });

  test("refuses drafts, dossiers, empty notes and dates in the past", () => {
    const opts = { date: "2027-02-01", note: "Note." };
    expect(() => applyUpdate(piece("draft: true"), "notes", opts)).toThrow(
      /draft/,
    );
    expect(() => applyUpdate(published, "dossiers", opts)).toThrow(
      /no update notes/,
    );
    expect(() =>
      applyUpdate(published, "notes", { ...opts, note: " " }),
    ).toThrow(/--note/);
    expect(() =>
      applyUpdate(published, "notes", { ...opts, date: "2027-01-02" }),
    ).toThrow(/older than the last one/);
    expect(() =>
      applyUpdate(published, "notes", { ...opts, date: "2026-11-30" }),
    ).toThrow(/older than the publication/);
    expect(() =>
      applyUpdate(published, "notes", { ...opts, date: "02/01/2027" }),
    ).toThrow(/YYYY-MM-DD/);
  });
});
