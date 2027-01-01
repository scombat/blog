# @blog/translate

The checkable part of the French → English translation of the blog: what a translation
covers, how to tell that it is up to date, and what it must keep from its French version. Pure
functions, tested here, used by the `pnpm translate:*` tasks
(`apps/site/scripts/translate/`, documented in [`docs/authoring.md`](../../docs/authoring.md#translating)).
The translation itself is not done here.

## Modules

| Module                | Content                                                                       |
| --------------------- | ----------------------------------------------------------------------------- |
| `src/fields.mjs`      | Translated, copied and slug fields of each kind of content (entry, dossier)   |
| `src/hash.mjs`        | `sourceHash`: fingerprint of the translatable part of a French piece          |
| `src/structure.mjs`   | Structure of a Markdown body; code blocks without their comments              |
| `src/compare.mjs`     | Copied fields and structure of a translation against its French version       |
| `src/glossary.mjs`    | English tags, and the glossary terms a translation must carry over (warnings) |
| `src/history.mjs`     | The stamped French version in the git history, and the diff since             |
| `src/frontmatter.mjs` | Frontmatter edits that keep the YAML as written                               |

## The source hash

`sourceHash(collection, data, body)` hashes, with SHA-256 (first 16 hex digits), the JSON of
the translatable view of a French piece:

- entries (articles, labs, notes): `title`, `description`, `highlight`, `tags`, the notes of
  `changes`;
- dossiers: `title`, `description`, `highlight`, `tags`, `planned`;
- the body, with LF line endings, no trailing spaces and at most one blank line in a row.

Copied fields (dates, `episode`, `featured`, `dossier`, `related`, `status`...) and `draft`
stay outside: changing them never makes a translation stale. Changing what the hash covers
(this list or the normalization) makes every translation stale at once: do it in a PR that
stamps them all again.

## Structure

`compareStructure(fr, en, ctx)` returns errors when the translation differs in:

- headings (count and levels), callouts (types, in order), footnotes, tables, display
  formulas;
- code blocks: count, language, and content outside comments (`#`, `//`, `--`, `/* */`,
  `<!-- -->` by language; a `diff lang=…` block uses the inner language). Mermaid and math
  blocks are prose: only their count is compared;
- inline code: the number of spans (a changed span is a warning: commands, identifiers and
  paths are never translated, a label can be);
- images (the same files, whatever the relative path and the alt text);
- internal links: each French link must have its English counterpart (`ctx.expectedLink`);
- `tags` (the English tags of the glossary), `highlight` (present in both or neither), the
  length of `changes` or `planned`;
- an English body or title and description still identical to the French ones.

A different number of paragraphs and different code block options are warnings.

`compareCopiedFields(fr, en, ctx)` returns the value every copied field must take, and an error
for each one that differs, for a dossier without English version, and for an English version
published while the French one is a draft.

## Glossary

`glossaryRules(glossary)` turns `@blog/glossary` into correspondences: an imposed French term
(`terminology.yaml`, except `reference` entries and contextual terms) must reach the English
text as its English term; a kept English term stays; a product or standard name keeps its
spelling. `glossaryWarnings(frProse, enProse, rules)` reports those missing from the English
prose (code excluded). They are warnings: a missing word may be a rephrasing.

## Tests

`pnpm --filter @blog/translate test` (also run by the pre-commit hook and CI).
