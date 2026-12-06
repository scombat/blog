---
name: formats
description: Content formats of the blog (articles, notes, labs) and dossiers, from their contracts in docs/formats, and the procedure to add a new format. Use when choosing the format of a piece, filling its frontmatter, attaching it to a dossier, or when Steve wants a new kind of content.
---

# Formats

A format is a contract: what the piece is for, where it lives, how it is listed and
shown, its fields. The contracts are the source of truth and live in the repo; read the one
you need before answering, do not rely on memory:

| Format  | Contract                   | For                                                      |
| ------- | -------------------------- | -------------------------------------------------------- |
| article | `docs/formats/articles.md` | a complete piece on one subject                          |
| note    | `docs/formats/notes.md`    | a short piece: one finding, one trick, one link worth it |
| lab     | `docs/formats/labs.md`     | an episode of a hands-on series                          |
| dossier | `docs/formats/dossiers.md` | a thread that groups pieces of every format              |

Each contract ends with a **Fields** table, tested against the schemas of
`apps/site/src/schema.ts`. The writing syntax (code blocks, callouts, images, diagrams,
formulas) is in `docs/authoring.md`.

## Choosing a format

Propose a format with a reason, Steve decides. The length and the depth follow the
contract. A long subject is not a format: it is a dossier, whose episodes can be articles,
notes and labs.

## Filling the frontmatter

- `pnpm new <format> <slug>` writes a valid frontmatter: never start a file by hand.
- `dossier` and `episode` go together; `pnpm new ... --dossier <slug>` takes the next free
  episode.
- `tags`: reuse the existing tags before creating one; a new French tag needs its English
  tag in `packages/glossary/data/tags.yaml`.
- `highlight`: words of the title to highlight, chosen by Steve (no field, no highlight).
- `updated` and `changes` are set by `pnpm update:content`, never by hand.
- `draft: false` is never set automatically.
- English files: `translationOf` and `sourceHash` belong to the translation tools
  (`/translate`, `pnpm translate:*`).

## A new format

A new format starts with a conversation, and each step is Steve's decision:

1. **Contract**, defined together: purpose, folder, URL (French and English), list and page
   templates, feed, fields. Written as `docs/formats/<format>.md` like the others.
2. **Implementation**, in one PR: the collection and its schema
   (`apps/site/src/schema.ts`, `apps/site/src/content.config.ts`), the templates and pages
   in French and English, the feed, the e2e fixtures (`apps/site/tests/fixtures/content`),
   `pnpm new`, the translation tools, these skills and `docs/authoring.md`. The Fields table
   of the contract is checked against the schema by the site unit tests.
3. **First real piece** of the format, in a separate PR, through the writing flow (skill
   `content-workflow`).

A design change (new template, new component) goes through `docs/design.md` first, in a PR
approved by Steve.
