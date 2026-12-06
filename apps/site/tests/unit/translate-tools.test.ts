// Translation tools: pnpm translate:status, check, diff, sync, stamp.
// The logic itself is tested in packages/translate; these tests cover the pairing
// of the content, the severities and the commands.
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, test } from "vitest";
import { loadContent } from "../../scripts/content/lib.mjs";
import {
  context,
  evaluate,
  indexPairs,
  syncSource,
} from "../../scripts/translate/lib.mjs";
import { loadGlossary } from "@blog/glossary";

const fixtures = new URL("../fixtures/content", import.meta.url).pathname;
const cli = new URL("../../scripts/translate/cli.mjs", import.meta.url)
  .pathname;

function root(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "translate-"));
  for (const [rel, source] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), source);
  }
  return dir;
}

const piece = (fields: string, body = "Un texte en français.\n") =>
  `---\ntitle: Titre\ndescription: Résumé.\ndate: 2026-12-01\n${fields}\n---\n\n${body}`;
const english = (fields: string, body = "An English text.\n") =>
  `---\ntitle: Title\ndescription: Summary.\ndate: 2026-12-01\n${fields}\n---\n\n${body}`;

async function states(files: Record<string, string>) {
  const dir = root(files);
  const { results } = evaluate(await loadContent(dir), dir);
  return Object.fromEntries(
    results.map((r) => [
      (r.fr ?? r.en).rel,
      {
        state: r.state,
        errors: r.errors.map((f: { message: string }) => f.message),
        warnings: r.warnings.map((f: { message: string }) => f.message),
      },
    ]),
  );
}

describe("translation state", () => {
  test("the translated fixtures are up to date and consistent", async () => {
    const { results } = evaluate(await loadContent(fixtures), fixtures);
    const translated = results.filter((r) => r.en);
    expect(translated.map((r) => [r.fr?.slug, r.en?.slug, r.state])).toEqual([
      [
        "durcir-un-pipeline-github-actions",
        "hardening-a-github-actions-pipeline",
        "up-to-date",
      ],
      ["supply-chain-logicielle", "software-supply-chain", "up-to-date"],
    ]);
    for (const r of translated) {
      expect(r.errors).toEqual([]);
      expect(r.warnings).toEqual([]);
    }
  });

  test("missing or not stamped: a warning on a draft, an error once published", async () => {
    const by = await states({
      "notes/fr/brouillon.md": piece("draft: true"),
      "notes/fr/publie.md": piece("draft: false"),
      "notes/fr/en-cours.md": piece("draft: false"),
      "notes/en/in-progress.md": english(
        "translationOf: en-cours\ndraft: true",
      ),
    });
    expect(by["notes/fr/brouillon.md"]).toMatchObject({
      state: "missing",
      errors: [],
      warnings: [
        "no English version: pnpm translate:sync brouillon --slug <english-slug>",
      ],
    });
    expect(by["notes/fr/publie.md"]?.errors).toEqual([
      "no English version of a published piece: pnpm translate:sync publie --slug <english-slug>",
    ]);
    expect(by["notes/fr/en-cours.md"]).toMatchObject({
      state: "unstamped",
      errors: [
        "not stamped yet: once reviewed, pnpm translate:stamp in-progress",
      ],
      warnings: [
        "the French version is published, the English one is still a draft",
      ],
    });
  });

  test("stale when the French text changed after the stamp", async () => {
    const by = await states({
      "notes/fr/a.md": piece("draft: true"),
      "notes/en/a-en.md": english(
        "translationOf: a\nsourceHash: 0123456789abcdef\ndraft: true",
      ),
    });
    expect(by["notes/fr/a.md"]).toMatchObject({
      state: "stale",
      errors: [],
      warnings: [
        "the French version changed since the translation: pnpm translate:diff a-en shows what to retranslate",
      ],
    });
  });

  test("pairing problems are always errors", async () => {
    const by = await states({
      "notes/fr/a.md": piece("translationOf: x\ndraft: true"),
      "notes/en/one.md": english("translationOf: a\ndraft: true"),
      "notes/en/two.md": english("translationOf: a\ndraft: true"),
      "notes/en/lost.md": english("translationOf: absent\ndraft: true"),
      "notes/en/bare.md": english("draft: true"),
    });
    expect(by["notes/fr/a.md"]?.errors).toEqual([
      '"translationOf" belongs to the English version only',
    ]);
    expect(by["notes/en/two.md"]).toMatchObject({
      state: "orphan",
      errors: [
        '"translationOf": notes/en/one.md already translates notes/fr/a.md',
      ],
    });
    expect(by["notes/en/lost.md"]?.errors).toEqual([
      '"translationOf": no French piece notes/fr/absent.md',
    ]);
    expect(by["notes/en/bare.md"]?.errors).toEqual([
      '"translationOf" is missing: the slug of the French piece this file translates',
    ]);
  });

  test("internal links map to the English pages", async () => {
    const pieces = await loadContent(fixtures);
    const ctx = context(indexPairs(pieces), loadGlossary());
    expect(
      ctx.expectedLink("/articles/durcir-un-pipeline-github-actions/"),
    ).toBe("/en/articles/hardening-a-github-actions-pipeline/");
    expect(ctx.expectedLink("/dossiers/supply-chain-logicielle/")).toBe(
      "/en/series/software-supply-chain/",
    );
    // No English version yet: the English text keeps the French link.
    expect(ctx.expectedLink("/notes/piege-tags-docker-latest/")).toBe(
      "/notes/piege-tags-docker-latest/",
    );
    expect(ctx.expectedLink("/tags/securite/")).toBe("/en/tags/security/");
    expect(ctx.expectedLink("/tags/securite/rss.xml")).toBe(
      "/en/tags/security/rss.xml",
    );
    expect(ctx.expectedLink("/mentions-legales/")).toBe("/en/legal-notice/");
    expect(ctx.expectedLink("/dossiers/")).toBe("/en/series/");
    expect(ctx.expectedLink("/rss.xml")).toBe("/en/rss.xml");
    expect(ctx.expectedLink("/")).toBe("/en/");
    expect(ctx.expectedLink("/favicon.svg")).toBe("/favicon.svg");
  });
});

describe("translate:sync", () => {
  const files = {
    "dossiers/fr/d.md": piece("draft: false"),
    "dossiers/en/series.md": english("translationOf: d\ndraft: false"),
    "notes/fr/b.md": piece("draft: false"),
    "notes/en/b-en.md": english("translationOf: b\ndraft: false"),
    "notes/fr/c.md": piece("draft: false"),
    "notes/fr/a.md": piece(
      "updated: 2027-01-03\nchanges:\n  - date: 2027-01-03\n    note: Ajout.\ntags: [securite, rust]\ndossier: d\nepisode: 2\nfeatured: true\nrelated: [b, c]\ndraft: false",
      "## Section\n\nTexte.\n",
    ),
  };

  test("a new translation starts as a draft copy of the French file", async () => {
    const dir = root(files);
    const pieces = await loadContent(dir);
    const pairs = indexPairs(pieces);
    const ctx = context(pairs, loadGlossary());
    const fr = pairs.fr.find((p: { rel: string }) => p.rel === "notes/fr/a.md");
    expect(syncSource(fr, undefined, ctx)).toBe(
      `---
title: Titre
description: Résumé.
date: 2026-12-01
updated: 2027-01-03
changes:
  - date: 2027-01-03
    note: Ajout.
tags: [security, rust]
dossier: series
episode: 2
featured: true
related: [b-en]
translationOf: a
draft: true
---

## Section

Texte.
`,
    );
  });

  test("an existing translation gets the copied fields again, its text stays", async () => {
    const dir = root({
      ...files,
      "notes/en/a-en.md": english(
        "changes:\n  - date: 2020-01-01\n    note: Added.\ntags: [security]\ndossier: d\nepisode: 1\ntranslationOf: a\ndraft: true",
        "## Section\n\nText.\n",
      ),
    });
    const pieces = await loadContent(dir);
    const pairs = indexPairs(pieces);
    const ctx = context(pairs, loadGlossary());
    const fr = pairs.fr.find((p: { rel: string }) => p.rel === "notes/fr/a.md");
    const en = pairs.enOf.get(fr);
    const out = syncSource(fr, en.source, ctx);
    expect(out).toContain("note: Added.");
    expect(out).toContain("date: 2027-01-03");
    expect(out).toContain("title: Title");
    expect(out).toContain("dossier: series\nepisode: 2");
    expect(out).toContain("related: [b-en]");
    expect(out).toContain("draft: true");
    expect(out).toContain("Text.");
  });

  test("refuses a dossier or a tag that has no English version", async () => {
    const dir = root({
      "dossiers/fr/d.md": piece("draft: true"),
      "notes/fr/a.md": piece("dossier: d\nepisode: 1\ndraft: true"),
      "notes/fr/t.md": piece("tags: [inconnu]\ndraft: true"),
    });
    const pieces = await loadContent(dir);
    const pairs = indexPairs(pieces);
    const ctx = context(pairs, loadGlossary());
    const find = (rel: string) =>
      pairs.fr.find((p: { rel: string }) => p.rel === rel);
    expect(() => syncSource(find("notes/fr/a.md"), undefined, ctx)).toThrow(
      /dossier "d" has no English version: translate the dossier first/,
    );
    expect(() => syncSource(find("notes/fr/t.md"), undefined, ctx)).toThrow(
      /no English tag in the glossary for: inconnu/,
    );
  });
});

// Each command is a Node process that loads the glossary: give them time.
describe("the commands", { timeout: 60_000 }, () => {
  const run = (dir: string, ...args: string[]) =>
    execFileSync("node", [cli, ...args, "--root", dir], {
      cwd: dir,
      encoding: "utf8",
      stdio: "pipe",
      env: { ...process.env, INIT_CWD: dir },
    });
  const fails = (dir: string, ...args: string[]) => {
    try {
      run(dir, ...args);
    } catch (error) {
      const e = error as { stdout: string; stderr: string };
      return `${e.stdout}${e.stderr}`;
    }
    throw new Error(`expected "${args.join(" ")}" to fail`);
  };

  test("sync, translate, stamp, then check; a French change makes it stale", () => {
    const dir = root({
      "notes/fr/a.md": piece(
        "tags: [securite]\ndraft: false",
        "## Pourquoi\n\nLancer `pnpm ci` avant de pousser.\n",
      ),
    });
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: dir, encoding: "utf8" });
    git("init", "-q", "-b", "main");
    git("config", "user.email", "test@example.com");
    git("config", "user.name", "Test");
    git("config", "commit.gpgsign", "false");

    expect(fails(dir, "check")).toMatch(
      /no English version of a published piece/,
    );
    expect(fails(dir, "sync", "a")).toMatch(/--slug <kebab-case-slug>/);
    expect(run(dir, "sync", "a", "--slug", "why")).toMatch(/created from/);
    const enFile = join(dir, "notes/en/why.md");
    expect(readFileSync(enFile, "utf8")).toContain("tags: [security]");

    // Still the French text: refused.
    expect(fails(dir, "stamp", "why")).toMatch(/still the French text/);

    writeFileSync(
      enFile,
      readFileSync(enFile, "utf8")
        .replace("title: Titre", "title: Title")
        .replace("description: Résumé.", "description: Summary.")
        .replace("## Pourquoi", "## Why")
        .replace(
          "Lancer `pnpm ci` avant de pousser.",
          "Run `pnpm ci` before pushing.",
        ),
    );
    expect(run(dir, "stamp", "why")).toMatch(/stamped against notes\/fr\/a.md/);
    expect(readFileSync(enFile, "utf8")).toMatch(/sourceHash: [0-9a-f]{16}/);
    expect(run(dir, "status")).toMatch(/notes\/a → why \(draft\): up to date/);
    expect(run(dir, "check")).toMatch(/0 error\(s\)/);
    expect(run(dir, "stamp", "why")).toMatch(/already stamped/);

    git("add", "-A");
    git("commit", "-q", "-m", "translated");
    const frFile = join(dir, "notes/fr/a.md");
    writeFileSync(
      frFile,
      readFileSync(frFile, "utf8").replace(
        "avant de pousser.",
        "avant de pousser.\n\nPuis relire la CI.",
      ),
    );
    expect(fails(dir, "check", frFile)).toMatch(
      /changed since the translation: pnpm translate:diff why/,
    );
    const diff = run(dir, "diff", "why");
    expect(diff).toMatch(/stamped against [0-9a-f]{7}/);
    expect(diff).toMatch(/^\+Puis relire la CI\.$/m);
  });

  test("a typo fix in French: stamp again without retranslating", () => {
    const dir = root({
      "notes/fr/a.md": piece("draft: false", "Un texte en francais.\n"),
      "notes/en/a-en.md": english("translationOf: a\ndraft: false"),
    });
    run(dir, "stamp", "a");
    writeFileSync(join(dir, "notes/fr/a.md"), piece("draft: false"));
    expect(fails(dir, "check")).toMatch(/changed since the translation/);
    run(dir, "stamp", "a-en");
    expect(run(dir, "check")).toMatch(/0 error\(s\)/);
  });

  test("every command takes the same names, and an unknown name fails", () => {
    const dir = root({
      "notes/fr/a.md": piece("draft: false"),
      "notes/en/a-en.md": english("translationOf: a\ndraft: false"),
    });
    // <format>/<slug>, as translate:status prints it.
    expect(run(dir, "stamp", "notes/a")).toMatch(/stamped against/);
    const names = [
      "a",
      "a-en",
      "notes/a",
      "notes/fr/a.md",
      join(dir, "notes/en/a-en.md"),
    ];
    for (const name of names) {
      expect(run(dir, "status", name)).toMatch(/notes\/a → a-en: up to date/);
      expect(run(dir, "check", name)).toMatch(/1 piece\(s\): 0 error\(s\)/);
      expect(run(dir, "stamp", name)).toMatch(/already stamped/);
    }
    // A check never passes because it checked nothing.
    for (const command of ["status", "check", "diff", "stamp"]) {
      expect(fails(dir, command, "notes/nope")).toMatch(
        /no piece named "notes\/nope"/,
      );
    }
    expect(fails(dir, "check", "../elsewhere.md")).toMatch(/no such file/);
    // A deleted content file staged in a commit: nothing to check.
    expect(run(dir, "check", "notes/fr/deleted.md")).toMatch(/0 piece\(s\)/);
  });
});
