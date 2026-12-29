// Unit tests of the IndexNow submission: pnpm test:scripts
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  ENDPOINT,
  MAX_URLS,
  changedUrls,
  liveSitemap,
  parseSitemap,
  payloads,
  readKey,
  sitemapLocs,
  submit,
} from "./indexnow.mjs";

const SITE = "https://stevecombat.fr";
const KEY = "indexnow-test-key";

const sitemap = (pages) =>
  `<?xml version="1.0"?><urlset>${Object.entries(pages)
    .map(
      ([loc, lastmod]) =>
        `<url><loc>${loc}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}<xhtml:link rel="alternate" hreflang="en-US" href="${SITE}/en/"/></url>`,
    )
    .join("")}</urlset>`;
const index = `<sitemapindex><sitemap><loc>${SITE}/sitemap-0.xml</loc><lastmod>2026-12-18</lastmod></sitemap></sitemapindex>`;

/** A fetch that answers from a table of URL → body or [status, body]. */
function fakeFetch(table, calls = []) {
  return async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const answer = table[String(url)] ?? [404, "not found"];
    const [status, body] = Array.isArray(answer) ? answer : [200, answer];
    return { status, text: async () => body };
  };
}

describe("the key file", () => {
  it("is in the public directory of the site, holding its own name", () => {
    assert.match(readKey(), /^[A-Za-z0-9-]{8,128}$/);
  });
  it("ignores other text files and refuses a missing key", () => {
    const dir = mkdtempSync(join(tmpdir(), "indexnow-"));
    writeFileSync(join(dir, "humans-and-more.txt"), "hello\n");
    assert.throws(() => readKey(dir), /found 0/);
    writeFileSync(join(dir, `${KEY}.txt`), `${KEY}\n`);
    assert.equal(readKey(dir), KEY);
  });
});

describe("sitemaps", () => {
  it("reads the sitemaps of an index", () => {
    assert.deepEqual(sitemapLocs(index), [`${SITE}/sitemap-0.xml`]);
  });
  it("reads each page with its lastmod, not the alternate links", () => {
    const pages = parseSitemap(
      sitemap({ [`${SITE}/`]: "", [`${SITE}/a/?x=1&amp;y=2`]: "2026-12-17" }),
    );
    assert.deepEqual(
      [...pages],
      [
        [`${SITE}/`, ""],
        [`${SITE}/a/?x=1&y=2`, "2026-12-17"],
      ],
    );
  });
  it("reads the sitemap a site serves, on the site asked for", async () => {
    const pages = await liveSitemap(
      SITE,
      fakeFetch({
        [`${SITE}/sitemap-index.xml`]: index,
        [`${SITE}/sitemap-0.xml`]: sitemap({ [`${SITE}/`]: "" }),
      }),
    );
    assert.deepEqual([...pages.keys()], [`${SITE}/`]);
  });
  it("refuses an empty or missing sitemap", async () => {
    await assert.rejects(
      liveSitemap(
        SITE,
        fakeFetch({
          [`${SITE}/sitemap-index.xml`]: index,
          [`${SITE}/sitemap-0.xml`]: "<urlset></urlset>",
        }),
      ),
      /lists no page/,
    );
    await assert.rejects(liveSitemap(SITE, fakeFetch({})), /status 404/);
  });
});

describe("changed URLs", () => {
  const before = new Map([
    [`${SITE}/`, ""],
    [`${SITE}/kept/`, "2026-12-01"],
    [`${SITE}/updated/`, "2026-12-01"],
    [`${SITE}/removed/`, "2026-12-01"],
  ]);
  it("announces nothing when the sitemap is the same", () => {
    assert.deepEqual(changedUrls(before, new Map(before)), []);
  });
  it("announces added, updated and removed pages only", () => {
    const after = new Map([
      [`${SITE}/`, ""],
      [`${SITE}/kept/`, "2026-12-01"],
      [`${SITE}/updated/`, "2026-12-20"],
      [`${SITE}/added/`, "2026-12-20"],
    ]);
    assert.deepEqual(changedUrls(before, after), [
      `${SITE}/added/`,
      `${SITE}/removed/`,
      `${SITE}/updated/`,
    ]);
  });
});

describe("submission", () => {
  it("builds the request the protocol asks for", () => {
    assert.deepEqual(
      payloads(SITE, KEY, [`${SITE}/a/`, "https://other.example/b/"]),
      [
        {
          host: "stevecombat.fr",
          key: KEY,
          keyLocation: `${SITE}/${KEY}.txt`,
          urlList: [`${SITE}/a/`],
        },
      ],
    );
  });
  it("splits above the protocol's limit", () => {
    const urls = Array.from(
      { length: MAX_URLS + 1 },
      (_, i) => `${SITE}/${i}/`,
    );
    assert.deepEqual(
      payloads(SITE, KEY, urls).map((body) => body.urlList.length),
      [MAX_URLS, 1],
    );
  });
  it("posts the URLs once the key file is served", async () => {
    const calls = [];
    const count = await submit(
      SITE,
      KEY,
      [`${SITE}/a/`],
      fakeFetch(
        { [`${SITE}/${KEY}.txt`]: `${KEY}\n`, [ENDPOINT]: [202, ""] },
        calls,
      ),
    );
    assert.equal(count, 1);
    const post = calls.at(-1);
    assert.equal(post.url, ENDPOINT);
    assert.equal(post.init.method, "POST");
    assert.deepEqual(JSON.parse(post.init.body).urlList, [`${SITE}/a/`]);
  });
  it("sends nothing while the key file is not served", async () => {
    const calls = [];
    await assert.rejects(
      submit(SITE, KEY, [`${SITE}/a/`], fakeFetch({}, calls)),
      /not served yet/,
    );
    assert.ok(calls.every((call) => call.url !== ENDPOINT));
  });
  it("fails when the search engines refuse the submission", async () => {
    await assert.rejects(
      submit(
        SITE,
        KEY,
        [`${SITE}/a/`],
        fakeFetch({
          [`${SITE}/${KEY}.txt`]: KEY,
          [ENDPOINT]: [403, "bad key"],
        }),
      ),
      /answered 403: bad key/,
    );
  });
});

// A failed announcement must never fail or roll back a deployment that went
// well, and the list must be computed while production still serves the
// previous build.
describe("deploy workflow", () => {
  const text = readFileSync(
    new URL("../../.github/workflows/deploy.yml", import.meta.url),
    "utf8",
  );
  const step = (run) => {
    const start = text.indexOf(`run: ${run}`);
    assert.notEqual(start, -1, `deploy.yml runs "${run}"`);
    const from = text.lastIndexOf("\n      - ", start);
    const next = text.indexOf("\n      - ", start);
    return {
      at: start,
      body: text.slice(from, next === -1 ? undefined : next),
    };
  };
  it("plans before the upload and submits after the release", () => {
    assert.ok(step("pnpm indexnow:plan").at < step("pnpm deploy:upload").at);
    assert.ok(
      step("pnpm indexnow:submit").at >
        step("pnpm deploy:release production").at,
    );
  });
  it("never fails the deployment", () => {
    for (const run of ["pnpm indexnow:plan", "pnpm indexnow:submit"]) {
      assert.match(step(run).body, /continue-on-error: true/);
    }
  });
});
