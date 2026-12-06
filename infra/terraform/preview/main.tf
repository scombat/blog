# Ephemeral environment of one pull request: a Worker of its own on
# workers.dev, behind the Cloudflare Access application of the production
# workspace (which covers every workers.dev address). Each PR has its own
# HCP Terraform workspace, created by CI and destroyed when the PR closes;
# its auto-destroy setting (3 days of inactivity) catches anything CI missed.

resource "cloudflare_worker" "preview" {
  account_id = var.account_id
  name       = "blog-pr-${var.pr_number}"

  observability = {
    enabled = true
  }

  subdomain = {
    enabled          = true
    previews_enabled = false
  }

  tags = ["blog-preview", "pr-${var.pr_number}"]
}
