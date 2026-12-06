terraform {
  required_version = "~> 1.17"

  # State lives in HCP Terraform. Organization and workspace come from the
  # TF_CLOUD_ORGANIZATION and TF_WORKSPACE environment variables, so nothing
  # account-specific is committed.
  cloud {}

  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.20"
    }
    time = {
      source  = "hashicorp/time"
      version = "~> 0.13"
    }
  }
}
