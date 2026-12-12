terraform {
  required_version = "~> 1.17"

  # State in the private R2 bucket blog-tfstate (docs/infrastructure.md).
  # The endpoint (AWS_ENDPOINT_URL_S3) and the bucket's R2 key
  # (AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY) come from the environment,
  # set by scripts/deploy/terraform.mjs.
  backend "s3" {
    bucket       = "blog-tfstate"
    key          = "prod/terraform.tfstate"
    region       = "auto"
    use_lockfile = true

    # R2 speaks the S3 API but is not AWS.
    use_path_style              = true
    skip_credentials_validation = true
    skip_metadata_api_check     = true
    skip_region_validation      = true
    skip_requesting_account_id  = true
    skip_s3_checksum            = true
  }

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
