# API token used by Wrangler in CI to upload Worker versions, run the gradual
# deployment and read the canary metrics. Terraform creates and rotates it;
# CI reads it from this workspace's outputs, so GitHub only holds the HCP
# Terraform token (decided by Steve, see docs/infrastructure.md).

data "cloudflare_account_api_token_permission_groups_list" "workers_scripts_write" {
  account_id = var.account_id
  name       = "Workers Scripts Write"
}

data "cloudflare_account_api_token_permission_groups_list" "account_analytics_read" {
  account_id = var.account_id
  name       = "Account Analytics Read"
}

# A new token every 60 days; each one expires after 90, so a missed rotation
# leaves 30 days of margin.
resource "time_rotating" "wrangler" {
  rotation_days = 60
}

resource "cloudflare_account_token" "wrangler" {
  account_id = var.account_id
  name       = "blog-ci-wrangler"
  expires_on = timeadd(time_rotating.wrangler.rfc3339, "2160h")

  policies = [{
    effect = "allow"
    permission_groups = [
      { id = data.cloudflare_account_api_token_permission_groups_list.workers_scripts_write.result[0].id },
      { id = data.cloudflare_account_api_token_permission_groups_list.account_analytics_read.result[0].id },
    ]
    resources = jsonencode({
      "com.cloudflare.api.account.${var.account_id}" = "*"
    })
  }]

  lifecycle {
    replace_triggered_by = [time_rotating.wrangler]
  }
}
