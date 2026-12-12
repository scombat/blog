# The API token (blog-terraform) is read from the CLOUDFLARE_API_TOKEN
# environment variable, set by scripts/deploy/terraform.mjs from a GitHub secret.
provider "cloudflare" {}
