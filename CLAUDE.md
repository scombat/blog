# CLAUDE.md

Personal technical blog of Steve Combat, published at stevecombat.fr.
It is a professional showcase: correctness and quality come before speed.

## Language

- Everything technical is in English: code, comments, skills, hooks, commands, branches, commits, PRs, docs.
- Only published content is in French (with its English translation under `/en/`).

## How we work

- Steve decides. Propose options with a recommendation; never make a product, design or editorial decision on his behalf.
- Write content only when Steve asks for it. Depending on the piece, Claude may only advise or provide the file template.
- Every action Claude takes relies on a repo tool (a `pnpm` task or script) that Steve can run alone with the same result. If the tool is missing, create it first.
- Everything related to the project lives in this repo.
- `draft: false` is never set automatically: ask Steve, or wait for him to say so.

## Repository

- pnpm workspaces + Turborepo: `apps/` (the Astro site), `workers/` (Cloudflare Workers), `packages/` (shared code), `infra/terraform/` (infrastructure).
- Tool versions are pinned in `.mise.toml`, shared by laptops, cloud sessions and CI.
- `pnpm ci` runs the whole CI locally. Workflows only call repo tasks, so `pnpm ci` locally is the CI.

## Git and PRs

- Conventional Commits, checked on commits and PR titles. Use `content:` for published content (changelog section "Contenus").
- Branches: `feat/`, `fix/`, `infra/`, `content/`, `chore/`.
- Every change reaches `main` through a PR: rebase on `main`, then squash and merge. No force push, no direct push to `main`.
- Merge requires Steve's approval, the limier check and green CI (Renovate patch/minor updates are the only exception).

## Infrastructure and secrets

- Terraform owns the infrastructure (state in HCP Terraform). Wrangler, from CI only, owns Worker versions and gradual deployment.
- No deployment, `terraform apply` or secret from a Claude session: everything is deployed by CI. `.claude/hooks/guard-bash.mjs` enforces it.
- Secrets never enter the repo. Gitleaks runs on every commit and in CI.

## Incidents

- Fix through a normal PR, never a shortcut. Each incident adds the test that would have caught it, and a short post-mortem in its issue.
