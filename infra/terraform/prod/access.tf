# Cloudflare Access protects every workers.dev address (decided by Steve);
# the site on stevecombat.fr is public.
# Two reusable policies: Steve signs in with a one-time PIN sent to his
# address (decided by Steve, rather than his Cloudflare account login), CI
# presents a service token. A third one lets everyone through, for the
# production Worker only.

# Login by a code sent by email. An account has at most one such provider.
resource "cloudflare_zero_trust_access_identity_provider" "otp" {
  account_id = var.account_id
  name       = "One-time PIN"
  type       = "onetimepin"
  config     = {}
}

resource "cloudflare_zero_trust_access_service_token" "ci" {
  account_id = var.account_id
  name       = "blog-ci"
  duration   = "8760h"
}

resource "cloudflare_zero_trust_access_policy" "owner" {
  account_id = var.account_id
  name       = "blog: owner"
  decision   = "allow"
  include = [{
    email = { email = var.access_email }
  }]
  session_duration = "24h"
}

resource "cloudflare_zero_trust_access_policy" "ci" {
  account_id = var.account_id
  name       = "blog: CI service token"
  decision   = "non_identity"
  include = [{
    service_token = { token_id = cloudflare_zero_trust_access_service_token.ci.id }
  }]
}

# One application covers every Worker of the account: the production Worker
# before the zone is active, and every PR environment, as soon as it exists.
# Nothing on workers.dev is ever public.
#
# `all_workers` attaches Access to the Workers themselves, on every address
# they answer on, custom domains included (Cloudflare docs, "Cloudflare
# Access" for Workers): on its own it also closes stevecombat.fr. The
# application `site_public` below reopens the production Worker.
resource "cloudflare_zero_trust_access_application" "workers_dev" {
  account_id       = var.account_id
  name             = "blog: workers.dev"
  type             = "self_hosted"
  session_duration = "24h"

  destinations = [{ type = "all_workers" }]

  # Straight to the one-time PIN page (the CI service token bypasses it).
  allowed_idps              = [cloudflare_zero_trust_access_identity_provider.otp.id]
  auto_redirect_to_identity = true

  policies = [
    { id = cloudflare_zero_trust_access_policy.ci.id, precedence = 1 },
    { id = cloudflare_zero_trust_access_policy.owner.id, precedence = 2 },
  ]
}

# --- The public site ----------------------------------------------------------

resource "cloudflare_zero_trust_access_policy" "public" {
  account_id = var.account_id
  name       = "blog: public"
  decision   = "bypass"
  include = [{
    everyone = {}
  }]
}

# Cloudflare's documented way to publish one Worker while every Worker is
# protected ("Make a Worker public when all Workers are protected"): an
# application for that Worker, with a bypass policy for everyone.
#
# Only once the zone is active: workers.dev is then closed for this Worker
# (main.tf), so the only addresses made public are stevecombat.fr and www.
# Before that, production stays on workers.dev, behind Access.
#
# scripts/deploy/release.mjs checks after each production deployment that
# the site answers without credentials.
resource "cloudflare_zero_trust_access_application" "site_public" {
  count      = local.zone_count
  account_id = var.account_id
  name       = "blog: ${var.domain} (public)"
  type       = "self_hosted"

  destinations = [{
    type      = "worker"
    worker_id = cloudflare_worker.site.id
  }]

  policies = [
    { id = cloudflare_zero_trust_access_policy.public.id, precedence = 1 },
  ]
}
