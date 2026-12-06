// Thin wrapper over Wrangler, run from workers/site with the token that
// credentials.mjs exported. Deploying is CI only (.claude/hooks/guard-bash.mjs).
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { repoRoot, requireEnv, run } from "./lib.mjs";

const workerDir = join(repoRoot, "workers/site");

function wrangler(args, options = {}) {
  return run("pnpm", ["exec", "wrangler", ...args], {
    cwd: workerDir,
    ...options,
  });
}

/** Reads Wrangler's machine-readable output file (ND-JSON). */
export function parseOutputFile(text) {
  return text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line));
}

export function uploadedVersionId(entries) {
  const entry = entries.find(
    (e) => e.type === "version-upload" && e.version_id,
  );
  if (!entry) throw new Error("Wrangler did not report an uploaded version.");
  return entry.version_id;
}

/**
 * Uploads a new version of the Worker with the site build, without sending
 * traffic to it. The tag (short commit SHA) is what X-Site-Version shows.
 */
export function uploadVersion({ name, tag, message, assets }) {
  const outputFile = join(
    mkdtempSync(join(tmpdir(), "wrangler-")),
    "output.json",
  );
  wrangler(
    [
      "versions",
      "upload",
      "--name",
      name,
      "--tag",
      tag,
      "--message",
      message.slice(0, 100),
      "--assets",
      assets,
    ],
    { env: { WRANGLER_OUTPUT_FILE_PATH: outputFile } },
  );
  return uploadedVersionId(parseOutputFile(readFileSync(outputFile, "utf8")));
}

/** Splits traffic between versions, e.g. [{ id, percentage: 10 }, ...]. */
export function deployVersions(name, split, message) {
  const specs = split.map(({ id, percentage }) => `${id}@${percentage}%`);
  wrangler([
    "versions",
    "deploy",
    ...specs,
    "--name",
    name,
    "--message",
    message.slice(0, 100),
    "--yes",
  ]);
}

/**
 * Versions currently receiving traffic, from the Cloudflare API (an empty
 * list means the Worker was never deployed). Any API error stops the release:
 * a failure must never be mistaken for a first deployment, which skips the
 * canary.
 */
export async function currentVersions(name) {
  const { CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN } = requireEnv(
    "CLOUDFLARE_ACCOUNT_ID",
    "CLOUDFLARE_API_TOKEN",
  );
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/workers/scripts/${encodeURIComponent(name)}/deployments`,
    { headers: { Authorization: `Bearer ${CLOUDFLARE_API_TOKEN}` } },
  );
  const body = await response.json();
  if (!response.ok || !body.success) {
    throw new Error(
      `Cannot read the deployments of ${name}: ${JSON.stringify(body.errors ?? response.status)}`,
    );
  }
  return latestDeployment(body.result?.deployments ?? []);
}

/** Versions of the most recent deployment. */
export function latestDeployment(deployments) {
  const latest = [...deployments].sort((a, b) =>
    String(b.created_on).localeCompare(String(a.created_on)),
  )[0];
  return (latest?.versions ?? []).map((v) => ({
    id: v.version_id,
    percentage: Number(v.percentage),
  }));
}
