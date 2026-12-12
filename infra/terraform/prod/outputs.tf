output "zone_id" {
  value = cloudflare_zone.site.id
}

output "name_servers" {
  description = "Name servers to set at the registrar (OVH) when moving DNS to Cloudflare."
  value       = cloudflare_zone.site.name_servers
}

output "zone_status" {
  description = "\"pending\" until the delegation is seen by Cloudflare, then \"active\"."
  value       = cloudflare_zone.site.status
}

output "dnssec" {
  description = "Values OVH asks for to publish the DNSSEC key (Domains > DNSSEC)."
  value = var.zone_active ? {
    ds         = cloudflare_zone_dnssec.site[0].ds
    key_tag    = cloudflare_zone_dnssec.site[0].key_tag
    flags      = cloudflare_zone_dnssec.site[0].flags
    algorithm  = cloudflare_zone_dnssec.site[0].algorithm
    public_key = cloudflare_zone_dnssec.site[0].public_key
  } : null
}

output "worker_name" {
  value = cloudflare_worker.site.name
}

output "site_url" {
  description = "Address the canary checks run against."
  value       = var.zone_active ? "https://${var.domain}" : trimsuffix(cloudflare_worker.site.subdomain.url, "/")
}

# Read by CI from the state (scripts/deploy, credentials step).

output "wrangler_api_token" {
  value     = cloudflare_account_token.wrangler.value
  sensitive = true
}

output "access_client_id" {
  value     = cloudflare_zero_trust_access_service_token.ci.client_id
  sensitive = true
}

output "access_client_secret" {
  value     = cloudflare_zero_trust_access_service_token.ci.client_secret
  sensitive = true
}
