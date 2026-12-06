output "worker_name" {
  value = cloudflare_worker.preview.name
}

output "site_url" {
  value = trimsuffix(cloudflare_worker.preview.subdomain.url, "/")
}
