# Writing content

Content lives in `apps/site/src/content/<format>/<lang>/<slug>.md` (or `.mdx`).
The French and English versions share the same slug. Format contracts are in
[`docs/formats/`](formats/).

## Frontmatter

```yaml
title: Durcir un pipeline GitHub Actions
description: Épingler les actions par empreinte et réduire les permissions du jeton.
date: 2026-12-12
tags: [securite, github-actions] # kebab-case
highlight: Durcir # optional: words of the title to highlight
dossier: supply-chain-logicielle # optional, with episode
episode: 3
featured: false # optional: pins the piece in "À la une"
related: [canary-cloudflare-workers] # optional: "Voir aussi" (falls back to shared tags)
updated: 2027-01-03 # set by pnpm update:content
changes:
  - date: 2027-01-03
    note: Ajout de la section sur Renovate.
draft: true # never set to false automatically
```

## Code blocks

````md
```hcl title="infra/terraform/prod/main.tf" {2,4-5}

```

```bash
pnpm install
```

```console
$ docker pull nginx:latest
latest: Pulling from library/nginx
```

```diff lang=yaml title=".github/workflows/ci.yml"
-  - uses: actions/checkout@v6
+  - uses: actions/checkout@08eba0b # v6
```
````

- A title makes a file block (line numbers, file name). `nonum` removes the numbers.
- `bash`/`sh` without a title, and `console`, are terminal blocks. In a terminal block, lines
  starting with `$ ` are commands; the others are output, shown dimmed and never copied.
- `diff` takes the language of the code with `lang=…`.
- Every fence needs a language (`text` for plain text). An unknown language fails the build:
  add it to `apps/site/src/markdown/code-theme.mjs`.

## Callouts

Obsidian and GitHub syntax:

```md
> [!tip] Optional title
> Body, any Markdown.
```

Types: `note`, `tip`, `warning`, `danger`.

## Images, tables, quotes

- `![Alt text](./image.png "Caption")`. The alt text is mandatory (checked by `pnpm check:content`).
- Tables are zebra-striped. Wrap one in `<div class="grid">` … `</div>` (blank lines around
  the table) to add a grid.
- Quote attribution: a last paragraph starting with `— `.

```md
> Un pipeline est aussi sûr que la moins sûre de ses dépendances.
>
> — Une collègue avisée
```

## Diagrams and formulas

````md
```mermaid
flowchart LR
  accTitle: Déploiement progressif
  A[Build] --> B[Canary]:::key
```
````

- `accTitle:` is mandatory (accessible title, checked by `pnpm check:content`). `:::key` puts a step in
  the accent colour.
- Formulas: `$inline$` and `$$ display $$` (KaTeX). Display equations are numbered.

## Vocabulary

Terms, product spellings and tags follow the editorial glossary in
[`packages/glossary`](../packages/glossary/README.md): which term is written in French, which
English term is kept, how a product is spelled, which English tag matches a French tag. It is
data (`data/*.yaml`); a change to it goes through a PR like any other editorial decision.

## Content tools

Run from the repository root (`pnpm -w <task>` from a sub-folder). Claude uses the same
tasks.

| Task                                      | What it does                                                   |
| ----------------------------------------- | -------------------------------------------------------------- |
| `pnpm new <format> <slug>`                | Creates the branch `content/<slug>` and the French file, draft |
| `pnpm check:content [files...]`           | Checks the content (everything, or only the files given)       |
| `pnpm update:content <file> --note "..."` | Records an update of a published piece (`updated` + note)      |

### `pnpm new`

```bash
pnpm new articles durcir-un-pipeline-github-actions --title "Durcir un pipeline GitHub Actions"
pnpm new labs s1d1-boucle-de-rendu --dossier s1d1   # next free episode of the dossier
pnpm new dossiers supply-chain-logicielle
```

- `<format>` is a folder of `src/content`: `articles`, `labs`, `notes`, `dossiers`. The slug is
  kebab-case and becomes the URL.
- The file is valid against the schema from the start: `draft: true`, today's date, and
  `TODO(steve)` placeholders for what is not given (`--title`, `--description`).
- `--dossier <slug>` attaches the piece to an existing dossier; `--episode <n>` picks the
  position (default: the next free one).
- The branch starts from `main` (`--from <ref>` to change it). `--no-branch` only creates the
  file, on the current branch.

### `pnpm check:content`

The single content check: the pre-commit hook runs it on the staged content files, CI runs it
on the real content and on the test fixtures (`pnpm --filter @blog/site lint`).

Errors block the commit and CI:

- file location (`<format>/<fr|en>/<kebab-slug>.md`), YAML frontmatter, schema (the same
  schemas as the build, `apps/site/src/schema.ts`);
- image or `<img>` without alt text, code fence without a language, Mermaid diagram without
  `accTitle:`;
- French and English versions in different dossiers or episodes;
- internal links of the sources: unknown page or file, missing anchor, link from a published
  piece to a draft, unknown `dossier` or `related` slug;
- a `TODO(steve)` placeholder left in a published piece.

Warnings never block: heading structure (the title is the page's `h1`, so the body starts at
`##`, no skipped level, no final period) and internal links without their trailing slash.

With files, only those files are reported, but their links still resolve against all the
content.

### `pnpm update:content`

```bash
pnpm update:content apps/site/src/content/articles/fr/durcir-un-pipeline-github-actions.md \
  --note "Ajout de la section sur Renovate."
```

Sets `updated` to today (`--date YYYY-MM-DD` to change it) and appends the note to `changes`,
shown to readers as "mis à jour le" and in "Ce qui a changé". The rest of the frontmatter stays
as written; running it twice changes nothing. It refuses drafts (edit them freely) and dossiers.
Only the given file changes: the English version follows with the translation flow.

## Previewing

| Task                                    | What it does                                       |
| --------------------------------------- | -------------------------------------------------- |
| `pnpm --filter @blog/site dev`          | Local site with the real content, drafts included  |
| `pnpm --filter @blog/site dev:fixtures` | Local site with the test fixtures (every template) |
| `pnpm --filter @blog/site build:drafts` | Static build with drafts, in `dist-drafts/`        |
| `pnpm --filter @blog/site clean`        | Clears builds and the content cache                |

Astro caches rendered Markdown. After changing a Markdown plugin in `src/markdown/`, run
`clean` before building.
