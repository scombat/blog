# Role split: Terraform owns the infrastructure, Wrangler (from CI) owns the
# Worker versions and their gradual deployment. Nothing here uploads code.

resource "cloudflare_zone" "site" {
  account = {
    id = var.account_id
  }
  name = var.domain

  # Deleting it would change the name servers delegated at OVH.
  lifecycle {
    prevent_destroy = true
  }
}

resource "cloudflare_worker" "site" {
  account_id = var.account_id
  name       = var.worker_name

  observability = {
    enabled = true
  }

  # Before the zone is active, the site is reached on workers.dev, behind
  # Cloudflare Access. Once stevecombat.fr serves it, workers.dev is closed
  # so the site has a single public address.
  subdomain = {
    enabled          = !var.zone_active
    previews_enabled = false
  }
}

resource "cloudflare_r2_bucket" "media" {
  account_id = var.account_id
  name       = var.media_bucket_name

  lifecycle {
    prevent_destroy = true
  }
}
