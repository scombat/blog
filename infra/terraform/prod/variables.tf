variable "account_id" {
  description = "Cloudflare account that owns every resource of the site."
  type        = string
}

variable "domain" {
  description = "Apex domain of the site."
  type        = string
  default     = "stevecombat.fr"
}

variable "worker_name" {
  description = "Name of the Worker that serves the site."
  type        = string
  default     = "blog"
}

variable "media_bucket_name" {
  description = "R2 bucket for heavy media (audio, PDF, large images)."
  type        = string
  default     = "blog-media"
}
