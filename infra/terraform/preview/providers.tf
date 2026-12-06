# The API token is read from the CLOUDFLARE_API_TOKEN environment variable,
# set in the HCP Terraform variable set shared by every workspace of the site.
provider "cloudflare" {}
