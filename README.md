# stevecombat.fr

Source code, content and infrastructure of [stevecombat.fr](https://stevecombat.fr).

## Requirements

[mise](https://mise.jdx.dev) installs every tool at the version pinned in `.mise.toml`.

```sh
mise install
pnpm install
lefthook install
```

On a new machine, install mise first (`brew install mise` on macOS), then put its shims
first in `PATH`: last line of `~/.zshrc`, after any other version manager (nvm, corepack),
which would otherwise win.

```sh
eval "$(mise activate zsh --shims)"
```

In this folder, `node`, `pnpm` and the other tools then run at the pinned versions; elsewhere
they stay what they were. Check with `node --version` (the `node` line of `.mise.toml`).
Shims, and not the plain `mise activate`, because Claude Code and the git hooks run commands
in shells that never show a prompt. An application reads `PATH` once, when it starts: quit
and reopen the Claude app (or the editor) after the change.

The Claude Code session start (`scripts/session-start.sh`) says when `PATH` resolves another
Node than the pinned one, and when the checkout is behind `origin/main`.

## Common tasks

| Task                    | What it does                                            |
| ----------------------- | ------------------------------------------------------- |
| `pnpm run ci`           | Runs the whole CI locally                               |
| `pnpm format`           | Formats the repo with Prettier                          |
| `pnpm test:claude`      | Tests the Claude Code hooks and skills                  |
| `pnpm session:context`  | Branch, open pull requests and alerts, method review    |
| `pnpm method:review`    | Whether the working method needs a review, and why      |
| `pnpm test:scripts`     | Tests the repo scripts (deployment, workflows)          |
| `pnpm secrets:scan`     | Scans the git history for secrets                       |
| `pnpm infra:check`      | Checks format and validates every Terraform root        |
| `pnpm browsers:install` | Installs Chromium (Mermaid rendering, end-to-end tests) |

The site lives in `apps/site` (Astro). Its own tasks run with `pnpm --filter @blog/site <task>`:
`dev`, `dev:fixtures`, `build`, `build:drafts`, `test`, `test:e2e`, `clean`.
See [docs/authoring.md](docs/authoring.md) for writing content and
[docs/design.md](docs/design.md) for the design decisions,
[docs/method.md](docs/method.md) for how the working method with Claude evolves.

The editorial glossary (French and English terms, product spellings, tags) lives in
`packages/glossary` as YAML data (`pnpm --filter @blog/glossary test`): see its
[README](packages/glossary/README.md).

The Worker in front of the site lives in `workers/site` (`pnpm --filter @blog/worker-site test`).
Hosting, deployment, rollback and the one-time setup are in
[docs/infrastructure.md](docs/infrastructure.md). `pnpm deploy:*` tasks run in CI only.

## Licence

- Code (site, workers, packages, infrastructure) and code samples in the content: [MIT](LICENSE).
- Published content (`apps/site/src/content`): [CC BY-NC-SA 4.0](apps/site/src/content/LICENSE.md).
