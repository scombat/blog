---
name: translate
description: Translates French pieces of the blog into English (new or stale translations), checks the structure, runs a separate second reading and hands the English text to Steve for his full reading before it is stamped. Launched by Steve.
argument-hint: "[file or slug ...]"
disable-model-invocation: true
---

# Translate

The French version is the source; every piece gets an English version under `/en/`. The
checkable part is done by the repo tasks (`pnpm translate:*`, `packages/translate`); this
command writes the English text and prepares Steve's reading. The full flow and the rules
are in `docs/authoring.md`, section "Translating": read it before the first translation of
a session.

Pieces: $ARGUMENTS

Talk to Steve in French. The English text follows the skill `editorial-line`, in American
English.

## 1. Find what to translate

```bash
pnpm translate:status [files...]
```

Without pieces given above, take every French piece of the current branch whose English
version is missing, not stamped or stale (`pnpm content:status --changed` lists the
branch's content). Nothing to do: say so and stop.

## 2. Prepare the English file

- **Missing**: propose an English slug (kebab-case, natural English, not a word-for-word
  copy of the French slug), then create the file as a draft copy of the French one:

  ```bash
  pnpm translate:sync <french-slug> --slug <english-slug>
  ```

  The slug is chosen once, before the first publication: it goes in the points for Steve
  (step 6), who may change it while the piece is a draft.

- **Stale**: retranslate only what changed in French since the stamp, never the whole text:

  ```bash
  pnpm translate:diff <piece>
  pnpm translate:sync <piece>   # copies the copied fields again (dates, tags, dossier...)
  ```

- **Not stamped**: a translation in progress: finish it.

## 3. Translate in place

Edit the English file (`apps/site/src/content/<format>/en/<english-slug>.md`):

- Translate `title`, `description`, `highlight`, the notes of `changes` (`planned` for a
  dossier) and the body. Never touch the copied fields, `translationOf`, `sourceHash` or
  `draft`.
- **Glossary first**: `packages/glossary/data/*.yaml` gives the imposed English term of each
  French term (`terminology.yaml`), the terms kept as they are (`anglicisms.yaml`,
  `protected-terms.yaml`, `standards.yaml`), product spellings (`products.yaml`), acronyms
  and American spelling (`spelling.yaml`). A term absent from the glossary is a point for
  Steve.
- **Code blocks stay identical** except their comments, which are translated. Inline code,
  images (alt texts and captions are translated), footnotes, tables, formulas and callouts
  keep their place; headings keep their levels.
- **Internal links** point to the English pages (`/en/...`, English slugs, English tags),
  or keep the French link while the target has no English version.
- Keep the meaning, not the French sentence: natural English for a technical reader. An
  idiom you adapt, a sentence you restructure, a nuance you are unsure of: note it for
  step 6.

## 4. Check

```bash
pnpm translate:check <english-file>
pnpm check:spelling <english-file>
pnpm check:style <english-file>
```

Fix every error, and every "before stamping" warning of `translate:check` (what the stamp
would refuse). Repeat until clean.

## 5. Second reading, in a separate context

Start a fresh subagent (Agent tool, `general-purpose`) with the prompt of
[second-reading.md](second-reading.md), the two file paths filled in. It reads the French
and the English versions without this conversation and returns its findings:
faithfulness, natural English, terminology. Apply the findings you agree with; keep the
others for step 6, with your reason.

## 6. Hand over to Steve

Steve reads the **whole English text**, at every translation and every update: the points
below guide his reading, they never replace it. Give him, in French:

- the file to read (and the preview: `pnpm --filter @blog/site dev`, page `/en/...`);
- the points where you hesitated or adapted: idioms, the title, the description, the
  English slug, terms absent from the glossary, second-reading findings you did not apply;
- what you did not check.

Then wait. Apply his corrections. A correction that comes back from one piece to the next
is a candidate glossary entry: propose it (a PR on `packages/glossary/data`).

## 7. Stamp, after Steve's reading only

Only when Steve says he has read the whole English text:

```bash
pnpm translate:stamp <piece>
```

It copies the copied fields again, checks the structure and writes `sourceHash`. If it
refuses, fix what it reports and ask Steve to read the changed passages. `draft: false` on
the English file stays Steve's decision, as for the French one.
