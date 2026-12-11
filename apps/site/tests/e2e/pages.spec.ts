import { expect, test } from "@playwright/test";

const PAGES = [
  "/",
  "/articles/",
  "/articles/durcir-un-pipeline-github-actions/",
  "/notes/",
  "/notes/piege-tags-docker-latest/",
  "/labs/",
  "/labs/s1d1-boucle-de-rendu-wgpu/",
  "/dossiers/",
  "/dossiers/supply-chain-logicielle/",
  "/tags/",
  "/tags/securite/",
  "/mentions-legales/",
  "/en/",
  "/en/articles/hardening-a-github-actions-pipeline/",
  "/en/series/software-supply-chain/",
  "/en/legal-notice/",
];

for (const path of PAGES) {
  test(`${path} renders without errors`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page.locator("html")).toHaveAttribute(
      "lang",
      path.startsWith("/en/") ? "en" : "fr",
    );
    expect(errors).toEqual([]);
  });
}

test("drafts are never published", async ({ page, request }) => {
  expect((await request.get("/articles/brouillon-non-publie/")).status()).toBe(
    404,
  );
  const index = await (await request.get("/search-index.json")).text();
  expect(index).not.toContain("Brouillon");
  await page.goto("/articles/");
  await expect(page.getByText("Brouillon")).toHaveCount(0);
});

test("article page: highlight, meta, episodes, end of article", async ({
  page,
}) => {
  await page.goto("/articles/durcir-un-pipeline-github-actions/");
  await expect(page.locator("h1 mark.hl")).toHaveText("Durcir");
  await expect(page.locator(".meta")).toContainText(
    "mis à jour le 3 janvier 2027",
  );
  await page.locator(".changes summary").click();
  await expect(page.locator(".changes")).toContainText(
    "Ajout de la section sur Renovate",
  );
  await page.locator(".ep summary").click();
  await expect(page.locator(".ep .cur")).toContainText("← ici");
  // Last visible line of a tree always uses └──.
  await expect(page.locator(".ep .tree li .br").last()).toHaveText("└── ");
  await expect(page.locator(".pn .pv")).toContainText("Épisode 2");
  await expect(page.locator(".endbox")).toContainText(
    'grep -rl "durcir-un-pipeline-github-actions"',
  );
  await expect(page.locator(".endbox")).toContainText("ls voir-aussi/");
  await expect(
    page.locator("figure.diagram, .katex-display").first(),
  ).toBeVisible();
});

test("a timeline renders as a git log", async ({ page }) => {
  await page.goto("/articles/canary-cloudflare-workers/");
  const tl = page.locator("figure.tl");
  await expect(tl.locator(".tl-cmd")).toHaveText("$ git log --reverse canary");
  await expect(tl.locator(".tl-item")).toHaveCount(3);
  await expect(tl.locator(".tl-item.minor .tl-g")).toHaveText("o");
  await expect(tl.locator(".tl-link")).toHaveAttribute(
    "href",
    "https://developers.cloudflare.com/workers/",
  );
});

test("dossier page shows planned episodes as TODO, last line with └──", async ({
  page,
}) => {
  await page.goto("/dossiers/supply-chain-logicielle/");
  await expect(page.locator(".tree .todo")).toHaveCount(2);
  await expect(page.locator(".tree li .br").last()).toHaveText("└── ");
  await page.goto("/dossiers/s1d1/");
  // Planned episodes hidden: the last published episode gets └──.
  await expect(page.locator(".tree .todo")).toHaveCount(0);
  await expect(page.locator(".tree li").last()).toContainText("└──");
});

test("language link points to the translation, under its English slug", async ({
  page,
}) => {
  await page.goto("/articles/durcir-un-pipeline-github-actions/");
  await page.locator(".site-nav .lang a").click();
  await expect(page).toHaveURL(
    "/en/articles/hardening-a-github-actions-pipeline/",
  );
  await expect(page.locator('link[hreflang="fr"]')).toHaveAttribute(
    "href",
    "https://stevecombat.fr/articles/durcir-un-pipeline-github-actions/",
  );
  await page.locator(".site-nav .lang a").click();
  await expect(page).toHaveURL("/articles/durcir-un-pipeline-github-actions/");
  // Dossiers and tags too: their English slugs differ.
  await page.goto("/dossiers/supply-chain-logicielle/");
  await expect(page.locator('link[hreflang="en"]')).toHaveAttribute(
    "href",
    "https://stevecombat.fr/en/series/software-supply-chain/",
  );
  await page.goto("/tags/securite/");
  await expect(page.locator('link[hreflang="en"]')).toHaveAttribute(
    "href",
    "https://stevecombat.fr/en/tags/security/",
  );
});

test("feeds, sitemap and Open Graph images exist", async ({ request }) => {
  for (const path of [
    "/rss.xml",
    "/articles/rss.xml",
    "/notes/rss.xml",
    "/labs/rss.xml",
    "/tags/securite/rss.xml",
    "/en/rss.xml",
    "/sitemap-index.xml",
  ]) {
    const res = await request.get(path);
    expect(res.status(), path).toBe(200);
  }
  const og = await request.get(
    "/og/articles/durcir-un-pipeline-github-actions.png",
  );
  expect(og.status()).toBe(200);
  expect(og.headers()["content-type"]).toContain("image/png");
});

test("French titles get their no-break spaces, in the page and its metadata", async ({
  page,
  request,
}) => {
  const path = "/articles/canary-cloudflare-workers/";
  await page.goto(path);
  await expect(page.locator("h1")).toContainText("Workers : rollback");
  await expect(page).toHaveTitle(/Workers : rollback/);
  const listing = await (await request.get("/articles/")).text();
  expect(listing).toContain("Workers : rollback");
});
