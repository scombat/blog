terraform {
  required_version = "~> 1.17"

  # One HCP Terraform workspace per PR (blog-pr-<number>), in the project
  # given by TF_CLOUD_PROJECT. Organization and workspace come from the
  # environment, see scripts/deploy/.
  cloud {}

  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.20"
    }
  }
}
