// What search engines read: robots.txt, the structured data of a piece and the
// <lastmod> of the sitemap.
import { expect, test } from "vitest";
import { blogPosting, jsonLd, robotsTxt } from "../../src/lib/seo";
import {
  lastmodByPath,
  withLastmod,
} from "../../src/integrations/sitemap-lastmod.mjs";

test("robots.txt closes nothing and announces the sitemap index", () => {
  expect(robotsTxt("https://stevecombat.fr")).toBe(
    "User-agent: *\nAllow: /\n\nSitemap: https://stevecombat.fr/sitemap-index.xml\n",
  );
});

const posting = (updated?: Date) =>
  blogPosting({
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
