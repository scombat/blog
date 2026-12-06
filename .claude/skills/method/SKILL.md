---
name: method
description: How the working method of this repo (CLAUDE.md and .claude/) evolves. Use when Steve corrects Claude a second time on the same thing, when the session start or a hook says a method review is due, when a change touches CLAUDE.md or .claude/, or when Steve asks to review or change the method.
when_to_use: 'Examples: "je te l''ai déjà dit", "encore une fois…", "fais la revue de méthode", "Method review due" in the session context, "ajoute une règle pour…", "pourquoi tu fais ça comme ça ?".'
---

# Method

The method is what tells Claude how to work on this repo: `CLAUDE.md` and everything under
`.claude/` (skills, commands, hooks, settings). It changes in two ways only: a rule proposed
after a repeated correction, and the method review. Both end in a pull request that Steve
approves; Claude never changes the method on its own.

Talk to Steve in French. Everything in the method itself stays in English.

## A correction that comes back

When Steve corrects Claude a second time on the same thing (in this session, or when he says
he already said it), propose a rule instead of only apologizing:

1. **Name the correction**: what Claude did, what Steve wants, the two occasions.
2. **Pick the weakest place that holds it**, in this order:
   - a repo tool or check that makes the mistake impossible or visible (a test, a
     `check:content` rule, a Vale rule, a glossary entry in `packages/glossary/data`, a hook);
   - a line in the skill that covers the subject;
   - a line in `CLAUDE.md`, only for a rule that applies to every task.

   A sentence Claude must remember is the last resort: the repo principle is that a tool gives
   the same answer with or without Claude.

3. **Propose it to Steve** with a recommendation: where it goes, the exact wording or the
   check, and how it will be tested. Steve decides; nothing is written before his answer.
4. **Once he agrees**: a `chore/` branch from `main` and a dedicated pull request (title
   `chore(claude): ...`, or `feat(...)` for a new tool), hooks and tools tested
   (`pnpm test:claude`, `pnpm test:scripts`), and the method review below in the same pull
   request.

## The method review

`pnpm method:review` reads `.claude/method-review.json`: the date of the last review and the
fingerprint of each method file at that time. A review is due when none was recorded, when
the last one is more than 30 days old, or when a method file was added, changed or removed
since. The session start (`pnpm session:context`) and the hook `method-change.mjs` say when
it is due.

**When.** At the session start, tell Steve in one line that a review is due and offer to do
it; do not hijack the task he came for. In a pull request that changes the method, do it
before the pull request is ready: its record goes with the change.

### 1. Gather

```bash
pnpm method:review
```

It gives the date of the last review, why one is due, the method files added, changed or
removed since, and the broken references (tasks and repo paths that the method names
and that do not exist).

- **Only changes since a recent review**: read the changed files, plus the files that name
  what changed (a renamed task, a moved doc, a hook described in `docs/authoring.md`).
- **Never reviewed, or more than 30 days**: read the whole method, and the docs it relies on
  (`docs/authoring.md`, `docs/design.md`, `docs/infrastructure.md`, `docs/formats/`).

### 2. Check

Look for what makes a rule wrong today, not for style:

1. **Broken references**: each one `pnpm method:review` lists.
2. **Contradictions**: two method files, or a method file and a doc, that say different
   things; a hook or tool that does not do what its description says.
3. **Outdated rules**: a rule about something removed or renamed, a decision Steve has since
   replaced, a "not yet" or "later" that is now done, a version or limit that moved.
4. **Duplicates that drift**: the same rule in two places with different words. Propose one
   source and a pointer.
5. **Rules a tool could hold**: a sentence that a check or a hook could enforce. Propose the
   tool; do not build it in the review.
6. **Size**: a `SKILL.md` near 500 lines, a `CLAUDE.md` that grows beyond rules for every
   task.

### 3. Report

Report to Steve in French, as a list of findings. Each finding gives the file and line, what
is wrong, and a proposal; Steve accepts, changes or refuses each one. Say what was not
checked (a doc not read, a hook not run). With nothing found, say so in one line.

### 4. Record

Apply only the findings Steve accepts, in a pull request (a `chore/` branch from `main`, or
the pull request that changed the method). Then record the review and commit the record in
the same pull request:

```bash
pnpm method:review --done
```

Never record a review that was not done, and never record it outside a pull request: the
record says that the method was read and checked on that date.
