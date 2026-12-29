#!/usr/bin/env node
// IndexNow: tells Bing, and the other search engines of the protocol, which
// pages changed, instead of waiting for them to read the sitemap again
// (https://www.indexnow.org/documentation).
//
//   pnpm indexnow:plan             before a release: compares the sitemap in
//                                  production with the one of the build and
//                                  writes the URLs that were added, updated
//                                  or removed to INDEXNOW_FILE
//   pnpm indexnow:submit           after the release: submits that list
//   pnpm indexnow:submit --all     submits every URL of the sitemap in
//                                  production (first submission, by hand)
//   --dry-run                      prints what would be sent, sends nothing
//
// Inputs (environment): SITE_URL (default: the site's own domain),
// INDEXNOW_FILE (plan and submit without --all).
//
// The key is not a secret: the protocol requires it to be public, in a file
// served at the root of the site (apps/site/public/<key>.txt). It only proves
// that whoever submits URLs of a host also publishes on that host.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isPublicSite } from "../deploy/smoke.mjs";

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
export const PUBLIC_DIR = join(repoRoot, "apps/site/public");
export const DIST_DIR = join(repoRoot, "apps/site/dist");
export const ENDPOINT = "https://api.indexnow.org/indexnow";
export const DEFAULT_SITE = "https://stevecombat.fr";
/** Most URLs the protocol takes in one request. */
export const MAX_URLS = 10_000;

/**
 * The key, read from its file in the public directory: a file named
 * `<key>.txt` whose content is the key (8 to 128 letters, digits or dashes).
 */
export function readKey(dir = PUBLIC_DIR) {
  const keys = readdirSync(dir)
    .filter((file) => /^[A-Za-z0-9-]{8,128}\.txt$/.test(file))
    .map((file) => file.slice(0, -".txt".length))
    .filter(
      (key) => readFileSync(join(dir, `${key}.txt`), "utf8").trim() === key,
    );
  if (keys.length !== 1) {
    throw new Error(
      `${dir}: expected one IndexNow key file (<key>.txt holding the key), found ${keys.length}.`,
    );
  }
  return keys[0];
}

const decode = (text) =>
  text
    .trim()
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");

/** The sitemaps listed by a sitemap index. */
export function sitemapLocs(indexXml) {
  return [...indexXml.matchAll(/<sitemap>([\s\S]*?)<\/sitemap>/g)]
    .map(([, body]) => body.match(/<loc>([^<]+)<\/loc>/)?.[1])
    .filter(Boolean)
    .map(decode);
}

/** The pages of a sitemap: URL → lastmod ("" when the page has none). */
export function parseSitemap(xml) {
  const pages = new Map();
  for (const [, body] of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const loc = body.match(/<loc>([^<]+)<\/loc>/)?.[1];
    if (!loc) continue;
    const lastmod = body.match(/<lastmod>([^<]+)<\/lastmod>/)?.[1];
    pages.set(decode(loc), lastmod ? lastmod.trim() : "");
  }
  return pages;
}

/**
 * The URLs to announce: added, updated (another lastmod) or removed between
 * two sitemaps. A page without lastmod (home, lists) is announced when it
 * appears or disappears only.
 */
export function changedUrls(before, after) {
  const changed = [];
  for (const [url, lastmod] of after) {
    if (!before.has(url) || before.get(url) !== lastmod) changed.push(url);
  }
  for (const url of before.keys()) {
    if (!after.has(url)) changed.push(url);
  }
  return changed.sort();
}

/** The request bodies for a list of URLs; URLs of another host are left out. */
export function payloads(site, key, urls) {
  const { host, origin } = new URL(site);
  const own = urls.filter((url) => new URL(url).host === host);
  const bodies = [];
  for (let i = 0; i < own.length; i += MAX_URLS) {
    bodies.push({
      host,
      key,
      keyLocation: `${origin}/${key}.txt`,
      urlList: own.slice(i, i + MAX_URLS),
    });
  }
  return bodies;
}

async function fetchText(url, fetcher) {
  const response = await fetcher(url, {
    headers: { "User-Agent": "stevecombat-indexnow/1" },
  });
  if (response.status !== 200) {
    throw new Error(`${url}: status ${response.status}`);
  }
  return response.text();
}

/** The pages of the sitemap a site serves now. */
export async function liveSitemap(site, fetcher = fetch) {
  const index = await fetchText(new URL("/sitemap-index.xml", site), fetcher);
  const pages = new Map();
  for (const loc of sitemapLocs(index)) {
    // Read on the site asked for, whatever host the index names.
    const url = new URL(new URL(loc).pathname, site);
    for (const entry of parseSitemap(await fetchText(url, fetcher))) {
      pages.set(...entry);
    }
  }
  if (pages.size === 0) {
    // An empty sitemap would make every page of the build look new.
    throw new Error(`${site}: the sitemap lists no page.`);
  }
  return pages;
}

/** The pages of the sitemap of a build directory. */
export function builtSitemap(dist = DIST_DIR) {
  const index = readFileSync(join(dist, "sitemap-index.xml"), "utf8");
  const pages = new Map();
  for (const loc of sitemapLocs(index)) {
    const xml = readFileSync(
      join(dist, basename(new URL(loc).pathname)),
      "utf8",
    );
    for (const entry of parseSitemap(xml)) pages.set(...entry);
  }
  if (pages.size === 0) throw new Error(`${dist}: the sitemap lists no page.`);
  return pages;
}

/**
 * Submits the URLs. The key file must already be served by the site: the
 * search engines read it to accept the submission.
 * @returns {Promise<number>} how many URLs were submitted
 */
export async function submit(site, key, urls, fetcher = fetch) {
  const bodies = payloads(site, key, urls);
  if (bodies.length === 0) return 0;
  const { keyLocation } = bodies[0];
  let served;
  try {
    served = (await fetchText(keyLocation, fetcher)).trim();
  } catch (error) {
    throw new Error(`The key file is not served yet (${error.message}).`);
  }
  if (served !== key) {
    throw new Error(`${keyLocation} does not hold the key.`);
  }
  for (const body of bodies) {
    const response = await fetcher(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify(body),
    });
    // 200: received. 202: received, the key is still to be checked.
    if (response.status !== 200 && response.status !== 202) {
      throw new Error(
        `${ENDPOINT} answered ${response.status}: ${(await response.text()).slice(0, 200)}`,
      );
    }
  }
  return bodies.reduce((count, body) => count + body.urlList.length, 0);
}

function listFile(env) {
  if (!env.INDEXNOW_FILE) throw new Error("INDEXNOW_FILE is required.");
  return env.INDEXNOW_FILE;
}

async function main(argv, env) {
  const [command, ...flags] = argv;
  const unknown = flags.filter((f) => f !== "--all" && f !== "--dry-run");
  if (!["plan", "submit"].includes(command) || unknown.length > 0) {
    throw new Error("Usage: indexnow.mjs <plan | submit [--all]> [--dry-run]");
  }
  const site = env.SITE_URL || DEFAULT_SITE;
  if (!isPublicSite(site)) {
    // PR environments and workers.dev addresses are not for search engines.
    console.log(`${site} is not the public site: nothing to do.`);
    if (command === "plan") writeFileSync(listFile(env), "");
    return;
  }

  if (command === "plan") {
    const urls = changedUrls(await liveSitemap(site), builtSitemap());
    writeFileSync(listFile(env), urls.map((url) => `${url}\n`).join(""));
    console.log(`${urls.length} URL(s) to announce after the release.`);
    for (const url of urls) console.log(`- ${url}`);
    return;
  }

  const urls = flags.includes("--all")
    ? [...(await liveSitemap(site)).keys()]
    : readFileSync(listFile(env), "utf8").split("\n").filter(Boolean);
  if (urls.length === 0) {
    console.log("No URL to announce.");
    return;
  }
  const key = readKey();
  if (flags.includes("--dry-run")) {
    for (const body of payloads(site, key, urls)) {
      console.log(JSON.stringify(body, null, 2));
    }
    console.log(`Dry run: ${urls.length} URL(s), nothing sent.`);
    return;
  }
  const count = await submit(site, key, urls);
  console.log(`${count} URL(s) submitted to IndexNow.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await main(process.argv.slice(2), process.env);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
