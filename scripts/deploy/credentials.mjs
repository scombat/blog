// Reads the credentials Terraform created for CI from the production state
// outputs and passes them, masked, to the next steps of the job.
import { exportEnv, requireEnv } from "./lib.mjs";
import { PROD_STATE, init, output } from "./terraform.mjs";

try {
  const { CLOUDFLARE_ACCOUNT_ID } = requireEnv("CLOUDFLARE_ACCOUNT_ID");
  init("prod", PROD_STATE);
  exportEnv("CLOUDFLARE_API_TOKEN", output("prod", "wrangler_api_token"), {
    secret: true,
  });
  exportEnv("ACCESS_CLIENT_ID", output("prod", "access_client_id"), {
    secret: true,
  });
  exportEnv("ACCESS_CLIENT_SECRET", output("prod", "access_client_secret"), {
    secret: true,
  });
  exportEnv("CLOUDFLARE_ACCOUNT_ID", CLOUDFLARE_ACCOUNT_ID);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
