#!/usr/bin/env node
// PreToolUse hook for Bash: blocks commands that must never run from a Claude
// session. Deployments and infrastructure changes only happen in CI, secrets
// are never read, and main is only reached through a reviewed PR.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const rules = [
  {
    pattern: /\bwrangler\s+(deploy|publish|rollback|delete)\b/,
    reason: "Deployments only run in CI.",
  },
  {
    pattern: /\bwrangler\s+versions\s+(deploy|upload)\b/,
    reason: "Deployments only run in CI.",
  },
  {
    pattern: /\bwrangler\s+secret\b/,
    reason: "Worker secrets are managed by Terraform.",
  },
  {
    // The deployment scripts wrap Terraform and Wrangler: same rule.
    pattern:
      /\bdeploy:(infra|credentials|upload|release)\b|scripts\/deploy\/(infra|credentials|upload|release)\.mjs/,
    reason: "Deployments only run in CI.",
  },
  {
    pattern: /\bterraform\b.*\b(apply|destroy|import)\b/,
    reason: "Infrastructure changes only run in CI.",
  },
  {
    pattern: /\bterraform\b.*\bstate\s+(rm|mv|push|replace-provider)\b/,
    reason: "State changes only run in CI.",
  },
  {
    pattern: /\bgit\s+push\b.*(\s--force(?!-with-lease)\b|\s-f\b)/,
    reason: "Force push only with --force-with-lease, on a PR branch.",
  },
  {
    pattern: /\bgit\s+push\b.*\b(origin\s+)?(HEAD:)?main\b/,
    reason: "main only changes through a reviewed PR.",
  },
  {
    pattern:
      /(^|[\s;|&<])(cat|less|more|head|tail|source|\.)\s+[^|;&]*\.(env|dev\.vars)(?!\.example)(\.\S*)?(\s|$)/,
    reason: "Secret files are never read.",
  },
];

export function check(command) {
  for (const rule of rules) {
    if (rule.pattern.test(command)) return rule.reason;
  }
  return null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const input = JSON.parse(readFileSync(0, "utf8") || "{}");
  const reason = check(input?.tool_input?.command ?? "");
  if (reason) {
    process.stderr.write(
      `Blocked by .claude/hooks/guard-bash.mjs: ${reason}\n`,
    );
    process.exit(2);
  }
}
