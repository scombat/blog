// Static checks on the Terraform roots for API rules that `terraform
// validate` cannot see: pnpm test:scripts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const zone = readFileSync(
  new URL("../infra/terraform/prod/zone.tf", import.meta.url),
  "utf8",
);

// Incident of 2026-12-06 (PR 13): the API only accepts subdomains here, and
// enabling Email Routing already creates the apex records.
test("email routing DNS is never declared for the apex", () => {
  const blocks =
    zone.match(/resource "cloudflare_email_routing_dns"[^]*?\n}/g) ?? [];
  for (const block of blocks) {
    assert.doesNotMatch(block, /name\s*=\s*var\.domain\b/);
  }
});
