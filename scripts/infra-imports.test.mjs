// Tests of the state rebuild tool: pnpm test:scripts
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { CREATED, NAMES, importBlocks, only } from "./infra-imports.mjs";

const dir = new URL("../infra/terraform/prod/", import.meta.url);
const tf = readdirSync(dir)
  .filter((f) => f.endsWith(".tf") && f !== "imports.tf")
  .map((f) => readFileSync(new URL(f, dir), "utf8"))
  .join("\n");

const found = {
  accountId: "acc",
  zoneId: "zone",
  zoneActive: true,
  workerId: "w1",
  idpId: "idp",
  policies: { owner: "p1", ci: "p2", public: "p3" },
  apps: { workers_dev: "app1", site_public: "app2" },
  domains: { apex: "d1", www: "d2" },
  caa: { "letsencrypt.org": "r1", "pki.goog": "r2" },
  dmarcId: "r3",
  emailRuleId: "rule",
  emailAddressId: "addr",
  webAnalyticsSite: "site",
};

const addresses = (text) =>
  [...text.matchAll(/to = ([^\n]+)/g)].map((m) =>
    m[1].replace(/\[[^\]]*\]$/, ""),
  );

// Incident of 2026-12-11 (HCP Terraform breach): the state was out of reach.
// Every resource of the production root must be imported, or knowingly
// created: a resource forgotten here would be created a second time.
test("every production resource is imported or knowingly created", () => {
  const declared = [...tf.matchAll(/^resource "(\w+)" "(\w+)"/gm)].map(
    (m) => `${m[1]}.${m[2]}`,
  );
  const imported = new Set(addresses(importBlocks(found)));
  for (const resource of declared) {
    assert.ok(
      imported.has(resource) || CREATED.includes(resource),
      `${resource} is neither imported nor in CREATED`,
    );
  }
  for (const resource of imported) {
    assert.ok(declared.includes(resource), `${resource} is not declared`);
  }
});

test("the names match the Terraform configuration", () => {
  assert.match(tf, new RegExp(`default\\s*=\\s*"${NAMES.domain}"`));
  assert.match(tf, new RegExp(`default\\s*=\\s*"${NAMES.worker}"`));
  assert.match(tf, new RegExp(`default\\s*=\\s*"${NAMES.mediaBucket}"`));
  assert.match(tf, new RegExp(`default\\s*=\\s*"${NAMES.mediaSubdomain}"`));
  for (const name of Object.values(NAMES.policies)) {
    assert.ok(tf.includes(`name       = "${name}"`), name);
  }
  assert.ok(tf.includes(`name             = "${NAMES.apps.workers_dev}"`));
  assert.ok(tf.includes(`name       = "blog: \${var.domain} (public)"`));
  assert.ok(tf.includes(`name    = "${NAMES.contactRule}"`));
  for (const value of NAMES.caa) assert.ok(tf.includes(`"${value}"`), value);
});

test("writes the IDs in the provider's import formats", () => {
  const text = importBlocks(found);
  assert.match(text, /to = cloudflare_zone\.site\n  id = "zone"/);
  assert.match(text, /cloudflare_worker\.site\n  id = "acc\/w1"/);
  assert.match(
    text,
    /cloudflare_r2_bucket\.media\n  id = "acc\/blog-media\/default"/,
  );
  assert.match(
    text,
    /access_identity_provider\.otp\n  id = "accounts\/acc\/idp"/,
  );
  assert.match(text, /access_policy\.ci\n  id = "acc\/p2"/);
  assert.match(text, /cloudflare_zone_setting\.ssl\[0\]\n  id = "zone\/ssl"/);
  assert.match(text, /caa\["pki\.goog"\]\n  id = "zone\/r2"/);
  assert.match(
    text,
    /r2_custom_domain\.media\[0\]\n  id = "acc\/blog-media\/media\.stevecombat\.fr"/,
  );
});

test("a pending zone imports nothing that needs an active zone", () => {
  const text = importBlocks({ ...found, zoneActive: false });
  assert.doesNotMatch(text, /\[0\]|\["/);
});

test("refuses to write an import without its ID", () => {
  assert.throws(
    () => importBlocks({ ...found, dmarcId: undefined }),
    /cloudflare_dns_record\.dmarc/,
  );
});

test("a lookup must match exactly one resource", () => {
  assert.equal(only([1, 2], (x) => x === 2, "two").valueOf(), 2);
  assert.throws(() => only([1, 1], (x) => x === 1, "one"), /found 2/);
  assert.throws(() => only([], () => true, "zone"), /found 0/);
});

test("the file holds no secret and no address", () => {
  const text = importBlocks(found);
  assert.doesNotMatch(text, /@/);
});
