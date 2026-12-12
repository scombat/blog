// Reads the credentials Terraform created for CI from the production state
// outputs and passes them, masked, to the next steps of the job.
import { exportEnv, requireEnv } from "./lib.mjs";
import { PROD_STATE, init, output } from "./terraform.mjs";

try {
  const { CLOUDFLARE_ACCOUNT_ID } = requireEnv("CLOUDFLARE_ACCOUNT_ID");
  init("prod", PROD_STATE);
  for (const [name, key] of [
    ["CLOUDFLARE_API_TOKEN", "wrangler_api_token"],
    ["ACCESS_CLIENT_ID", "access_client_id"],
    ["ACCESS_CLIENT_SECRET", "access_client_secret"],
  ]) {
    const value = output("prod", key);
    // An empty production state has no outputs: say so instead of failing
    // later on a missing variable.
    if (!value) {
      throw new Error(
        `No ${key} in the production state: production has not been applied yet.`,
      );
    }
    exportEnv(name, value, { secret: true });
  }
  exportEnv("CLOUDFLARE_ACCOUNT_ID", CLOUDFLARE_ACCOUNT_ID);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
