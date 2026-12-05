output "zone_id" {
  value = cloudflare_zone.site.id
}

output "name_servers" {
  description = "Name servers to set at the registrar when moving DNS to Cloudflare."
  value       = cloudflare_zone.site.name_servers
}
