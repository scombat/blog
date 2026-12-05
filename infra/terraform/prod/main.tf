# Role split: Terraform owns the infrastructure, Wrangler (from CI) owns the
# Worker versions and their gradual deployment. Nothing here uploads code.

resource "cloudflare_zone" "site" {
  account = {
    id = var.account_id
  }
  name = var.domain
}

resource "cloudflare_worker" "site" {
  account_id = var.account_id
  name       = var.worker_name

  observability = {
    enabled = true
  }
}

resource "cloudflare_r2_bucket" "media" {
  account_id = var.account_id
  name       = var.media_bucket_name
}
