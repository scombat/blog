variable "account_id" {
  description = "Cloudflare account that owns every resource of the site."
  type        = string
}

variable "domain" {
  description = "Apex domain of the site."
  type        = string
  default     = "stevecombat.fr"
}

variable "zone_active" {
  description = "True once the name servers point to Cloudflare. Enables everything in zone.tf."
  type        = bool
  default     = false
}

variable "worker_name" {
  description = "Name of the Worker that serves the site (must match workers/site/wrangler.jsonc)."
  type        = string
  default     = "blog"
}

variable "media_bucket_name" {
  description = "R2 bucket for heavy media (audio, PDF, large images)."
  type        = string
  default     = "blog-media"
}

variable "media_subdomain" {
  description = "Subdomain that serves the media bucket."
  type        = string
  default     = "media"
}

# Personal addresses live in the HCP Terraform workspace, never in the repo.

variable "access_email" {
  description = "Login address of the Cloudflare account, allowed through Cloudflare Access."
  type        = string
  sensitive   = true
}

variable "contact_forward_to" {
  description = "Mailbox that receives contact@ (verified by Cloudflare on creation)."
  type        = string
  sensitive   = true
}
