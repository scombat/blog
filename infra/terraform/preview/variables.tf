variable "account_id" {
  description = "Cloudflare account that owns every resource of the site."
  type        = string
}

variable "pr_number" {
  description = "Pull request number, written by CI in pr.auto.tfvars."
  type        = number
}
