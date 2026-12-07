// Static checks on the Terraform roots for API rules that `terraform
// validate` cannot see: pnpm test:scripts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const zone = readFileSync(
  new URL("../infra/terraform/prod/zone.tf", import.meta.url),
  "utf8",
);

const access = readFileSync(
  new URL("../infra/terraform/prod/access.tf", import.meta.url),
  "utf8",
);

// Incident of 2026-12-07: the Access application that protects every Worker
// (`all_workers`) also closed stevecombat.fr, since it covers custom domains.
// While it exists, the production Worker needs its own application with a
// bypass policy, and only once the zone serves the site.
test("the production Worker is public while every Worker is behind Access", () => {
  if (!/type\s*=\s*"all_workers"/.test(access)) return;
  const [app] =
    access.match(
      /resource "cloudflare_zero_trust_access_application" "site_public"[^]*?\n}/,
    ) ?? [];
  assert.ok(app, "no site_public application");
  assert.match(app, /count\s*=\s*local\.zone_count/);
  assert.match(app, /type\s*=\s*"worker"/);
  assert.match(app, /worker_id\s*=\s*cloudflare_worker\.site\.id/);
  assert.match(app, /cloudflare_zero_trust_access_policy\.public\.id/);
  const [policy] =
    access.match(
      /resource "cloudflare_zero_trust_access_policy" "public"[^]*?\n}/,
    ) ?? [];
  assert.match(policy, /decision\s*=\s*"bypass"/);
  assert.match(policy, /everyone\s*=\s*\{\}/);
});

// Incident of 2026-12-06 (PR 13): the API only accepts subdomains here, and
// enabling Email Routing already creates the apex records.
test("email routing DNS is never declared for the apex", () => {
  const blocks =
    zone.match(/resource "cloudflare_email_routing_dns"[^]*?\n}/g) ?? [];
  for (const block of blocks) {
    assert.doesNotMatch(block, /name\s*=\s*var\.domain\b/);
  }
});
