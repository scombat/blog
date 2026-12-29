// Terraform runs in CI. The state lives in the private R2 bucket
// blog-tfstate, one object per root and PR (docs/infrastructure.md). Each
// secret is read from the step's environment and only handed to Terraform.
import { join } from "node:path";
import { repoRoot, run } from "./lib.mjs";

export const roots = {
  prod: join(repoRoot, "infra/terraform/prod"),
  preview: join(repoRoot, "infra/terraform/preview"),
};

export const PROD_STATE = "prod/terraform.tfstate";

export function previewState(prNumber) {
  if (!/^[1-9]\d*$/.test(String(prNumber))) {
    throw new Error(`Invalid PR number: ${prNumber}`);
  }
  return `preview/pr-${prNumber}/terraform.tfstate`;
}

/**
 * Environment of a Terraform run, built from the GitHub secrets of the step:
 * the R2 key of the state bucket, the blog-terraform token, the account and
 * the personal addresses of the production root.
 */
export function terraformEnv(env = process.env) {
  const required = [
    "CLOUDFLARE_ACCOUNT_ID",
    "CLOUDFLARE_TERRAFORM_TOKEN",
    "TF_STATE_ACCESS_KEY_ID",
    "TF_STATE_SECRET_ACCESS_KEY",
  ];
  const missing = required.filter((name) => !env[name]);
  if (missing.length > 0) {
    throw new Error(`Missing environment variables: ${missing.join(", ")}`);
  }
  const vars = {
    AWS_ENDPOINT_URL_S3: `https://${env.CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    AWS_ACCESS_KEY_ID: env.TF_STATE_ACCESS_KEY_ID,
    AWS_SECRET_ACCESS_KEY: env.TF_STATE_SECRET_ACCESS_KEY,
    CLOUDFLARE_API_TOKEN: env.CLOUDFLARE_TERRAFORM_TOKEN,
    TF_VAR_account_id: env.CLOUDFLARE_ACCOUNT_ID,
    TF_IN_AUTOMATION: "1",
  };
  // Only the production root declares them; the preview root ignores them.
  if (env.TF_VAR_ACCESS_EMAIL)
    vars.TF_VAR_access_email = env.TF_VAR_ACCESS_EMAIL;
  if (env.TF_VAR_CONTACT_FORWARD_TO) {
    vars.TF_VAR_contact_forward_to = env.TF_VAR_CONTACT_FORWARD_TO;
  }
  return vars;
}

export function terraform(root, args, options = {}) {
  return run("terraform", [`-chdir=${roots[root]}`, ...args], {
    ...options,
    env: { ...terraformEnv(), ...options.env },
  });
}

/** Pause before each new attempt of `terraform init`, in seconds: three attempts in all. */
export const INIT_PAUSES_SECONDS = [15, 45];

/** Blocks for a while: the Terraform helpers are synchronous. */
function pause(seconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, seconds * 1000);
}

/**
 * Initializes a root on the state object `key` of the bucket.
 *
 * `terraform init` downloads the providers. A download that fails for a moment
 * failed a whole production deployment (incident of 2026-12-29, issue 67: the
 * checksums of the Cloudflare provider timed out on GitHub Releases). The init
 * changes nothing in the infrastructure, so it is tried again after a pause.
 * Only a failed Terraform command is retried, and never a plan or an apply.
 */
export function init(
  root,
  key,
  {
    pauses = INIT_PAUSES_SECONDS,
    wait = pause,
    log = console.error,
    attempt = () =>
      terraform(root, [
        "init",
        "-input=false",
        "-reconfigure",
        `-backend-config=key=${key}`,
      ]),
  } = {},
) {
  for (let i = 0; ; i++) {
    try {
      attempt();
      return;
    } catch (error) {
      // lib.mjs run(): "<command> exited with <status>". Anything else (a
      // missing variable, an unknown root) would fail the same way again.
      if (i >= pauses.length || !/ exited with /.test(error.message)) {
        throw error;
      }
      log(
        `terraform init: attempt ${i + 1} failed (${error.message}), new attempt in ${pauses[i]} s.`,
      );
      wait(pauses[i]);
    }
  }
}

export function output(root, name) {
  return terraform(root, ["output", "-raw", name], { capture: true }).trim();
}
