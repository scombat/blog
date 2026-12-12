# Everything that needs the zone to be active (name servers delegated from
# OVH to Cloudflare). Off until `zone_active` is set to true in a PR, after
# the delegation: see docs/infrastructure.md, "Delegating the domain".

locals {
  zone_count = var.zone_active ? 1 : 0
  zone_id    = cloudflare_zone.site.id
}

# --- Site -------------------------------------------------------------------

resource "cloudflare_workers_custom_domain" "apex" {
  count      = local.zone_count
  account_id = var.account_id
  zone_id    = local.zone_id
  hostname   = var.domain
  service    = cloudflare_worker.site.name

  lifecycle {
    precondition {
      condition     = cloudflare_zone.site.status == "active"
      error_message = "The zone is not active yet: wait for Cloudflare to see the OVH delegation before setting zone_active."
    }
  }
}

# The Worker answers www with a permanent redirect to the apex.
resource "cloudflare_workers_custom_domain" "www" {
  count      = local.zone_count
  account_id = var.account_id
  zone_id    = local.zone_id
  hostname   = "www.${var.domain}"
  service    = cloudflare_worker.site.name
}

# --- TLS and DNS security ---------------------------------------------------

resource "cloudflare_zone_setting" "ssl" {
  count      = local.zone_count
  zone_id    = local.zone_id
  setting_id = "ssl"
  value      = "strict"
}

resource "cloudflare_zone_setting" "always_use_https" {
  count      = local.zone_count
  zone_id    = local.zone_id
  setting_id = "always_use_https"
  value      = "on"
}

resource "cloudflare_zone_setting" "min_tls_version" {
  count      = local.zone_count
  zone_id    = local.zone_id
  setting_id = "min_tls_version"
  value      = "1.2"
}

resource "cloudflare_zone_setting" "tls_1_3" {
  count      = local.zone_count
  zone_id    = local.zone_id
  setting_id = "tls_1_3"
  value      = "on"
}

# The key to publish at OVH is in the `dnssec` output.
resource "cloudflare_zone_dnssec" "site" {
  count   = local.zone_count
  zone_id = local.zone_id
  status  = "active"

  # OVH publishes this key: a new one breaks the domain until the DS record
  # is replaced there.
  lifecycle {
    prevent_destroy = true
  }
}

# Only Let's Encrypt and Google Trust Services (Cloudflare's CAs) may issue
# certificates for the domain.
resource "cloudflare_dns_record" "caa" {
  for_each = var.zone_active ? toset(["letsencrypt.org", "pki.goog"]) : toset([])
  zone_id  = local.zone_id
  name     = var.domain
  type     = "CAA"
  ttl      = 1
  data = {
    flags = 0
    tag   = "issue"
    value = each.value
  }
}

# --- Email: contact@ forwarded by Email Routing -------------------------------

# Enabling Email Routing also adds and locks the MX and SPF records of the
# apex. cloudflare_email_routing_dns is only for subdomains: the API rejects
# the apex with "must be a subdomains of" (error 2007).
resource "cloudflare_email_routing_settings" "site" {
  count   = local.zone_count
  zone_id = local.zone_id
}

# Cloudflare sends a verification email to this address on creation:
# forwarding only works once Steve has clicked the link.
resource "cloudflare_email_routing_address" "owner" {
  count      = local.zone_count
  account_id = var.account_id
  email      = var.contact_forward_to
}

resource "cloudflare_email_routing_rule" "contact" {
  count   = local.zone_count
  zone_id = local.zone_id
  name    = "contact@ to Steve"
  enabled = true
  matchers = [{
    type  = "literal"
    field = "to"
    value = "contact@${var.domain}"
  }]
  actions = [{
    type  = "forward"
    value = [cloudflare_email_routing_address.owner[0].email]
  }]
  depends_on = [cloudflare_email_routing_settings.site]
}

# Nothing ever sends mail as @stevecombat.fr: receivers must reject spoofs.
resource "cloudflare_dns_record" "dmarc" {
  count   = local.zone_count
  zone_id = local.zone_id
  name    = "_dmarc.${var.domain}"
  type    = "TXT"
  ttl     = 1
  content = "\"v=DMARC1; p=reject; adkim=s; aspf=s\""
}

# --- Media: R2 bucket on its own subdomain ------------------------------------

resource "cloudflare_r2_custom_domain" "media" {
  count       = local.zone_count
  account_id  = var.account_id
  zone_id     = local.zone_id
  bucket_name = cloudflare_r2_bucket.media.name
  domain      = "${var.media_subdomain}.${var.domain}"
  enabled     = true
  min_tls     = "1.2"
}

# --- Analytics ----------------------------------------------------------------

# Cloudflare Web Analytics, injected at the edge: no script in the repo,
# no cookie.
resource "cloudflare_web_analytics_site" "site" {
  count        = local.zone_count
  account_id   = var.account_id
  zone_tag     = local.zone_id
  auto_install = true
}
