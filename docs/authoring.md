# Writing content

Content lives in `apps/site/src/content/<format>/<lang>/<slug>.md` (or `.mdx`).
French is the source language. The English version has its own English slug and names the
French piece in `translationOf` (see [Translating](#translating)). Format contracts are in
[`docs/formats/`](formats/).

## Frontmatter

```yaml
title: Durcir un pipeline GitHub Actions
description: Épingler les actions par empreinte et réduire les permissions du jeton.
date: 2026-12-12
tags: [securite, github-actions] # kebab-case
highlight: Durcir # optional: words of the title to highlight
seoTitle: Durcir GitHub Actions # optional: shorter title for search results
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

`date` and `updated` are also what search engines read: the `<lastmod>` of the
sitemap, the `article:published_time` / `article:modified_time` tags and the
`BlogPosting` structured data of the page (`apps/site/src/lib/seo.ts`,
`apps/site/src/integrations/sitemap-lastmod.mjs`). A dossier is dated by its latest
episode.

The sitemap also names the translation of each page. It repeats the
`<link rel="alternate" hreflang>` the page declares (`fr`, `en` and `x-default`, the
French page), read from the built HTML
(`apps/site/src/integrations/sitemap-alternates.mjs`): a page without a visible
translation names only itself.

The two home pages carry a `WebSite` structured data with the name of the site and its
author (`webSite` in `apps/site/src/lib/seo.ts`); a dossier carries a `CollectionPage`.

Every page but the legal notice also has a Markdown version, built next to it as `index.md`
and served to a client that asks for `Accept: text/markdown` (assistants, command-line
readers): `curl -H 'Accept: text/markdown' https://stevecombat.fr/articles/<slug>/`. A piece
gives its title, description, author, dates, tags and page address, then its text as written;
an image becomes its alternative text and its caption, since its relative path leads nowhere
there. The frontmatter is not exposed and a draft has no Markdown version in production
(`apps/site/src/lib/markdown-pages.ts`, `apps/site/src/pages/[...path]/index.md.ts`).

`/llms.txt` and `/en/llms.txt` ([llmstxt.org](https://llmstxt.org)) tell an assistant what the
site holds: the name of the site, its description, then the dossiers, articles, labs and notes
of that language, newest first, each link opening the Markdown version of the page. They are
built from the content (`llms` in `apps/site/src/lib/feeds.ts`): nothing to write, and a draft
is not listed.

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

## Timeline

A quote marked `[!timeline]` becomes the "git log" timeline (`docs/design.md`). The text after the
marker is the command shown on top (optional).

```md
> [!timeline] git log --reverse vllm
>
> - juin 2023 · Naissance de vLLM (UC Berkeley)
>   Lancement public par le Sky Computing Lab de l'UC Berkeley.
>   [blog](https://vllm.ai/blog/2023-06-20-vllm)
> - `o` juil. 2024 · Linux Foundation
>   Le projet rejoint la fondation.
```

- One list item per milestone, in order. First line: `date · title`, with an optional reference
  in parentheses at the end, shown in the accent colour. Short dates (`sept. 2023`) fit the
  column.
- Next lines: the text of the milestone, any Markdown. A last line made only of links becomes the
  link line: the link text is the chip, the URL is shown next to it.
- `` `o` `` at the start marks a secondary milestone (grey `o` instead of the violet `*`).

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
| `pnpm content:status [--changed]`         | Where the work stands: branches, changed content, drafts       |
| `pnpm check:build`                        | Checks that every published piece has its page in the build    |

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
Only the given file changes: the English version follows with the translation flow (the note
is translatable, so the English version becomes stale until it is translated and stamped).

### `pnpm content:status`

Where the writing work stands, at any time: the current branch, the `content/*` branches not
merged into `main`, the content changed on this branch (since the merge base with
`origin/main`, committed or not) with the state of its checks and translation, and the drafts.

```text
Branch: content/durcir-un-pipeline-github-actions (compared with origin/main)
Content branches not merged: content/durcir-un-pipeline-github-actions (local, origin, 2026-12-06)
Changed on this branch (1):
  articles/fr/durcir-un-pipeline-github-actions.md (draft) "Durcir un pipeline GitHub Actions"
    - translation: missing
Drafts (1): articles/fr/durcir-un-pipeline-github-actions.md
```

On the changed content it runs `check:content`, the translation state, spelling and the house
style rules at level error: what the commit would block, plus a translation still to do. It
never fails: it reports. `--changed` shows only the changed content; `--json` gives the same
data to the Claude Code hooks.

## Translating

Every French piece gets an English translation. The checkable part lives in
[`packages/translate`](../packages/translate/README.md) and in these tasks, which run without
Claude; the translation itself is written by hand or by Claude, then read in full by Steve.

| Task                                        | What it does                                                         |
| ------------------------------------------- | -------------------------------------------------------------------- |
| `pnpm translate:status [pieces...]`         | State of the English version of each piece                           |
| `pnpm translate:check [pieces...]`          | The same as a check: pre-commit hook and CI, fails on errors         |
| `pnpm translate:sync <piece> --slug <slug>` | Creates the English file as a draft copy of the French one           |
| `pnpm translate:sync <piece>`               | Copies the copied fields from the French file again                  |
| `pnpm translate:diff <piece>`               | What changed in French since the translation was stamped             |
| `pnpm translate:stamp <piece>`              | Syncs, checks the structure, records that the English matches French |

`<piece>` is a French or English file, a slug (French or English), or `<format>/<slug>` as
`translate:status` prints it (`notes/hello-world`). A name that matches no piece is an error in
every command, `translate:check` and `check:content` included: a check never passes because it
checked nothing.

### The English file

```yaml
title: Hardening a GitHub Actions pipeline
description: Pin actions by digest and reduce token permissions.
date: 2026-12-12 # copied
tags: [security, github-actions] # the English tags of the glossary
dossier: software-supply-chain # the English slug of the French dossier
episode: 3 # copied
translationOf: durcir-un-pipeline-github-actions # slug of the French piece
sourceHash: 8c81f200e23f6681 # set by pnpm translate:stamp
draft: true # never copied: publishing each language is Steve's decision
```

- File: `<format>/en/<english-slug>.md`; URL: `/en/<section>/<english-slug>/`. The English slug
  is chosen once, before the first publication: changing it later breaks links.
- Translated: `title`, `description`, `highlight`, the notes of `changes` (`planned` for a
  dossier), and the body.
- Copied as they are: `date`, `updated`, the dates of `changes`, `episode`, `featured`
  (`status`, `showPlanned` for a dossier).
- Copied through translation: `tags` (French tag → English tag in
  `packages/glossary/data/tags.yaml`), `dossier` and `related` (the English slug of the piece
  they name; a related piece without an English version is left out).
- `draft` is never copied.
- `seoTitle` is written in each language when its own title is too long. It is outside
  the source hash: changing it does not make a translation stale.

In the body, code blocks stay identical except their comments; inline code, images,
footnotes, tables, formulas and callouts stay the same; headings keep their levels; internal
links point to the English pages (`/en/...`, English slugs, English tags), or keep the French
link while the target has no English version.

Inline code that holds a label (`félin`) is translated like the text. `translate:check` cannot
tell it from a command, so a changed span is a warning to check while reading; a missing or an
extra span still blocks the stamp.

### The source hash

`sourceHash` is the fingerprint of the French version the English file translates: its body and
translatable fields, after normalizing line endings and spaces. Copied fields stay outside, so
changing a date or `featured` does not make a translation stale.

| State        | Condition                                                                    | Commit and CI            |
| ------------ | ---------------------------------------------------------------------------- | ------------------------ |
| missing      | no English file names the French piece                                       | blocks if French is live |
| not stamped  | English file without `sourceHash` (translation in progress)                  | blocks if French is live |
| stale        | `sourceHash` differs from the French hash                                    | blocks if French is live |
| up to date   | `sourceHash` equals the French hash                                          | passes                   |
| inconsistent | pairing, copied fields, structure (when up to date), English published alone | always blocks            |

"Live" means `draft: false`: on a French draft, a missing or stale translation is a warning
(decision 1 of the writing method). Glossary findings (an imposed term, a kept term or a
product name of the French text missing from the English one) are always warnings. A French
piece published while its English version is still a draft is a warning too.

### The flow

1. `pnpm translate:status` lists what is missing or stale.
2. New translation: the English file starts as a draft copy of the French one, with the copied
   fields set; translate it in place.

   ```bash
   pnpm translate:sync durcir-un-pipeline-github-actions --slug hardening-a-github-actions-pipeline
   ```

   Stale translation: `pnpm translate:diff hardening-a-github-actions-pipeline` shows what
   changed in French since the stamp; retranslate only those passages.

3. `pnpm translate:check <file>` shows, as warnings prefixed "before stamping", what the stamp
   would refuse while the translation is in progress.
4. Steve reads the whole English text, at every translation and every update (decision 2).
5. `pnpm translate:stamp hardening-a-github-actions-pipeline` copies the copied fields again,
   checks the structure (refused while a problem remains, or while the English body is still
   the French text) and writes `sourceHash`.

A French fix that changes nothing in English (a typo): run `pnpm translate:stamp` alone.

`translate:diff` finds the stamped French version in the git history (renames included). If
it was never committed, compare the two versions by hand.

## Writing checks

Spelling, house style and grammar of the published prose. The tools, the house rules and their
tests live in [`packages/writing`](../packages/writing/README.md).

| Task                                     | What it does                                | Blocks                    |
| ---------------------------------------- | ------------------------------------------- | ------------------------- |
| `pnpm check:spelling [files...]`         | Spelling (cspell)                           | Commit and CI             |
| `pnpm check:style [files...]`            | House style and glossary (Vale)             | Rules at level error      |
| `pnpm check:grammar [--changed] [files]` | Grammar report (LanguageTool, local server) | Never: a report on the PR |
| `pnpm languagetool:start` / `:stop`      | Local LanguageTool server (Java 17+, Maven) |                           |

The pre-commit hook runs spelling and style on the staged content; `pnpm run ci` runs them on all
the real content. The grammar report runs in CI on the content a PR changes: annotations on the
diff and a table in the job summary. `--warn-only` reports spelling or style without failing.

- **Unknown word.** A real word missing from the dictionaries goes to
  `packages/writing/dictionary/project-words.txt` (one per line, sorted). A term of the glossary
  (product, kept English term) goes to `packages/glossary/data` instead: its spelling rules
  follow, after `pnpm writing:generate`.
- **House style.** The sixteen rules of the editorial line: five errors (addressing the reader as
  "tu", product case, filler phrases, link text such as "ici", a word typed twice) and eleven
  warnings. The French prose only; English gets American spelling, product case and the
  glossary. Code, URLs and math are never read.
- **A legitimate exception** (a quotation that says "tu", a product named "Ultimate") is
  wrapped in `<!-- vale House.Tutoiement = NO -->` ... `<!-- vale House.Tutoiement = YES -->`,
  never by weakening the rule.

### French typography

Write normal spaces before `;`, `:`, `!`, `?` and inside `« »`: the site sets the non-breaking
spaces at build time (narrow before `; ! ?`, normal before `:` and inside the quotes). A missing
space ("Attention:") is a style warning.

## With Claude Code

The Claude layer (`.claude/`) only triggers the repo tasks above: everything it does, Steve
can do by hand with the same result. Claude writes only when Steve asks for it.

| Skill or command   | Who starts it | What it does                                                         |
| ------------------ | ------------- | -------------------------------------------------------------------- |
| `content-workflow` | Claude        | The writing flow: resume or frame a piece, open it, write, ready     |
| `editorial-line`   | Claude        | Audience, tone, technical standard, discretion, house style          |
| `formats`          | Claude        | The format contracts of `docs/formats/`, adding a new format         |
| `/review-content`  | Steve         | Cold review in a separate context: findings on ten axes, no rewrite  |
| `/translate`       | Steve         | English translation, structure check, second reading, Steve's review |

`/review-content [file or slug]` reads the piece without the writing conversation and returns
findings (Bloquant, À améliorer, Détail) with what it could not verify; the text changes only
for the findings Steve accepts. `/translate [file or slug]` writes the English version, checks
it, has it read a second time in a separate context, then hands it to Steve, who reads the
whole English text; `pnpm translate:stamp` runs only after that reading.

Both commands are reserved to Steve: Claude cannot start them, on purpose (the cold review and
the translation begin when Steve decides the text is ready). They are typed in the Claude Code
session itself: the terminal, or the Code tab of the Claude app. Typed as a message in a
project thread, `/review-content` reaches Claude as plain text and starts nothing: open the
session of the thread in the Code tab and type the command there.

Hooks (`.claude/settings.json`, tested by `pnpm test:claude`):

| When                                     | Hook                | What it does                                                                                                   |
| ---------------------------------------- | ------------------- | -------------------------------------------------------------------------------------------------------------- |
| After Claude changes a content file      | `check-content.mjs` | `check:content` errors come back to fix at once; spelling, style and a change of translation state as warnings |
| Before a change that sets `draft: false` | `guard-draft.mjs`   | Asks Steve to confirm (refused where no prompt can be shown)                                                   |
| At the end of each Claude turn           | `turn-reminder.mjs` | Shows Steve what `pnpm content:status --changed` still reports; blocks nothing                                 |

## Previewing

| Task                                    | What it does                                       |
| --------------------------------------- | -------------------------------------------------- |
| `pnpm --filter @blog/site dev`          | Local site with the real content, drafts included  |
| `pnpm --filter @blog/site dev:fixtures` | Local site with the test fixtures (every template) |
| `pnpm --filter @blog/site build:drafts` | Static build with drafts, in `dist-drafts/`        |
| `pnpm --filter @blog/site clean`        | Clears builds and the content cache                |

Astro caches rendered Markdown. After changing a Markdown plugin in `src/markdown/`, run
`clean` before building.

In a Claude Code thread on the Mac, commands run in a sandbox that cannot write Astro's
telemetry settings (outside the repo) nor read the system certificates: start the preview with
`ASTRO_TELEMETRY_DISABLED=1 pnpm --filter @blog/site dev`, as a command Steve allows to run
outside the sandbox, and stop it with `pnpm --filter @blog/site exec astro dev stop`. The
same variable lets `pnpm run ci` and the other Turborepo tasks run inside the sandbox
(`turbo.json` passes it to the tasks).
