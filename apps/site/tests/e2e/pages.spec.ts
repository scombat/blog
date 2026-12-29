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

// Pages whose text lives in a template have no Markdown version.
const HTML_ONLY = ["/mentions-legales/", "/en/legal-notice/"];

test("each page has a Markdown version next to it", async ({ request }) => {
  for (const path of PAGES.filter((p) => !HTML_ONLY.includes(p))) {
    const res = await request.get(`${path}index.md`);
    expect(res.status(), path).toBe(200);
    const markdown = await res.text();
    expect(markdown, path).toMatch(/^# \S/);
    expect(markdown, path).toContain(`https://stevecombat.fr${path}\n`);
    expect(markdown, path).not.toContain("<html");
  }
  for (const path of HTML_ONLY) {
    expect((await request.get(`${path}index.md`)).status(), path).toBe(404);
  }
});

test("the Markdown version of a piece is its text, without its frontmatter", async ({
  request,
}) => {
  const markdown = await (
    await request.get("/articles/durcir-un-pipeline-github-actions/index.md")
  ).text();
  expect(markdown).toMatch(/^# Durcir un pipeline GitHub Actions\n/);
  expect(markdown).toContain("- Publié le\u00a0: 2026-12-12\n");
  expect(markdown).toContain("- Mis à jour le\u00a0: 2027-01-03\n");
  expect(markdown).toContain(
    "https://stevecombat.fr/en/articles/hardening-a-github-actions-pipeline/",
  );
  // The text as written: callouts, code and formulas keep their syntax.
  expect(markdown).toContain("> [!tip] Astuce Renovate");
  expect(markdown).toContain(
    '```diff lang=yaml title=".github/workflows/ci.yml"',
  );
  expect(markdown).toContain("$$\nP = 1 - \\prod_{i=1}^{n} (1 - p_i)\n$$");
  // An image is its alternative text: its relative path leads nowhere here.
  expect(markdown).toContain("Schéma du pipeline : commit, CI, déploiement");
  expect(markdown).not.toContain("pipeline.svg");
  expect(markdown).not.toMatch(/^draft:|^featured:|^translationOf:/m);
});

test("the icons asked by convention are served and named in the page", async ({
  page,
  request,
}) => {
  const ico = await request.get("/favicon.ico");
  expect(ico.status()).toBe(200);
  expect((await ico.body()).subarray(0, 4).toString("hex")).toBe("00000100");
  const apple = await request.get("/apple-touch-icon.png");
  expect(apple.status()).toBe(200);
  expect(apple.headers()["content-type"]).toContain("image/png");
  const png = await apple.body();
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([180, 180]);
  await page.goto("/en/");
  await expect(page.locator('link[rel="icon"][sizes]')).toHaveAttribute(
    "href",
    "/favicon.ico",
  );
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
    "href",
    "/apple-touch-icon.png",
  );
});

test("llms.txt lists the published pieces of its language, in Markdown", async ({
  request,
}) => {
  for (const [path, piece, other] of [
    [
      "/llms.txt",
      "/articles/durcir-un-pipeline-github-actions/index.md",
      "/en/llms.txt",
    ],
    [
      "/en/llms.txt",
      "/en/articles/hardening-a-github-actions-pipeline/index.md",
      "/llms.txt",
    ],
  ] as const) {
    const res = await request.get(path);
    expect(res.status(), path).toBe(200);
    expect(res.headers()["content-type"], path).toContain("text/plain");
    const text = await res.text();
    expect(text, path).toMatch(/^# Steve Combat\n\n> \S/);
    expect(text, path).toContain(`(https://stevecombat.fr${piece}): `);
    expect(text, path).toContain(`https://stevecombat.fr${other}\n`);
    expect(text, path).not.toContain("brouillon-non-publie");
    // Every link opens something the site serves.
    const links = [...text.matchAll(/\]\(https:\/\/stevecombat\.fr([^)]+)\)/g)];
    expect(links.length, path).toBeGreaterThan(3);
    for (const [, target] of links) {
      expect((await request.get(target as string)).status(), target).toBe(200);
    }
  }
  // A French piece is not listed in the English file.
  expect(await (await request.get("/en/llms.txt")).text()).not.toContain(
    "/notes/piege-tags-docker-latest/",
  );
});

test("a draft has no Markdown version", async ({ request }) => {
  expect(
    (await request.get("/articles/brouillon-non-publie/index.md")).status(),
  ).toBe(404);
  const home = await (await request.get("/index.md")).text();
  expect(home).not.toContain("brouillon-non-publie");
});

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

test("robots.txt announces the sitemap, which dates the pieces and dossiers", async ({
  request,
}) => {
  const robots = await request.get("/robots.txt");
  expect(robots.status()).toBe(200);
  expect(robots.headers()["content-type"]).toContain("text/plain");
  expect(await robots.text()).toContain(
    "Sitemap: https://stevecombat.fr/sitemap-index.xml",
  );
  const sitemap = await (await request.get("/sitemap-0.xml")).text();
  const lastmod = (path: string) =>
    new RegExp(
      `<loc>https://stevecombat\\.fr${path}</loc>(?:(?!<url>).)*?<lastmod>([^<]+)</lastmod>`,
      "s",
    ).exec(sitemap)?.[1];
  // Updated on 2027-01-03, and the latest episode of its dossier.
  expect(lastmod("/articles/durcir-un-pipeline-github-actions/")).toContain(
    "2027-01-03",
  );
  expect(lastmod("/dossiers/supply-chain-logicielle/")).toContain("2027-01-03");
  expect(lastmod("/articles/canary-cloudflare-workers/")).toBeDefined();
  // A list has no date of its own.
  expect(lastmod("/articles/")).toBeUndefined();
});

test("the sitemap names the translation of a page as the page does", async ({
  page,
  request,
}) => {
  const sitemap = await (await request.get("/sitemap-0.xml")).text();
  const inSitemap = (path: string) => {
    const entry =
      new RegExp(
        `<url><loc>https://stevecombat\\.fr${path}</loc>(.*?)</url>`,
        "s",
      ).exec(sitemap)?.[1] ?? "";
    return [...entry.matchAll(/hreflang="([^"]+)" href="([^"]+)"/g)].map(
      ([, lang, href]) => `${lang} ${href}`,
    );
  };
  // A piece and a dossier have their own English slug; a list has none.
  for (const path of [
    "/articles/durcir-un-pipeline-github-actions/",
    "/en/articles/hardening-a-github-actions-pipeline/",
    "/dossiers/supply-chain-logicielle/",
    "/en/series/software-supply-chain/",
    "/articles/",
    "/en/",
    "/articles/canary-cloudflare-workers/",
  ]) {
    await page.goto(path);
    const inPage = await page
      .locator('link[rel="alternate"][hreflang]')
      .evaluateAll((links) =>
        links.map(
          (l) => `${l.getAttribute("hreflang")} ${l.getAttribute("href")}`,
        ),
      );
    expect(inPage.length, path).toBeGreaterThan(0);
    expect(inSitemap(path), path).toEqual(inPage);
  }
  expect(inSitemap("/articles/durcir-un-pipeline-github-actions/")).toEqual([
    "fr https://stevecombat.fr/articles/durcir-un-pipeline-github-actions/",
    "en https://stevecombat.fr/en/articles/hardening-a-github-actions-pipeline/",
    "x-default https://stevecombat.fr/articles/durcir-un-pipeline-github-actions/",
  ]);
});

test("a piece carries its dates and its structured data", async ({ page }) => {
  await page.goto("/articles/durcir-un-pipeline-github-actions/");
  await expect(
    page.locator('meta[property="article:published_time"]'),
  ).toHaveAttribute("content", "2026-12-12T00:00:00.000Z");
  await expect(
    page.locator('meta[property="article:modified_time"]'),
  ).toHaveAttribute("content", "2027-01-03T00:00:00.000Z");
  const data = JSON.parse(
    (await page.locator('script[type="application/ld+json"]').textContent()) ??
      "",
  );
  expect(data).toMatchObject({
    "@type": "BlogPosting",
    url: "https://stevecombat.fr/articles/durcir-un-pipeline-github-actions/",
    inLanguage: "fr",
    datePublished: "2026-12-12T00:00:00.000Z",
    dateModified: "2027-01-03T00:00:00.000Z",
    image: [
      "https://stevecombat.fr/og/articles/durcir-un-pipeline-github-actions.png",
    ],
    author: { "@type": "Person", name: "Steve Combat" },
    isPartOf: { "@type": "Blog", url: "https://stevecombat.fr/" },
    keywords: "securite, chaine-approvisionnement, github-actions, ci-cd",
    articleSection: "Supply chain logicielle",
  });
  // A page that is not a piece has neither.
  await page.goto("/articles/");
  await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(
    0,
  );
  await expect(
    page.locator('meta[property="article:published_time"]'),
  ).toHaveCount(0);
});

test("each home page names the site and its author in its structured data", async ({
  page,
}) => {
  for (const [path, language] of [
    ["/", "fr"],
    ["/en/", "en"],
  ] as const) {
    await page.goto(path);
    const data = JSON.parse(
      (await page
        .locator('script[type="application/ld+json"]')
        .textContent()) ?? "",
    );
    expect(data).toMatchObject({
      "@type": "WebSite",
      name: "Steve Combat",
      url: `https://stevecombat.fr${path}`,
      inLanguage: language,
      author: { "@type": "Person", name: "Steve Combat" },
    });
    expect(data.description).toBe(
      await page.locator('meta[name="description"]').getAttribute("content"),
    );
    expect(data.author.sameAs).toContain("https://github.com/scombat");
  }
});

test("a dossier lists its published episodes in its structured data", async ({
  page,
}) => {
  const read = async () =>
    JSON.parse(
      (await page
        .locator('script[type="application/ld+json"]')
        .textContent()) ?? "",
    );
  await page.goto("/dossiers/supply-chain-logicielle/");
  const fr = await read();
  expect(fr).toMatchObject({
    "@type": "CollectionPage",
    url: "https://stevecombat.fr/dossiers/supply-chain-logicielle/",
    inLanguage: "fr",
    isPartOf: { "@type": "Blog", url: "https://stevecombat.fr/" },
  });
  const items = fr.mainEntity.itemListElement as {
    position: number;
    url: string;
  }[];
  expect(fr.mainEntity.numberOfItems).toBe(items.length);
  expect(items.map((i) => i.position)).toEqual(items.map((_, i) => i + 1));
  expect(items.map((i) => i.url)).toContain(
    "https://stevecombat.fr/articles/durcir-un-pipeline-github-actions/",
  );
  // No planned episode, no draft: only pages that exist.
  for (const { url } of items) {
    const res = await page.request.get(new URL(url).pathname);
    expect(res.status(), url).toBe(200);
  }
  await page.goto("/en/series/software-supply-chain/");
  expect(await read()).toMatchObject({
    "@type": "CollectionPage",
    inLanguage: "en",
    isPartOf: { "@type": "Blog", url: "https://stevecombat.fr/en/" },
  });
});

test("a short title replaces the title in the tab only", async ({ page }) => {
  await page.goto("/articles/cartographier-ses-dependances/");
  await expect(page).toHaveTitle("Dépendances\u00a0: la carte · Steve Combat");
  await expect(page.locator("h1")).toHaveText("Cartographier ses dépendances");
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
    "content",
    "Cartographier ses dépendances",
  );
  const data = JSON.parse(
    (await page.locator('script[type="application/ld+json"]').textContent()) ??
      "",
  );
  expect(data.headline).toBe("Cartographier ses dépendances");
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
