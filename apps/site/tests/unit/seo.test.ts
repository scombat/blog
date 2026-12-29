// What search engines read: robots.txt, the structured data of a piece and the
// <lastmod> and the language alternates of the sitemap.
import { expect, test } from "vitest";
import {
  blogPosting,
  collectionPage,
  jsonLd,
  robotsTxt,
  webSite,
} from "../../src/lib/seo";
import { SEO_TITLE_MAX, schemas } from "../../src/schema";
import { withTypography } from "../../src/lib/typography";
import {
  lastmodByPath,
  withLastmod,
} from "../../src/integrations/sitemap-lastmod.mjs";
import {
  alternatesOf,
  withAlternates,
} from "../../src/integrations/sitemap-alternates.mjs";

test("robots.txt closes nothing and announces the sitemap index", () => {
  expect(robotsTxt("https://stevecombat.fr")).toBe(
    "User-agent: *\nAllow: /\n\nSitemap: https://stevecombat.fr/sitemap-index.xml\n",
  );
});

const blog = { name: "Steve Combat", url: "https://stevecombat.fr/" };

const posting = (
  updated?: Date,
  extra: { tags?: string[]; dossier?: string } = {},
) =>
  blogPosting({
    blog,
    ...extra,
    url: "https://stevecombat.fr/articles/a/",
    title: "Titre",
    description: "Résumé.",
    language: "fr",
    published: new Date("2026-12-12"),
    updated,
    image: "https://stevecombat.fr/og/articles/a.png",
    author: {
      name: "Steve Combat",
      url: "https://stevecombat.fr",
      sameAs: ["https://github.com/scombat", ""],
    },
  });

test("a piece is a BlogPosting with its dates, language, image and author", () => {
  expect(posting(new Date("2027-01-03"))).toEqual({
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: "Titre",
    description: "Résumé.",
    url: "https://stevecombat.fr/articles/a/",
    mainEntityOfPage: "https://stevecombat.fr/articles/a/",
    inLanguage: "fr",
    datePublished: "2026-12-12T00:00:00.000Z",
    dateModified: "2027-01-03T00:00:00.000Z",
    image: ["https://stevecombat.fr/og/articles/a.png"],
    author: {
      "@type": "Person",
      name: "Steve Combat",
      url: "https://stevecombat.fr",
      sameAs: ["https://github.com/scombat"],
    },
    isPartOf: {
      "@type": "Blog",
      name: "Steve Combat",
      url: "https://stevecombat.fr/",
    },
  });
});

test("a piece names its tags and the dossier it is an episode of", () => {
  const data = posting(undefined, {
    tags: ["llm", "inference"],
    dossier: "S1D1 : décider avant d'inférer",
  });
  expect(data["keywords"]).toBe("llm, inference");
  expect(data["articleSection"]).toBe("S1D1 : décider avant d'inférer");
});

test("a piece without tags or dossier claims neither", () => {
  const data = posting(undefined, { tags: [] });
  expect(data).not.toHaveProperty("keywords");
  expect(data).not.toHaveProperty("articleSection");
});

test("a home page is a WebSite with its name, language and author", () => {
  expect(
    webSite({
      name: "Steve Combat",
      url: "https://stevecombat.fr/en/",
      description: "Technical blog.",
      language: "en",
      author: {
        name: "Steve Combat",
        url: "https://stevecombat.fr",
        sameAs: ["https://github.com/scombat", ""],
      },
    }),
  ).toEqual({
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Steve Combat",
    url: "https://stevecombat.fr/en/",
    description: "Technical blog.",
    inLanguage: "en",
    author: {
      "@type": "Person",
      name: "Steve Combat",
      url: "https://stevecombat.fr",
      sameAs: ["https://github.com/scombat"],
    },
  });
});

test("a dossier is a CollectionPage listing its published episodes in order", () => {
  expect(
    collectionPage({
      url: "https://stevecombat.fr/en/series/s/",
      title: "Series",
      description: "Summary.",
      language: "en",
      blog: { name: "Steve Combat", url: "https://stevecombat.fr/en/" },
      episodes: [
        { url: "https://stevecombat.fr/en/labs/one/", title: "One" },
        { url: "https://stevecombat.fr/en/labs/two/", title: "Two" },
      ],
    }),
  ).toEqual({
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "Series",
    description: "Summary.",
    url: "https://stevecombat.fr/en/series/s/",
    inLanguage: "en",
    isPartOf: {
      "@type": "Blog",
      name: "Steve Combat",
      url: "https://stevecombat.fr/en/",
    },
    mainEntity: {
      "@type": "ItemList",
      itemListOrder: "https://schema.org/ItemListOrderAscending",
      numberOfItems: 2,
      itemListElement: [
        {
          "@type": "ListItem",
          position: 1,
          url: "https://stevecombat.fr/en/labs/one/",
          name: "One",
        },
        {
          "@type": "ListItem",
          position: 2,
          url: "https://stevecombat.fr/en/labs/two/",
          name: "Two",
        },
      ],
    },
  });
});

test("a piece never updated was last modified when it was published", () => {
  expect(posting()["dateModified"]).toBe("2026-12-12T00:00:00.000Z");
});

test("a title cannot close the JSON-LD script element", () => {
  const json = jsonLd({ headline: "</script><script>alert(1)" });
  expect(json).not.toContain("<");
  expect(JSON.parse(json)).toEqual({ headline: "</script><script>alert(1)" });
});

const piece = (
  collection: string,
  locale: string,
  slug: string,
  data: Record<string, unknown>,
) => ({
  collection,
  locale,
  slug,
  data: { draft: false, ...data, date: new Date(data["date"] as string) },
});

const pieces = [
  piece("articles", "fr", "ancien", { date: "2026-12-01", dossier: "serie" }),
  {
    ...piece("articles", "fr", "repris", {
      date: "2026-12-05",
      dossier: "serie",
    }),
    data: {
      draft: false,
      date: new Date("2026-12-05"),
      updated: new Date("2027-01-03"),
      dossier: "serie",
    },
  },
  piece("notes", "fr", "brouillon", { date: "2027-02-01", draft: true }),
  piece("labs", "en", "measure", { date: "2026-12-20", dossier: "serie" }),
  piece("dossiers", "fr", "serie", { date: "2026-11-30" }),
  piece("dossiers", "fr", "vide", { date: "2026-11-15" }),
  // A file whose frontmatter does not parse has no data.
  { collection: "notes", locale: "fr", slug: "cassee", data: undefined },
];

test("a piece is dated by its update, else by its publication", () => {
  const map = lastmodByPath(pieces);
  expect(map.get("/articles/ancien/")).toBe("2026-12-01");
  expect(map.get("/articles/repris/")).toBe("2027-01-03");
  expect(map.get("/en/labs/measure/")).toBe("2026-12-20");
});

test("a dossier is dated by its latest episode in its language, else by itself", () => {
  const map = lastmodByPath(pieces);
  expect(map.get("/dossiers/serie/")).toBe("2027-01-03");
  expect(map.get("/dossiers/vide/")).toBe("2026-11-15");
});

test("drafts are dated only in the drafts preview", () => {
  expect(lastmodByPath(pieces).has("/notes/brouillon/")).toBe(false);
  expect(lastmodByPath(pieces, { drafts: true }).get("/notes/brouillon/")).toBe(
    "2027-02-01",
  );
});

test("only the pages with a known date get a lastmod in the sitemap", () => {
  const serialize = withLastmod(lastmodByPath(pieces));
  expect(serialize({ url: "https://stevecombat.fr/articles/repris/" })).toEqual(
    {
      url: "https://stevecombat.fr/articles/repris/",
      lastmod: "2027-01-03",
    },
  );
  expect(serialize({ url: "https://stevecombat.fr/articles/" })).toEqual({
    url: "https://stevecombat.fr/articles/",
  });
});

const head = (links: string) =>
  `<!doctype html><html lang="fr"><head><link rel="canonical" href="https://stevecombat.fr/articles/a/">${links}<link rel="alternate" type="application/rss+xml" title="Flux" href="/rss.xml"></head><body></body></html>`;

test("the language alternates of a page are read from its head, feeds left out", () => {
  expect(
    alternatesOf(
      head(
        '<link rel="alternate" hreflang="fr" href="https://stevecombat.fr/articles/a/">' +
          '<link href="https://stevecombat.fr/en/articles/b/" hreflang="en" rel="alternate" />' +
          '<link rel="alternate" hreflang="x-default" href="https://stevecombat.fr/articles/a/">',
      ),
    ),
  ).toEqual([
    { lang: "fr", url: "https://stevecombat.fr/articles/a/" },
    { lang: "en", url: "https://stevecombat.fr/en/articles/b/" },
    { lang: "x-default", url: "https://stevecombat.fr/articles/a/" },
  ]);
  expect(alternatesOf(head(""))).toEqual([]);
});

test("the sitemap repeats the alternates of each page and keeps its date", async () => {
  const pages = new Map([
    [
      "/articles/a/",
      head(
        '<link rel="alternate" hreflang="fr" href="https://stevecombat.fr/articles/a/">' +
          '<link rel="alternate" hreflang="en" href="https://stevecombat.fr/en/articles/b/">',
      ),
    ],
    ["/sans/", head("")],
  ]);
  const serialize = withAlternates(async (path) => pages.get(path) ?? "");
  expect(
    await serialize({
      url: "https://stevecombat.fr/articles/a/",
      lastmod: "2027-01-03",
    }),
  ).toEqual({
    url: "https://stevecombat.fr/articles/a/",
    lastmod: "2027-01-03",
    links: [
      { lang: "fr", url: "https://stevecombat.fr/articles/a/" },
      { lang: "en", url: "https://stevecombat.fr/en/articles/b/" },
    ],
  });
  expect(await serialize({ url: "https://stevecombat.fr/sans/" })).toEqual({
    url: "https://stevecombat.fr/sans/",
  });
});

const entry = (seoTitle: string) =>
  schemas.articles.safeParse({
    title: "Un titre long : avec son sous-titre",
    description: "Résumé.",
    date: "2026-12-01",
    seoTitle,
  });

test("a short title leaves room for the site name in search results", () => {
  // About 60 characters are shown, and the site adds " · Steve Combat".
  expect(SEO_TITLE_MAX + " · Steve Combat".length).toBe(60);
  expect(entry("a".repeat(SEO_TITLE_MAX)).success).toBe(true);
  expect(entry("a".repeat(SEO_TITLE_MAX + 1)).success).toBe(false);
});

test("a French short title gets its no-break spaces like the title", () => {
  const data = withTypography({ seoTitle: "Dépendances : la carte" }, "fr");
  expect(data.seoTitle).toBe("Dépendances\u00a0: la carte");
});
