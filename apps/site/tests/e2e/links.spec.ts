// A broken internal link blocks the PR (framing decision).
import { expect, test } from "@playwright/test";
import { buildRoutes } from "../../scripts/content/check.mjs";
import { loadContent } from "../../scripts/content/lib.mjs";

test("every internal link and asset resolves", async ({ request }) => {
  const sitemap = await (await request.get("/sitemap-0.xml")).text();
  const pages = [
    ...sitemap.matchAll(/<loc>https:\/\/stevecombat\.fr([^<]*)<\/loc>/g),
  ].map((m) => m[1] as string);
  expect(pages.length).toBeGreaterThan(10);
  const seen = new Map<string, number>();
  const broken: string[] = [];
  for (const page of pages) {
    const html = await (await request.get(page)).text();
    const refs = [
      ...html.matchAll(/(?:href|src)="(\/[^"#]*)(?:#[^"]*)?"/g),
    ].map((m) => m[1] as string);
    for (const ref of refs) {
      if (!seen.has(ref)) seen.set(ref, (await request.get(ref)).status());
      if (seen.get(ref) !== 200)
        broken.push(`${page} → ${ref} (${seen.get(ref)})`);
    }
  }
  expect(broken).toEqual([]);
});

test("every in-page anchor has a target", async ({ page }) => {
  await page.goto("/articles/durcir-un-pipeline-github-actions/");
  const missing = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')]
      .map((a) => decodeURIComponent(a.hash.slice(1)))
      .filter((id) => id && !document.getElementById(id)),
  );
  expect(missing).toEqual([]);
});

// pnpm check:content checks links on the sources, without a build: its model of
// the site's pages must cover every page the build makes.
test("check:content knows every page the site builds", async ({ request }) => {
  const routes = buildRoutes(
    await loadContent(new URL("../fixtures/content", import.meta.url).pathname),
  );
  const sitemap = await (await request.get("/sitemap-0.xml")).text();
  const pages = [
    ...sitemap.matchAll(/<loc>https:\/\/stevecombat\.fr([^<]*)<\/loc>/g),
  ].map((m) => m[1] as string);
  expect(pages.filter((p) => !routes.has(p))).toEqual([]);
});
