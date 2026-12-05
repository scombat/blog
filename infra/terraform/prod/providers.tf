# The API token is read from the CLOUDFLARE_API_TOKEN environment variable,
# set as a sensitive variable in the HCP Terraform workspace only.
provider "cloudflare" {}
