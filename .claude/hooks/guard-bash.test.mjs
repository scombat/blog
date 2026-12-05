import { test } from "node:test";
import assert from "node:assert/strict";
import { check } from "./guard-bash.mjs";

const blocked = [
  "pnpm exec wrangler deploy",
  "wrangler versions deploy 123@100%",
  "wrangler versions upload",
  "wrangler rollback",
  "wrangler secret put TOKEN",
  "terraform apply -auto-approve",
  "terraform -chdir=infra/terraform/prod destroy",
  "terraform state rm cloudflare_zone.site",
  "git push --force origin feat/x",
  "git push -f",
  "git push origin main",
  "git push origin HEAD:main",
  "cat .env",
  "source .env.local",
  "cat apps/site/.dev.vars",
];

const allowed = [
  "pnpm ci",
  "terraform plan",
  "terraform -chdir=infra/terraform/prod validate",
  "git push -u origin claude/project-thread-kmextr",
  "git push --force-with-lease origin feat/x",
  "git log main..HEAD",
  "cat .env.example",
  "wrangler versions list",
];

for (const command of blocked) {
  test(`blocks: ${command}`, () => assert.ok(check(command)));
}
for (const command of allowed) {
  test(`allows: ${command}`, () => assert.equal(check(command), null));
}
