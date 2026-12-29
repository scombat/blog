// Presence checks run against a deployed site: the French and English home
// pages, feeds, sitemap and the 404. Used on PR environments, on the canary
// (pinned to the new version) and on production after promotion.
//
//   SITE_URL=https://stevecombat.fr node scripts/deploy/smoke.mjs
//   (optional) EXPECT_VERSION=<tag>  WORKER_NAME=blog  VERSION_ID=<id>
//   (optional) ACCESS_CLIENT_ID / ACCESS_CLIENT_SECRET behind Cloudflare Access

export const checks = [
  { path: "/", status: 200, contains: '<html lang="fr"' },
  { path: "/en/", status: 200, contains: '<html lang="en"' },
  { path: "/rss.xml", status: 200, contains: "<rss" },
  { path: "/en/rss.xml", status: 200, contains: "<rss" },
  { path: "/sitemap-index.xml", status: 200, contains: "<sitemapindex" },
  { path: "/robots.txt", status: 200, contains: "Sitemap: " },
  { path: "/sitemap.xml", status: 301 },
  {
    path: "/__smoke-check-missing-page__/",
    status: 404,
    contains: '<html lang="fr"',
  },
  {
    path: "/en/__smoke-check-missing-page__/",
    status: 404,
    contains: '<html lang="en"',
  },
];

/** Headers for Cloudflare Access and for pinning one Worker version. */
export function requestHeaders(env) {
  const headers = { "User-Agent": "stevecombat-smoke/1" };
  if (env.ACCESS_CLIENT_ID && env.ACCESS_CLIENT_SECRET) {
    headers["CF-Access-Client-Id"] = env.ACCESS_CLIENT_ID;
    headers["CF-Access-Client-Secret"] = env.ACCESS_CLIENT_SECRET;
  }
  if (env.WORKER_NAME && env.VERSION_ID) {
    headers["Cloudflare-Workers-Version-Overrides"] =
      `${env.WORKER_NAME}="${env.VERSION_ID}"`;
  }
  return headers;
}

/** Returns the list of failures for one response (empty when it passes). */
export function evaluate(check, { status, body, version }, expectVersion) {
  const failures = [];
  if (status !== check.status)
    failures.push(`status ${status}, expected ${check.status}`);
  if (check.contains && !body.includes(check.contains))
    failures.push(`missing ${check.contains}`);
  if (expectVersion && version !== expectVersion) {
    failures.push(
      `served by version ${version ?? "unknown"}, expected ${expectVersion}`,
    );
  }
  return failures;
}

export async function smoke(env = process.env) {
  const base = env.SITE_URL;
  if (!base) throw new Error("SITE_URL is required.");
  const headers = requestHeaders(env);
  const failures = [];
  for (const check of checks) {
    const url = new URL(check.path, base);
    let result;
    try {
      const response = await fetch(url, { headers, redirect: "manual" });
      result = {
        status: response.status,
        body: await response.text(),
        version: response.headers.get("X-Site-Version") ?? undefined,
      };
    } catch (error) {
      failures.push(`${url}: ${error.message}`);
      continue;
    }
    for (const failure of evaluate(check, result, env.EXPECT_VERSION)) {
      failures.push(`${url}: ${failure}`);
    }
  }
  return failures;
}

/**
 * True when every failure only says another version answered. Right after a
 * deployment change, the edge can still route by the old split and ignore the
 * version override until the change has propagated (Cloudflare docs, "When
 * overrides are ignored").
 */
export function onlyStaleVersion(failures) {
  return (
    failures.length > 0 &&
    failures.every((f) => f.includes("served by version"))
  );
}

/**
 * Smoke checks after a deployment change: retried while the only failures are
 * an old version still answering. Any other failure is returned at once.
 */
export async function smokeAfterDeploy(
  env,
  {
    attempts = 12,
    delayMs = 10_000,
    run = smoke,
    sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  } = {},
) {
  let failures = await run(env);
  for (let i = 1; i < attempts && onlyStaleVersion(failures); i++) {
    await sleep(delayMs);
    failures = await run(env);
  }
  return failures;
}

/**
 * True when the address is meant for everyone: the site's own domain. Every
 * workers.dev address (PR environments, production before the zone) is behind
 * Cloudflare Access.
 */
export function isPublicSite(siteUrl) {
  return !new URL(siteUrl).hostname.endsWith(".workers.dev");
}

/**
 * The smoke checks as a visitor sends them: no Access credentials, no version
 * override. The other checks go through the CI service token, so they pass on
 * a site nobody else can open (incident of 2026-12-07: stevecombat.fr sent
 * every visitor to the Access login while each deployment was green).
 *
 * Retried for a short while: an Access change made by the same deployment can
 * take a moment to reach the edge.
 */
export async function publicSmoke(
  env,
  {
    attempts = 6,
    delayMs = 10_000,
    run = smoke,
    sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  } = {},
) {
  const visitor = {
    ...env,
    ACCESS_CLIENT_ID: "",
    ACCESS_CLIENT_SECRET: "",
    VERSION_ID: "",
    EXPECT_VERSION: "",
  };
  let failures = await run(visitor);
  for (let i = 1; i < attempts && failures.length > 0; i++) {
    await sleep(delayMs);
    failures = await run(visitor);
  }
  return failures;
}

/**
 * The smoke checks of a PR environment, retried until they pass. A Worker that
 * was just created is not served by every Cloudflare server at once: for a
 * while, some requests get Cloudflare's own 404, which never reaches the
 * Worker (PR 39 on 2026-12-29: one request out of nine still failed a minute
 * after the deployment, and the same job passed when it was run again).
 *
 * Each failed attempt is logged, so the run shows how the environment came up.
 */
export async function previewSmoke(
  env,
  {
    attempts = 18,
    delayMs = 10_000,
    run = smoke,
    sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
    log = console.log,
  } = {},
) {
  let failures = await run(env);
  for (let i = 1; i < attempts && failures.length > 0; i++) {
    log(
      `Attempt ${i} of ${attempts}: ${failures.length} failure(s), trying again.\n- ${failures.join("\n- ")}`,
    );
    await sleep(delayMs);
    failures = await run(env);
  }
  return failures;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const failures = await smoke();
  if (failures.length > 0) {
    console.error(`Smoke checks failed:\n- ${failures.join("\n- ")}`);
    process.exit(1);
  }
  console.log(`Smoke checks passed on ${process.env.SITE_URL}.`);
}
