// Releases an uploaded version.
//
//   Production (validated flow): canary at 10 % for 10 minutes with
//   synthetic traffic on both versions, then promotion to 100 % and a
//   presence check, or rollback to the previous version.
//     node scripts/deploy/release.mjs production
//   PR environment: straight to 100 %, then the smoke checks.
//     node scripts/deploy/release.mjs preview
//
// Inputs (environment): WORKER_NAME, VERSION_ID, VERSION_TAG, SITE_URL,
// CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, ACCESS_CLIENT_ID/SECRET.
import { CANARY, add, decide } from "./canary.mjs";
import { requireEnv, setOutput, sleep, warn } from "./lib.mjs";
import { versionMetrics } from "./metrics.mjs";
import {
  checks,
  isPublicSite,
  publicSmoke,
  requestHeaders,
  smoke,
  smokeAfterDeploy,
} from "./smoke.mjs";
import { currentVersions, deployVersions } from "./wrangler.mjs";

const mode = process.argv[2];

/**
 * After a production deployment on the site's own domain: the site must answer
 * a visitor, without credentials. A failure here is not the fault of the
 * version (no rollback): the deployment fails and the alert issue is opened.
 */
async function requirePublic(env) {
  if (!isPublicSite(env.SITE_URL)) return;
  const failures = await publicSmoke(env);
  if (failures.length > 0) {
    throw new Error(
      `The version is deployed, but the site does not answer a visitor without credentials (Cloudflare Access?):\n- ${failures.join("\n- ")}`,
    );
  }
  console.log(`Public checks passed on ${env.SITE_URL}.`);
}

/** One round of synthetic traffic, pinned to a version: counts 5xx. */
async function syntheticRound(env, versionId) {
  const headers = requestHeaders({ ...env, VERSION_ID: versionId });
  let tally = { requests: 0, errors: 0 };
  for (const { path } of checks) {
    try {
      const response = await fetch(new URL(path, env.SITE_URL), {
        headers,
        redirect: "manual",
      });
      await response.arrayBuffer();
      tally = add(tally, {
        requests: 1,
        errors: response.status >= 500 ? 1 : 0,
      });
    } catch {
      tally = add(tally, { requests: 1, errors: 1 });
    }
  }
  return tally;
}

async function realTraffic(env, since, ids) {
  try {
    const tallies = await versionMetrics({
      accountId: env.CLOUDFLARE_ACCOUNT_ID,
      token: env.CLOUDFLARE_API_TOKEN,
      script: env.WORKER_NAME,
      since,
      until: new Date(),
    });
    return ids.map((id) => tallies.get(id) ?? { requests: 0, errors: 0 });
  } catch (error) {
    warn(
      `Real-traffic metrics unavailable, deciding on synthetic traffic only (${error.message}).`,
    );
    return ids.map(() => ({ requests: 0, errors: 0 }));
  }
}

async function production(env) {
  const name = env.WORKER_NAME;
  const candidate = env.VERSION_ID;
  const previous = (await currentVersions(name)).filter(
    (v) => v.id !== candidate,
  );
  const message = `${env.VERSION_TAG} ${env.RELEASE_MESSAGE ?? ""}`.trim();

  if (previous.length === 0) {
    // First deployment: nothing to compare with or roll back to.
    deployVersions(name, [{ id: candidate, percentage: 100 }], message);
    const failures = await smokeAfterDeploy({
      ...env,
      EXPECT_VERSION: env.VERSION_TAG,
    });
    if (failures.length > 0)
      throw new Error(
        `First deployment fails its checks:\n- ${failures.join("\n- ")}`,
      );
    return;
  }

  // The version serving most of the traffic is the rollback target.
  const current = previous.sort((a, b) => b.percentage - a.percentage)[0].id;
  setOutput("previous_version_id", current);
  deployVersions(
    name,
    [
      { id: candidate, percentage: CANARY.percentage },
      { id: current, percentage: 100 - CANARY.percentage },
    ],
    `canary ${message}`,
  );

  const since = new Date();
  const pinned = {
    ...env,
    VERSION_ID: candidate,
    EXPECT_VERSION: env.VERSION_TAG,
  };
  let smokeFailures = await smokeAfterDeploy(pinned);
  let synthetic = {
    candidate: { requests: 0, errors: 0 },
    current: { requests: 0, errors: 0 },
  };

  const end = Date.now() + CANARY.durationMs;
  while (smokeFailures.length === 0 && Date.now() < end) {
    synthetic = {
      candidate: add(synthetic.candidate, await syntheticRound(env, candidate)),
      current: add(synthetic.current, await syntheticRound(env, current)),
    };
    await sleep(CANARY.intervalMs);
  }
  if (smokeFailures.length === 0) smokeFailures = await smoke(pinned);

  const [realCandidate, realCurrent] = await realTraffic(env, since, [
    candidate,
    current,
  ]);
  const verdict = decide({
    smokeFailures,
    candidate: add(synthetic.candidate, realCandidate),
    current: add(synthetic.current, realCurrent),
  });
  console.log(
    `Canary verdict: ${verdict.promote ? "promote" : "roll back"} (${verdict.reason}).`,
  );

  if (!verdict.promote) {
    deployVersions(
      name,
      [{ id: current, percentage: 100 }],
      `rollback ${message}: ${verdict.reason}`,
    );
    setOutput("rolled_back", "true");
    throw new Error(`Rolled back to ${current}: ${verdict.reason}`);
  }

  deployVersions(name, [{ id: candidate, percentage: 100 }], message);
  const failures = await smokeAfterDeploy({
    ...env,
    EXPECT_VERSION: env.VERSION_TAG,
  });
  if (failures.length > 0) {
    deployVersions(
      name,
      [{ id: current, percentage: 100 }],
      `rollback ${message}: presence check`,
    );
    setOutput("rolled_back", "true");
    throw new Error(`Rolled back after promotion:\n- ${failures.join("\n- ")}`);
  }
}

async function preview(env) {
  deployVersions(
    env.WORKER_NAME,
    [{ id: env.VERSION_ID, percentage: 100 }],
    env.VERSION_TAG,
  );
  // A new Worker can take a few seconds to answer on workers.dev.
  let failures = [];
  for (let attempt = 0; attempt < 6; attempt++) {
    failures = await smoke({ ...env, EXPECT_VERSION: env.VERSION_TAG });
    if (failures.length === 0) return;
    await sleep(10_000);
  }
  throw new Error(`Smoke checks failed:\n- ${failures.join("\n- ")}`);
}

try {
  const env = {
    ...process.env,
    ...requireEnv(
      "WORKER_NAME",
      "VERSION_ID",
      "VERSION_TAG",
      "SITE_URL",
      "CLOUDFLARE_API_TOKEN",
      "CLOUDFLARE_ACCOUNT_ID",
    ),
  };
  if (mode === "production") {
    await production(env);
    await requirePublic(env);
  } else if (mode === "preview") await preview(env);
  else throw new Error("Usage: release.mjs <production|preview>");
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
