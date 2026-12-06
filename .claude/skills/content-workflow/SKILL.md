---
name: content-workflow
description: Writing flow of the blog (articles, notes, labs, dossiers) from the first idea to a piece declared ready. Use when Steve brings material for a piece (text, links, an Obsidian note, an idea, a finished draft), asks to resume a piece, to start a new one, or what is left before publishing.
when_to_use: 'Examples: "j''ai une idée d''article sur…", "on reprend l''article sur…", "voilà mon brouillon", "où on en est ?", "ouvre une note sur…", "qu''est-ce qui reste avant de publier ?".'
---

# Content workflow

The writing flow of stevecombat.fr, step by step. Every step relies on a repo task that
Steve can run alone with the same result. The writing syntax and the tasks are in
`docs/authoring.md`; the formats in `docs/formats/` (skill `formats`); the editorial line in
the skill `editorial-line`.

Two rules come before everything else:

- **Claude writes only when Steve asks.** Depending on the piece, Claude only advises,
  provides the file template, reviews, or writes the passages Steve asks for. Say the role
  out loud when the work starts, and keep to it.
- **Steve decides.** Angle, format, title, slug, dossier, tags, what to cut: propose with a
  recommendation, never settle it alone. Ask one question at a time.

Talk to Steve in French. Everything technical (file names, branches, commits) stays in
English.

## 1. Resume or frame

Start with where things stand:

```bash
pnpm content:status
```

It lists the current branch, the `content/*` branches not merged yet, the content changed
on this branch with its checks and translation state, and the drafts. Also look for an
open pull request on the subject (`content:` title, `content/<slug>` branch).

- **The piece exists** (branch, draft or PR): read it, say what is left (failing checks,
  translation, review), go to step 3.
- **New piece**: frame it with Steve before any file exists: the reader (a technical peer,
  plus a decision maker who only reads the opening summary), the angle, the format
  (`articles`, `notes`, `labs`; a dossier is a thread across formats), the dossier if any,
  the outline, and Claude's role. Then step 2.
- **Material that is not a piece yet**: it goes to Steve's ideas note in his Obsidian vault
  (through the Obsidian connector when his Mac is reachable; otherwise keep it in the
  conversation and tell him). Stop there.

## 2. Open the work

```bash
pnpm new <format> <slug> --title "..." --description "..."
```

Creates the branch `content/<slug>` from `main` and the French file, valid against the
schema, with `draft: true`. Steve chooses the slug (kebab-case, it becomes the URL);
propose one. Options (`--dossier`, `--episode`, `--no-branch`) are in `docs/authoring.md`.
Never create a content file by hand. The pull request can wait.

## 3. Write

Steve, Claude or both, as agreed in step 1. After each change Claude makes to a content
file, a hook runs `pnpm check:content` on it (errors come back at once: fix them before
going on) and the spelling and style checks (warnings). Steve gets the same checks at
commit.

- Preview with drafts: `pnpm --filter @blog/site dev`.
- Write normal spaces before `; : ! ?` and inside `« »`: the build sets the non-breaking
  ones.
- Placeholders Steve must write are marked `TODO(steve)`; a published piece cannot keep
  one.
- Heavy media (over about 1 MB, audio, PDF) never enter the repo (R2, not built yet: tell
  Steve).

## 4. Review

`/review-content` runs at any time, on Steve's request: a cold reading in a separate
context, which returns findings and never rewrites. Present them; change the text only for
the findings Steve accepts.

## 5. Translate

`/translate`, on Steve's request. It can start early and must be done before step 6.
Steve reads the whole English text at every translation and every update; only then is it
stamped.

## 6. Declare ready

`draft: false`, on the French and on the English file, is Steve's decision and never a side
effect: ask him, or wait for him to say so. A hook sends any change that sets
`draft: false` to his confirmation. Before asking, check the conditions:

```bash
pnpm content:status
```

All checks pass and the translation is up to date. Then commit with a `content:` message
and open or update the pull request (title `content: ...`). Publication follows the merge
of the PR.

## Updating a published piece

Same flow from step 1 on its own branch. Record the update with
`pnpm update:content <file> --note "..."` (Steve writes the note); the English version
becomes stale until it is translated again and stamped.

## End of turn

A hook reminds Steve, at the end of each turn, of the failing checks and the translations
left on the content changed on this branch (`pnpm content:status --changed`). It is a
reminder: it blocks nothing.
