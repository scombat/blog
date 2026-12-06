# Cloudflare Access protects every workers.dev address (decided by Steve).
# Two reusable policies: Steve signs in with a one-time PIN sent to his
# address (decided by Steve, rather than his Cloudflare account login), CI
# presents a service token.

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

# One application covers every workers.dev address of the account: the
# production Worker before the zone is active, and every PR environment, as
# soon as it exists. Nothing on workers.dev is ever public.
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
