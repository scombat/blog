// Reads the credentials Terraform created for CI from the production
// workspace outputs (decided by Steve: GitHub only holds the HCP token) and
// passes them, masked, to the next steps of the job.
import { PROD_WORKSPACE, init, output } from "./hcp.mjs";
import { exportEnv, requireEnv } from "./lib.mjs";

try {
  const { CLOUDFLARE_ACCOUNT_ID } = requireEnv("CLOUDFLARE_ACCOUNT_ID");
  init("prod", PROD_WORKSPACE);
  exportEnv(
    "CLOUDFLARE_API_TOKEN",
    output("prod", PROD_WORKSPACE, "wrangler_api_token"),
    { secret: true },
  );
  exportEnv(
    "ACCESS_CLIENT_ID",
    output("prod", PROD_WORKSPACE, "access_client_id"),
    { secret: true },
  );
  exportEnv(
    "ACCESS_CLIENT_SECRET",
    output("prod", PROD_WORKSPACE, "access_client_secret"),
    { secret: true },
  );
  exportEnv("CLOUDFLARE_ACCOUNT_ID", CLOUDFLARE_ACCOUNT_ID);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
