# stevecombat.fr

Source code, content and infrastructure of [stevecombat.fr](https://stevecombat.fr).

## Requirements

[mise](https://mise.jdx.dev) installs every tool at the version pinned in `.mise.toml`.

```sh
mise install
pnpm install
lefthook install
```

## Common tasks

| Task                    | What it does                                            |
| ----------------------- | ------------------------------------------------------- |
| `pnpm ci`               | Runs the whole CI locally                               |
| `pnpm format`           | Formats the repo with Prettier                          |
| `pnpm test:hooks`       | Tests the Claude Code hooks                             |
| `pnpm secrets:scan`     | Scans the git history for secrets                       |
| `pnpm infra:check`      | Formats, initializes and validates Terraform            |
| `pnpm browsers:install` | Installs Chromium (Mermaid rendering, end-to-end tests) |

The site lives in `apps/site` (Astro). Its own tasks run with `pnpm --filter @blog/site <task>`:
`dev`, `dev:fixtures`, `build`, `build:drafts`, `test`, `test:e2e`, `clean`.
See [docs/authoring.md](docs/authoring.md) for writing content and
[docs/design.md](docs/design.md) for the design decisions.

## Licence

- Code (site, workers, packages, infrastructure) and code samples in the content: [MIT](LICENSE).
- Published content (`apps/site/src/content`): [CC BY-NC-SA 4.0](apps/site/src/content/LICENSE.md).
