# Working method

How Claude works on this repo is written in `CLAUDE.md` and under `.claude/` (skills,
commands, hooks, settings): together, the method. Like the code, it changes only through a
pull request that Steve approves, and every action it describes relies on a repo task that
Steve can run alone.

## Session start

`scripts/session-start.sh` (Claude Code `SessionStart` hook) prepares the tools (mise,
dependencies, git hooks), then prints the context the session starts from:

| Task                            | What it shows                                                                                                                     |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm session:context [--json]` | Current branch, open pull requests, open alerts (issues labelled `deploy-failure`, Dependabot alerts), state of the method review |

GitHub is read with `gh api`: without the GitHub CLI, or when a request fails, the section
says so and the rest still shows. The task never fails.

## How the method evolves

- **A correction that comes back.** When Steve corrects Claude twice on the same thing,
  Claude proposes a rule, placed where it holds best: a tool or check first, then the skill
  of the subject, then `CLAUDE.md` for a rule that applies to every task. Steve decides; the
  change goes through a dedicated pull request with its tests.
- **The method review.** The method drifts as the repo changes: a task is renamed, a decision
  replaces a rule, two files start to disagree. The review reads it again and reports what is
  outdated or contradictory; Steve decides what each finding becomes.

Both are described for Claude in the skill `method` (`.claude/skills/method/SKILL.md`).

## Method review

| Task                        | What it does                                                                                                                     |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm method:review`        | Last review date, whether a review is due and why, method files added, changed or removed since, broken references of the method |
| `pnpm method:review --json` | The same data, for the session start                                                                                             |
| `pnpm method:review --done` | Records a review made today in `.claude/method-review.json`                                                                      |

- **Method files**: `CLAUDE.md` and `.claude/`, except `.claude/method-review.json` itself
  and `.claude/settings.local.json` (personal settings, not in the repo).
- **The record** holds the review date and a fingerprint of each method file (16 hex
  characters of SHA-256). Fingerprints rather than a commit: squash merges rewrite commits,
  and changes not committed yet must count.
- **Due** when no review is recorded, when the last one is more than 30 days old, or when a
  method file was added, changed or removed since.
- **Broken references**: `pnpm <task>` named in code (inline or in a block) with no such root
  task, and backquoted repo paths that do not exist. The test of the tool
  (`pnpm test:scripts`) fails CI on any of them.
- **Where it shows**: at the session start, and in the session itself after Claude's first
  change of a method file (hook `method-change.mjs`, once per session, context for Claude
  only).
- The record is committed in the pull request of the review, or of the method change it
  reviews.

## Where the Claude Code hooks run

The hooks of `.claude/settings.json` (session start, command guard, content checks, the
question before `draft: false`, method change) run in Claude Code sessions on Steve's
machine, in project threads run on his computer through Remote Control, and in ordinary
cloud sessions with this repository alone. Cloud threads of a Claude project do not run them,
nor the permission rules of `settings.json`; they do load `CLAUDE.md` and the skills
([Claude Code docs](https://code.claude.com/docs/en/claude-projects.md#what-threads-pick-up-from-your-repositories)).
The repo tasks, the git hooks (Lefthook) and CI hold the same checks everywhere.

Steve's choices (2026-12-06):

- **Writing sessions run on Steve's computer** (a local Claude Code session, or a project
  thread run there through Remote Control), so every hook runs while a piece is written.
- **A thread on Steve's Mac works in his clone, as it is**: it is not updated when the thread
  starts, so the hooks, skills and tools can be older than `main`. The session start says by
  how many commits the checkout is behind `origin/main`; pull (or rebase) first. It also says
  when `PATH` resolves another Node than the one pinned in `.mise.toml` (README,
  Requirements).
- **Commands of a Mac thread run in a sandbox**: no network and no write under `.claude/`
  unless Steve allows the command. `git fetch`, `git pull`, `git push`, `gh` and
  `pnpm install` need that permission, and so does the local preview
  (`pnpm --filter @blog/site dev`). The session start hook itself runs outside the sandbox.
- **Cloud threads of the project** start with `bash scripts/session-start.sh` (tools, git
  hooks, context), then run by hand what a hook would have run: the content checks after each
  content change (`pnpm check:content`, `pnpm check:spelling`, `pnpm check:style`,
  `pnpm translate:status`), and Steve's confirmation before any `draft: false`. This is a
  standing rule of the project instructions; the git hooks at commit and CI still enforce
  the checks.
