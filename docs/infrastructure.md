# Infrastructure and deployment

How stevecombat.fr is hosted, deployed and rolled back, and the one-time
steps only Steve can do (accounts, tokens, delegation). Decisions recorded
here were made by Steve; change them in a PR he approves.

## Overview

| Piece                       | Where                                     | Owned by                         |
| --------------------------- | ----------------------------------------- | -------------------------------- |
| Static site (Astro build)   | `apps/site` → `apps/site/dist`            | the repo                         |
| Worker in front of the site | `workers/site`                            | the repo                         |
| Cloudflare resources        | `infra/terraform/prod`, `.../preview`     | Terraform (state in R2), from CI |
| Worker versions and traffic | `scripts/deploy` (Wrangler, from CI only) | CI                               |
| Secrets                     | GitHub secrets, Terraform state in R2     | never the repo, never chat       |

- The site is 100 % static, served as Workers static assets. A small
  hand-written Worker (`workers/site/src`) runs before every asset
  (`run_worker_first`): security headers, Markdown negotiation
  (`Accept: text/markdown` → the page's `index.md`, built by
  `apps/site/src/pages/[...path]/index.md.ts`), `www` → apex redirect,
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

| Decision                                                                                                                            | Date       |
| ----------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Cloudflare Workers + static assets, Terraform for the infrastructure, CI for deployments                                            | 2026-12-05 |
| ~~State in HCP Terraform; ephemeral workspace per PR~~ (replaced on 2026-12-12)                                                     | 2026-12-05 |
| ~~HCP Terraform free plan to start: owners team token; no auto-destroy~~ (replaced on 2026-12-12)                                   | 2026-12-06 |
| Canary at 10 % for 10 minutes with synthetic traffic; rollback on failed smoke checks, 5xx > 1 % or > 2× current                    | 2026-12-05 |
| Only one Cloudflare token entered by hand. Wrangler's token is created and rotated by Terraform, read from the state                | 2026-12-06 |
| Every workers.dev address (PR environments, production before the zone) is behind Cloudflare Access                                 | 2026-12-06 |
| Nothing kept from the default OVH zone; mail for `contact@` through Cloudflare Email Routing                                        | 2026-12-06 |
| HCP Terraform breach (2026-12-11): leave HCP. State in a private R2 bucket (`s3` backend, native lock file), runs in GitHub Actions | 2026-12-12 |
| The Cloudflare token `blog-terraform`, the state bucket's R2 key and the two personal addresses are repository secrets              | 2026-12-12 |
| The zone, the media bucket and DNSSEC refuse to be destroyed (`prevent_destroy`); every PR shows the production plan                | 2026-12-12 |

## Terraform roots

- `infra/terraform/prod` (state `prod/terraform.tfstate`): the zone, the
  production Worker, the R2 media bucket, Cloudflare Access, the CI tokens,
  and in `zone.tf` everything that needs an active zone (off until
  `zone_active`).
- `infra/terraform/preview` (state `preview/pr-<n>/terraform.tfstate`): one
  Worker per PR, `blog-pr-<n>`, on workers.dev.

The state lives in the private R2 bucket `blog-tfstate`, created by hand:
Terraform does not manage the bucket that holds its own state. Terraform
reaches it through its `s3` backend, with an R2 key restricted to that
bucket. `use_lockfile` locks the state with a `.tflock` object; R2 supports
the conditional writes this needs ([R2 conditional
operations](https://developers.cloudflare.com/r2/api/s3/conditional-operations/)).
The state holds the CI credentials in clear: the bucket is never public and
its key only lives in GitHub secrets.

Runs happen in GitHub Actions (`scripts/deploy/terraform.mjs`), never on a
laptop. Check locally with `pnpm infra:check` (format, init without backend,
validate).

`prevent_destroy` guards the zone (its deletion would change the name
servers delegated at OVH), the media bucket and DNSSEC (its deletion would
break the domain while OVH still publishes the key): a plan that would
destroy or replace one of them fails.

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
   `site-dist` artifact (what production will deploy after the merge), and
   a second build with the drafts (`build:drafts`) as `site-dist-drafts`.
2. `preview` (PRs from this repo only; forks get no secrets) deploys
   `site-dist-drafts`: the PR environment is where a piece is read before
   `draft: false`. It stays behind Access, and production never takes this
   build.
   `pnpm deploy:infra plan prod` prints the production plan, what the merge
   will change; `pnpm deploy:infra apply preview` creates the PR's Worker;
   `pnpm deploy:credentials` reads the CI credentials from the production
   state outputs; `pnpm deploy:upload` uploads the build;
   `pnpm deploy:release preview` sends it 100 % of the PR Worker's traffic
   and runs the smoke checks through Access. The URL is on the PR
   ("View deployment"), behind Access.
3. When the PR closes, `preview-cleanup.yml` destroys the environment and
   its state.

PR environments read the CI credentials from the production state: they work
once production has been deployed once.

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
5. `pnpm indexnow:submit` announces the changed pages to the search engines
   (see "IndexNow" below). It never fails the deployment.
6. On failure, `pnpm deploy:alert` opens (or comments on) a
   `deploy-failure` issue.

Not automated yet: reverting the PR and undoing its infrastructure changes
after a rollback; both are done by hand through a normal PR.

### IndexNow (`scripts/indexnow/indexnow.mjs`)

Bing reads the sitemap of a new site slowly; [IndexNow](https://www.indexnow.org/documentation)
is the channel it prefers, shared with the other engines of the protocol.

- The key is public by design: `apps/site/public/<key>.txt`, served at the
  root of the site, holds it. It is not a secret and needs no rotation.
- Before the upload, `pnpm indexnow:plan` compares the sitemap production
  serves with the one of the build and lists the pages added, updated
  (another `lastmod`) or removed. A release that changes no content
  announces nothing, as the protocol asks. Pages without `lastmod` (home,
  lists) are announced when they appear or disappear only.
- After the release, `pnpm indexnow:submit` posts that list. Both steps are
  `continue-on-error`: a failed announcement is a warning on the run.
- By hand, with no credential: `pnpm indexnow:submit --all` submits every
  URL of the sitemap in production (first submission, or after a long
  failure); `--dry-run` prints the request without sending it.

## Credentials

| Credential                                  | Created by                                 | Lives in                                                                  | Used by                   |
| ------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------- | ------------------------- |
| Cloudflare user token `blog-terraform`      | Steve, by hand                             | GitHub secret `CLOUDFLARE_TERRAFORM_TOKEN`                                | Terraform runs            |
| R2 key of the bucket `blog-tfstate`         | Steve, by hand                             | GitHub secrets `TF_STATE_ACCESS_KEY_ID`, `TF_STATE_SECRET_ACCESS_KEY`     | Terraform runs            |
| Cloudflare account token `blog-ci-wrangler` | Terraform (60-day rotation, 90-day expiry) | production state, sensitive output                                        | Wrangler, analytics in CI |
| Access service token `blog-ci`              | Terraform                                  | production state, sensitive outputs                                       | CI checks behind Access   |
| `access_email`, `contact_forward_to`        | Steve, by hand                             | GitHub secrets `TF_VAR_ACCESS_EMAIL`, `TF_VAR_CONTACT_FORWARD_TO`         | Access, Email Routing     |
| Release GitHub App (client ID, private key) | Steve, by hand                             | GitHub variable `RELEASE_APP_CLIENT_ID`, secret `RELEASE_APP_PRIVATE_KEY` | Release Please            |

The Terraform secrets only go to the steps that run Terraform
(`scripts/workflows.test.mjs` checks that no secret is given to a whole job).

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
5. A **user** API token `blog-terraform` ([Create API
   token](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/)):
   My Profile → API Tokens → **Create Token** (French dashboard: « Mon
   profil » → « Jetons API »), no expiry or a long one, with:
   - Account: Account API Tokens Write, Workers Scripts Write, Workers R2
     Storage Write, Access: Apps and Policies Write, Access: Service Tokens
     Write, Access: Identity Providers Write (the one-time PIN login),
     Email Routing Addresses Write, Account Settings Write **and** Account
     Settings Read (Web Analytics reads refuse a token with Write only),
     Account Analytics Read.
   - Zone (all zones of the account): Zone Write, Zone Settings Write, DNS
     Write, Email Routing Rules Write, Workers Routes Write.

### 2. Terraform state bucket

1. R2 → **Create bucket** `blog-tfstate`, location automatic, no public
   access, no custom domain ([Create
   buckets](https://developers.cloudflare.com/r2/buckets/create-buckets/)).
2. An R2 key for this bucket only ([R2
   authentication](https://developers.cloudflare.com/r2/api/tokens/)): R2
   overview → **Manage API tokens** (the label varies: "Manage R2 API
   tokens") → **Create Account API token**, name `blog-tfstate`, permission
   **Object Read & Write**, **Apply to specific buckets only** →
   `blog-tfstate`. Keep the **Access Key ID** and the **Secret Access Key**
   for the next step: Cloudflare shows the secret once.

### 3. GitHub

From an up-to-date main on the Mac. Each `gh secret set` asks for the value
without showing it:

```sh
bash scripts/apply-repo-settings.sh        # adds the production and preview environments
gh variable set CLOUDFLARE_ACCOUNT_ID --body "<account id>"
gh secret set CLOUDFLARE_TERRAFORM_TOKEN   # the blog-terraform token
gh secret set TF_STATE_ACCESS_KEY_ID       # the R2 key of blog-tfstate
gh secret set TF_STATE_SECRET_ACCESS_KEY
gh secret set TF_VAR_ACCESS_EMAIL          # address that receives the Access one-time PIN
gh secret set TF_VAR_CONTACT_FORWARD_TO    # mailbox that receives contact@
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

1. Read **`name_servers`** in the output of the last `deploy` run (step
   "infra").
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

### 6. Release GitHub App

Release Please keeps a release PR up to date (`release-please.yml`). Written
with the workflow's own token, that PR gets workflow runs that wait for an
approval and never start: its required checks never run and it has to be
closed and reopened by hand before each merge. A
GitHub App of the account gives the workflow a token whose pushes start the
checks. Until the variable below exists, the workflow keeps its own token.

1. GitHub → **Settings → Developer settings → GitHub Apps → New GitHub App**:
   any name and homepage URL, **Webhook → Active** unchecked, repository
   permissions **Contents: Read and write** and **Pull requests: Read and
   write**, **Only on this account**.
2. On the App's page: copy the **Client ID**, then **Generate a private key**
   (a `.pem` file is downloaded).
3. **Install App** → the account → **Only select repositories** → the blog.
4. From the Mac, then delete the `.pem` file:

```sh
gh variable set RELEASE_APP_CLIENT_ID --body "<client id>"
gh secret set RELEASE_APP_PRIVATE_KEY < path/to/the-key.pem
```

The next merge on main rewrites the release PR with the App's token: `ci` and
`pr-title` run on it, as on any PR, at every update.

## Rebuilding the production state

The HCP Terraform state stayed out of reach after the breach of
2026-12-11. The same procedure applies whenever the production state is
lost: every resource still exists in Cloudflare and is taken back with
`import` blocks, never recreated.

1. Steps 2 and 3 of the one-time setup (bucket, R2 key, GitHub secrets).
2. On the Mac, with the `blog-terraform` token typed in the terminal (never
   pasted in a chat):

   ```sh
   read -rs CLOUDFLARE_API_TOKEN && export CLOUDFLARE_API_TOKEN
   CLOUDFLARE_ACCOUNT_ID=<account id> pnpm infra:imports
   unset CLOUDFLARE_API_TOKEN
   ```

   `scripts/infra-imports.mjs` only reads the Cloudflare API. It writes
   `infra/terraform/prod/imports.tf`, one `import` block per resource, with
   Cloudflare IDs only (no secret, no address). Commit it in a PR.

3. The PR's `preview` job prints the production plan. Read it: every
   resource is imported; the only creations are the Wrangler token
   `blog-ci-wrangler` with its rotation clock, and the Access service token
   `blog-ci`, whose secret Cloudflare only gives at creation. A plan that
   destroys or replaces anything else is wrong: fix the PR first.
4. Merge. The `deploy` run imports, creates the two tokens and deploys.
5. Delete what is left of the old tokens: the older Access service token
   named `blog-ci` (Zero Trust → Access controls → Service credentials;
   French dashboard: « Contrôles Access » → « Identifiants du service »).
6. A PR deletes `imports.tf`: import blocks are only needed once.
