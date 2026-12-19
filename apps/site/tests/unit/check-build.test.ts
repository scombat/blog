// pnpm check:build: every published piece has its page in the build.
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { expect, test } from "vitest";
import {
  expectedPages,
  missingPages,
} from "../../scripts/content/check-build.mjs";
import { loadContent } from "../../scripts/content/lib.mjs";

/** A temp dir filled from a map of relative path → source. */
function tree(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "check-build-"));
  for (const [rel, source] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), source);
  }
  return dir;
}

const piece = (fields: string) =>
  `---\ntitle: Titre\ndescription: Résumé.\ndate: 2026-12-01\n${fields}\n---\n\nTexte.\n`;

const content = () =>
  loadContent(
    tree({
      "articles/fr/publie.md": piece("draft: false"),
      "articles/fr/brouillon.md": piece("draft: true"),
      "articles/en/published.md": piece("translationOf: publie\ndraft: false"),
      "labs/fr/mesure.md": piece("draft: false"),
    }),
  );

test("a published piece is expected at its public path, a draft is not", async () => {
  const paths = expectedPages(await content()).map((p) => p.path);
  expect(paths.sort()).toEqual([
    "/articles/publie/",
    "/en/articles/published/",
    "/labs/mesure/",
  ]);
});

test("a complete build has no missing page", async () => {
  const dist = tree({
    "articles/publie/index.html": "",
    "en/articles/published/index.html": "",
    "labs/mesure/index.html": "",
  });
  expect(missingPages(await content(), dist)).toEqual([]);
});

// Incident of 2026-12-19: a CI build dropped the labs collection and one article,
// and the deployment published it.
test("a build that lost a collection and an article names each missing page", async () => {
  const dist = tree({ "en/articles/published/index.html": "" });
  const missing = missingPages(await content(), dist);
  expect(missing.map((m) => m.rel).sort()).toEqual([
    "articles/fr/publie.md",
    "labs/fr/mesure.md",
  ]);
});

test("the fixtures content has a page to expect for each published piece", async () => {
  const fixtures = new URL("../fixtures/content", import.meta.url).pathname;
  const expected = expectedPages(await loadContent(fixtures));
  expect(expected.length).toBeGreaterThan(0);
  for (const { path } of expected) expect(path).toMatch(/^\/.+\/$/);
});
