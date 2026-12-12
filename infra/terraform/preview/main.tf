# Ephemeral environment of one pull request: a Worker of its own on
# workers.dev, behind the Cloudflare Access application of the production
# root (which covers every workers.dev address). Each PR has its own state,
# preview/pr-<number>/terraform.tfstate, destroyed by CI when the PR closes.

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
