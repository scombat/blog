// Uploads the site build as a new version of a Worker, without traffic.
//   WORKER_NAME=blog VERSION_TAG=abc1234 node scripts/deploy/upload.mjs
import { join } from "node:path";
import { repoRoot, requireEnv, setOutput } from "./lib.mjs";
import { uploadVersion } from "./wrangler.mjs";

try {
  const { WORKER_NAME, VERSION_TAG } = requireEnv(
    "WORKER_NAME",
    "VERSION_TAG",
    "CLOUDFLARE_API_TOKEN",
    "CLOUDFLARE_ACCOUNT_ID",
  );
  const id = uploadVersion({
    name: WORKER_NAME,
    tag: VERSION_TAG,
    message: process.env.RELEASE_MESSAGE || VERSION_TAG,
    assets: process.env.SITE_DIST || join(repoRoot, "apps/site/dist"),
  });
  setOutput("version_id", id);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
