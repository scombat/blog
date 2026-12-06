// Shared helpers for the deployment scripts. They run in CI (GitHub
// Actions); every script can also be run by hand with the same variables.
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Deployments only run in CI, never from a Claude session (CLAUDE.md).
if (
  process.env.CLAUDECODE &&
  /(infra|credentials|upload|release)\.mjs$/.test(process.argv[1] ?? "")
) {
  console.error("Deployments only run in CI.");
  process.exit(1);
}

export const repoRoot = fileURLToPath(new URL("../..", import.meta.url));

export function requireEnv(...names) {
  const missing = names.filter((name) => !process.env[name]);
  if (missing.length > 0) {
    throw new Error(`Missing environment variables: ${missing.join(", ")}`);
  }
  return Object.fromEntries(names.map((name) => [name, process.env[name]]));
}

/** Runs a command, streams its output, throws on failure. */
export function run(command, args, options = {}) {
  console.log(`$ ${command} ${args.join(" ")}`);
  const result = spawnSync(command, args, {
    stdio: options.capture ? ["ignore", "pipe", "inherit"] : "inherit",
    encoding: "utf8",
    cwd: options.cwd ?? repoRoot,
    env: { ...process.env, ...options.env },
  });
  if (result.status !== 0) {
    throw new Error(`${command} exited with ${result.status}`);
  }
  return result.stdout ?? "";
}

/** Hides a value from the GitHub Actions logs. */
export function mask(value) {
  if (process.env.GITHUB_ACTIONS && value) console.log(`::add-mask::${value}`);
}

/** Exposes a value to the next steps of the job. */
export function exportEnv(name, value, { secret = false } = {}) {
  if (secret) mask(value);
  if (process.env.GITHUB_ENV) {
    appendFileSync(process.env.GITHUB_ENV, `${name}=${value}\n`);
  }
  process.env[name] = value;
}

export function setOutput(name, value) {
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
  }
  console.log(`${name}=${value}`);
}

export function warn(message) {
  console.log(
    process.env.GITHUB_ACTIONS
      ? `::warning::${message}`
      : `warning: ${message}`,
  );
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
