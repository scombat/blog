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
updated: 2027-01-03 # set by the update flow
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

- `![Alt text](./image.png "Caption")`. The alt text is mandatory (checked by `pnpm lint`).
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

- `accTitle:` is mandatory (accessible title, checked by `pnpm lint`). `:::key` puts a step in
  the accent colour.
- Formulas: `$inline$` and `$$ display $$` (KaTeX). Display equations are numbered.

## Vocabulary

Terms, product spellings and tags follow the editorial glossary in
[`packages/glossary`](../packages/glossary/README.md): which term is written in French, which
English term is kept, how a product is spelled, which English tag matches a French tag. It is
data (`data/*.yaml`); a change to it goes through a PR like any other editorial decision.

## Previewing

| Task                                    | What it does                                       |
| --------------------------------------- | -------------------------------------------------- |
| `pnpm --filter @blog/site dev`          | Local site with the real content, drafts included  |
| `pnpm --filter @blog/site dev:fixtures` | Local site with the test fixtures (every template) |
| `pnpm --filter @blog/site build:drafts` | Static build with drafts, in `dist-drafts/`        |
| `pnpm --filter @blog/site clean`        | Clears builds and the content cache                |

Astro caches rendered Markdown. After changing a Markdown plugin in `src/markdown/`, run
`clean` before building.
