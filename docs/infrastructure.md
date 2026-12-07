# Infrastructure and deployment

How stevecombat.fr is hosted, deployed and rolled back, and the one-time
steps only Steve can do (accounts, tokens, delegation). Decisions recorded
here were made by Steve; change them in a PR he approves.

## Overview

| Piece                       | Where                                     | Owned by                   |
| --------------------------- | ----------------------------------------- | -------------------------- |
| Static site (Astro build)   | `apps/site` → `apps/site/dist`            | the repo                   |
| Worker in front of the site | `workers/site`                            | the repo                   |
| Cloudflare resources        | `infra/terraform/prod`, `.../preview`     | Terraform (HCP Terraform)  |
| Worker versions and traffic | `scripts/deploy` (Wrangler, from CI only) | CI                         |
| Secrets                     | HCP Terraform, GitHub secrets             | never the repo, never chat |

- The site is 100 % static, served as Workers static assets. A small
  hand-written Worker (`workers/site/src`) runs before every asset
  (`run_worker_first`): security headers, Markdown negotiation
  (`Accept: text/markdown` → the page's `index.md`), `www` → apex redirect,
  `noindex` on every host but `stevecombat.fr`, immutable caching of
  `/_astro/`, and per-version metrics for the canary. The 404 page is the
  asset `404.html` (`en/404.html` under `/en/`) with a 404 status.
- No `@astrojs/cloudflare` adapter.
- Terraform creates the Worker and everything around it; it never uploads
  code. Wrangler uploads versions and moves traffic, from CI only.
- Nothing is deployed from a laptop or a Claude session:
  `.claude/hooks/guard-bash.mjs` blocks it, and the deployment scripts refuse
  to run inside Claude Code.

## Decisions

| Decision                                                                                                                    | Date       |
| --------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Cloudflare Workers + static assets, Terraform for the infrastructure, CI for deployments                                    | 2026-12-05 |
| State in HCP Terraform; ephemeral workspace per PR                                                                          | 2026-12-05 |
| HCP Terraform free plan to start: owners team token (the organization also holds other projects: accepted); no auto-destroy | 2026-12-06 |
| Canary at 10 % for 10 minutes with synthetic traffic; rollback on failed smoke checks, 5xx > 1 % or > 2× current            | 2026-12-05 |
| Only one Cloudflare token entered by hand (in HCP). Wrangler's token is created and rotated by Terraform, read from HCP     | 2026-12-06 |
| Every workers.dev address (PR environments, production before the zone) is behind Cloudflare Access                         | 2026-12-06 |
| Nothing kept from the default OVH zone; mail for `contact@` through Cloudflare Email Routing                                | 2026-12-06 |

## Terraform roots

- `infra/terraform/prod` (workspace `blog-prod`): the zone, the production
  Worker, the R2 media bucket, Cloudflare Access, the CI tokens, and in
  `zone.tf` everything that needs an active zone (off until `zone_active`).
- `infra/terraform/preview` (workspace `blog-pr-<n>`, project
  `blog-previews`): one Worker per PR, `blog-pr-<n>`, on workers.dev.

Runs are remote in HCP Terraform: the Cloudflare token stays in HCP. Check
locally with `pnpm infra:check` (format, init without backend, validate).

Cloudflare Access (`infra/terraform/prod/access.tf`) has two applications:

- `blog: workers.dev` covers every Worker of the account (`all_workers`):
  the PR environments as soon as they exist, and production before the
  zone. Access is attached to the Workers themselves, so it applies on every
  address they answer on, custom domains included.
- `blog: stevecombat.fr (public)`, once the zone is active, lets everyone
  reach the production Worker (bypass policy), as Cloudflare documents for a
  public Worker in a protected account. That Worker has no workers.dev
  address any more, so only stevecombat.fr and www are public.

## Flows

### Pull request (`.github/workflows/ci.yml`, job `preview`)

1. `ci` builds and tests everything, then uploads `apps/site/dist` as the
   `site-dist` artifact.
2. `preview` (PRs from this repo only; forks get no secrets):
   `pnpm deploy:infra apply preview` creates the workspace `blog-pr-<n>` and
   the Worker; `pnpm deploy:credentials` reads the CI credentials from the
   `blog-prod` outputs; `pnpm deploy:upload` uploads the build;
   `pnpm deploy:release preview` sends it 100 % of the PR Worker's traffic
   and runs the smoke checks through Access. The URL is on the PR
   ("View deployment"), behind Access.
3. When the PR closes, `preview-cleanup.yml` destroys the environment and
   deletes the workspace. On HCP Terraform Standard, each PR workspace also
   gets auto-destroy after 3 days of inactivity; on the free plan this is
   skipped with a warning and the CI cleanup is the only one.

PR environments read the CI credentials from `blog-prod`: they work once
production has been deployed once.

### Merge on main (`.github/workflows/deploy.yml`)

1. `pnpm deploy:find-artifact` finds the merged PR and its build. main only
   takes squash merges of rebased PRs, so the merge commit and the PR head
   have the same tree; this is checked and the build is never reused
   otherwise.
2. `pnpm deploy:infra apply prod`, then `pnpm deploy:credentials`.
3. `pnpm deploy:upload`: new version at 0 %, tagged with the commit SHA
   (shown in the `X-Site-Version` response header).
4. `pnpm deploy:release production`: canary at 10 %, smoke checks pinned to
   the new version (`Cloudflare-Workers-Version-Overrides`), 10 minutes of
   synthetic traffic on both versions plus real-traffic errors per version
   (GraphQL Analytics), then promotion to 100 % and a presence check. Any
   failure rolls back to the previous version. Last, on the site's own
   domain, the same checks run as a visitor sends them, without the Access
   service token: if the site does not answer the public, the deployment
   fails (no rollback: the version is not the cause).
5. On failure, `pnpm deploy:alert` opens (or comments on) a
   `deploy-failure` issue.

Not automated yet: reverting the PR and undoing its infrastructure changes
after a rollback; both are done by hand through a normal PR.

## Credentials

| Credential                           | Created by                                 | Lives in                                  | Used by                   |
| ------------------------------------ | ------------------------------------------ | ----------------------------------------- | ------------------------- |
| Cloudflare token `blog-terraform`    | Steve, by hand                             | HCP variable set (sensitive env variable) | Terraform runs            |
| HCP team token (`owners`)            | Steve, by hand                             | GitHub secret `TF_API_TOKEN`              | CI                        |
| Cloudflare token `blog-ci-wrangler`  | Terraform (60-day rotation, 90-day expiry) | `blog-prod` sensitive output              | Wrangler, analytics in CI |
| Access service token `blog-ci`       | Terraform                                  | `blog-prod` sensitive outputs             | CI checks behind Access   |
| `access_email`, `contact_forward_to` | Steve, by hand                             | `blog-prod` sensitive variables           | Access, Email Routing     |

## One-time setup (Steve)

Do these in order. Never paste a token or a personal address in a chat or
an issue.

### 1. Cloudflare

1. Note the **account ID** (dashboard, account home, right column).
2. Workers & Pages: open it once so the account has a **workers.dev
   subdomain**.
3. Zero Trust: open it once and pick a **team name** (free plan is enough).
4. R2: open it once and **enable R2** (free tier). The API refuses to
   create buckets until then ("Please enable R2 through the Cloudflare
   Dashboard").
5. Manage Account → Account API Tokens → **Create token** `blog-terraform`,
   no expiry or a long one, with:
   - Account: Account API Tokens Write, Workers Scripts Write, Workers R2
     Storage Write, Access: Apps and Policies Write, Access: Service Tokens
     Write, Access: Identity Providers Write (the one-time PIN login),
     Email Routing Addresses Write, Account Settings Write **and** Account
     Settings Read (Web Analytics reads refuse a token with Write only),
     Account Analytics Read.
   - Zone (all zones of the account): Zone Write, Zone Settings Write, DNS
     Write, Email Routing Rules Write, Workers Routes Write.

### 2. HCP Terraform

1. An organization on the free plan. The `owners` team token reaches the
   whole organization (Steve's organization also holds other projects;
   accepted on 2026-12-06): it only lives in this repo's GitHub secrets.
2. Project `blog` with the workspace **`blog-prod`** (CLI-driven, remote
   execution).
3. Project **`blog-previews`**, empty: CI creates one workspace per PR in
   it (`scripts/deploy/hcp.mjs`).
4. Organization settings → Variable sets → create `blog-cloudflare`,
   scope "Apply to specific projects and workspaces" → projects `blog` and
   `blog-previews`, then **Create variable set** at the bottom of the page
   (nothing is saved without it):
   - environment variable `CLOUDFLARE_API_TOKEN` = the `blog-terraform`
     token, **sensitive**;
   - Terraform variable `account_id` = the account ID.
5. Workspace `blog-prod`, category **Terraform variable** (not
   environment variable), both **sensitive**:
   `access_email` (address that receives the Access one-time PIN) and
   `contact_forward_to` (mailbox that receives `contact@`).
6. Organization settings → Teams → `owners` → **team API token** (1-year
   expiry recommended). On a paid plan, prefer a dedicated `blog-ci` team
   with Write on `blog` and Maintain on `blog-previews`.

### 3. GitHub

From an up-to-date main on the Mac:

```sh
bash scripts/apply-repo-settings.sh        # adds the production and preview environments
gh secret set TF_API_TOKEN                 # paste the HCP team token
gh variable set TF_CLOUD_ORGANIZATION --body "<organization>"
gh variable set CLOUDFLARE_ACCOUNT_ID --body "<account id>"
```

### 4. First deployment

Until step 3 is done, the deployment jobs are skipped. Then run the
`deploy` workflow by hand (Actions → deploy → Run workflow, on main), or
merge any PR: it creates the zone (pending),
the Worker, the bucket, Access and the CI tokens, then deploys the site to
`https://blog.<subdomain>.workers.dev`, behind Access. Open it to check:
Access sends a one-time PIN to `access_email`.

A pending zone is deleted by Cloudflare after 28 days: delegate within
that time, or the next apply recreates it with new name servers.

### 5. Delegating the domain

1. HCP Terraform, workspace `blog-prod`, outputs: read **`name_servers`**.
2. OVH, Web Cloud → Domains → stevecombat.fr:
   - DNSSEC tab: if it is on, **turn it off first**, wait for OVH to show
     it disabled, then until `dig DS stevecombat.fr +short` returns nothing,
     then one more hour for resolver caches (an old DS record would break
     the domain once Cloudflare answers);
   - DNS servers tab → Modify → replace `dns17.ovh.net` and `ns17.ovh.net`
     with the two Cloudflare name servers ("Use my own DNS", no IP
     address).
3. Wait for Cloudflare's "zone active" email (minutes to 24 hours); the
   `zone_status` output turns `active`.
4. PR setting `zone_active` to `true` (default in
   `infra/terraform/prod/variables.tf`). Its merge connects stevecombat.fr
   and www to the Worker, applies TLS settings, CAA, DMARC, DNSSEC, Email
   Routing, the media subdomain and Web Analytics, and closes workers.dev
   for production. The plan refuses to run while the zone is still pending.
5. Click the link in Cloudflare's verification email sent to
   `contact_forward_to`. Until then the API refuses the `contact@` rule
   ("Destination address is not verified", error 2054), so the first apply
   stops there: click the link, then run the deploy workflow again.
6. OVH, DNSSEC tab: publish the key from the **`dnssec`** output (key tag,
   flags, algorithm, public key).
