import assert from "node:assert/strict";
import { posix } from "node:path";
import { test } from "node:test";
import { compareCopiedFields, compareStructure } from "../src/index.mjs";

const ctx = {
  enSlug: (collection, slug) =>
    ({ "dossiers/d": "s", "articles/a": "a-en" })[`${collection}/${slug}`],
  enRelated: (slug) => ({ a: "a-en" })[slug],
  expectedLink: (path) =>
    ({ "/articles/a/": "/en/articles/a-en/" })[path] ?? path,
  resolve: (piece, url) => posix.join(piece.dir, url),
  englishTags: (tags) => ({
    tags: tags.map((t) => ({ securite: "security" })[t] ?? t),
    unknown: tags.filter((t) => t === "inconnu"),
  }),
};

const frBody = `Un texte avec \`pnpm ci\`, [un lien](/articles/a/#pourquoi) et [la doc](https://example.com/fr/).

## Pourquoi

> [!note]
> Une note.

\`\`\`bash title="install.sh"
# Installer
pnpm install
\`\`\`

\`\`\`mermaid
flowchart LR
  accTitle: Déploiement
\`\`\`

![Schéma](./schema.svg)
`;
const enBody = `A text with \`pnpm ci\`, [a link](/en/articles/a-en/#why) and [the docs](https://example.com/en/).

## Why

> [!note]
> A note.

\`\`\`bash title="install.sh"
# Install
pnpm install
\`\`\`

\`\`\`mermaid
flowchart LR
  accTitle: Deployment
\`\`\`

![Diagram](../fr/schema.svg)
`;

const fr = (data = {}, body = frBody) => ({
  collection: "articles",
  dir: "articles/fr",
  bodyLine: 1,
  data: { title: "Titre", description: "Résumé.", tags: ["securite"], ...data },
  body,
});
const en = (data = {}, body = enBody) => ({
  collection: "articles",
  dir: "articles/en",
  bodyLine: 1,
  data: {
    title: "Title",
    description: "Summary.",
    tags: ["security"],
    ...data,
  },
  body,
});

test("a faithful translation passes", () => {
  const r = compareStructure(fr(), en(), ctx);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
});

test("each structural difference is an error", () => {
  const cases = [
    [enBody.replace("pnpm install", "npm install"), /code block 1 differs/],
    [
      enBody.replace("`pnpm ci`", "pnpm ci"),
      /inline code: 1 in French, 0 in English/,
    ],
    [enBody.replace("## Why", "### Why"), /heading level h3/],
    [enBody.replace("[!note]", "[!tip]"), /callouts/],
    [
      enBody.replace("(/en/articles/a-en/#why)", "(/articles/a/)"),
      /internal link missing in English: \/en\/articles\/a-en\//,
    ],
    [
      enBody.replace("![Diagram](../fr/schema.svg)", ""),
      /image missing in English: articles\/fr\/schema.svg/,
    ],
    [enBody.replace("```mermaid", "```text"), /code block 2 is "text"/],
    [frBody, /still the French text/],
  ];
  for (const [body, error] of cases) {
    const r = compareStructure(fr(), en({}, body), ctx);
    assert.match(r.errors.join("\n"), error, String(error));
  }
});

test("a changed inline code is a warning: it may be a translated label", () => {
  const r = compareStructure(
    fr(),
    en({}, enBody.replace("`pnpm ci`", "`feline`")),
    ctx,
  );
  assert.deepEqual(r.errors, []);
  assert.match(
    r.warnings.join("\n"),
    /inline code missing or changed in English: `pnpm ci`/,
  );
  assert.match(
    r.warnings.join("\n"),
    /inline code not in the French version: `feline`/,
  );
});

test("tags follow the glossary, list fields keep their length", () => {
  assert.match(
    compareStructure(fr(), en({ tags: ["securite"] }), ctx).errors.join("\n"),
    /"tags" must be the English tags/,
  );
  assert.match(
    compareStructure(fr({ tags: ["inconnu"] }), en(), ctx).errors.join("\n"),
    /tag "inconnu" has no English tag/,
  );
  assert.match(
    compareStructure(
      fr({ changes: [{ date: "2027-01-01", note: "Ajout." }] }),
      en(),
      ctx,
    ).errors.join("\n"),
    /"changes": 1 entries in French, 0 in English/,
  );
});

test("a missing paragraph is a warning", () => {
  const r = compareStructure(
    fr({}, `${frBody}\nUn paragraphe de plus.\n`),
    en(),
    ctx,
  );
  assert.deepEqual(r.errors, []);
  assert.match(r.warnings.join("\n"), /paragraphs: 3 in French, 2 in English/);
});

test("copied fields come from the French version, slugs through their translation", () => {
  const french = fr({
    date: "2026-12-12",
    featured: true,
    dossier: "d",
    episode: 2,
    related: ["a", "untranslated"],
    draft: false,
  });
  const ok = compareCopiedFields(
    french,
    en({
      date: "2026-12-12",
      featured: true,
      dossier: "s",
      episode: 2,
      related: ["a-en"],
      draft: false,
    }),
    ctx,
  );
  assert.deepEqual(ok.errors, []);
  const ko = compareCopiedFields(
    french,
    en({ date: "2026-12-13", dossier: "d", episode: 2, related: [] }),
    ctx,
  );
  assert.deepEqual(ko.errors, [
    '"date" must be copied from the French version: "2026-12-12", found "2026-12-13"',
    '"featured" must be copied from the French version: true, found false',
    '"dossier" must be copied from the French version: "s", found "d"',
    '"related" must be copied from the French version: ["a-en"], found []',
  ]);
});

test("a dossier without translation, an English version published alone", () => {
  const r = compareCopiedFields(
    fr({ dossier: "untranslated", episode: 1, draft: true }),
    en({ dossier: "untranslated", episode: 1, draft: false }),
    ctx,
  );
  assert.deepEqual(r.errors, [
    'dossier "untranslated" has no English version: translate the dossier first',
    "the English version is published while the French version is a draft",
  ]);
});
