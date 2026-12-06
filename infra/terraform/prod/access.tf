# Cloudflare Access protects every workers.dev address (decided by Steve).
# Two reusable policies: Steve signs in with his Cloudflare account (the
# identity Access uses on workers.dev), CI presents a service token.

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

  policies = [
    { id = cloudflare_zero_trust_access_policy.ci.id, precedence = 1 },
    { id = cloudflare_zero_trust_access_policy.owner.id, precedence = 2 },
  ]
}
