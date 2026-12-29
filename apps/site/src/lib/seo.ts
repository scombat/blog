// What search engines read besides the page itself: robots.txt and the
// structured data (JSON-LD) of the home page, of a piece and of a dossier. Pure functions,
// tested in tests/unit.

/** robots.txt: nothing is closed to crawlers, and the sitemap is announced. */
export function robotsTxt(siteUrl: string): string {
  const sitemap = new URL("/sitemap-index.xml", siteUrl).href;
  return `User-agent: *\nAllow: /\n\nSitemap: ${sitemap}\n`;
}

export interface PostingInput {
  /** Canonical URL of the piece. */
  url: string;
  title: string;
  description: string;
  /** BCP 47 language of the piece ("fr", "en"). */
  language: string;
  published: Date;
  /** Date of the last update, when the piece had one. */
  updated?: Date | undefined;
  /** Absolute URL of the Open Graph card. */
  image: string;
  author: PersonRef;
  /** The blog this piece belongs to, in its language. */
  blog: BlogRef;
  /** Tags of the piece. */
  tags?: readonly string[];
  /** Title of the dossier the piece is an episode of. */
  dossier?: string | undefined;
}

export interface BlogRef {
  name: string;
  /** Absolute URL of the home page in the language of the page. */
  url: string;
}

export interface PersonRef {
  name: string;
  /** Absolute URL of the author's own site. */
  url: string;
  /** Profiles of the same person elsewhere; empty addresses are left out. */
  sameAs: readonly string[];
}

const blogNode = (blog: BlogRef) => ({ "@type": "Blog", ...blog });

const personNode = (person: PersonRef) => ({
  "@type": "Person",
  name: person.name,
  url: person.url,
  sameAs: person.sameAs.filter(Boolean),
});

export interface WebSiteInput {
  /** Name of the site, as search engines should show it. */
  name: string;
  /** Absolute URL of the home page in the language of the page. */
  url: string;
  description: string;
  language: string;
  author: PersonRef;
}

/**
 * schema.org WebSite of a home page, with the person who writes it. Search engines
 * take the name of the site from it and link the author to their other profiles.
 */
export function webSite(input: WebSiteInput): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: input.name,
    url: input.url,
    description: input.description,
    inLanguage: input.language,
    author: personNode(input.author),
  };
}

/** schema.org BlogPosting of an article, a note or a lab. */
export function blogPosting(input: PostingInput): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: input.title,
    description: input.description,
    url: input.url,
    mainEntityOfPage: input.url,
    inLanguage: input.language,
    datePublished: input.published.toISOString(),
    dateModified: (input.updated ?? input.published).toISOString(),
    image: [input.image],
    author: personNode(input.author),
    isPartOf: blogNode(input.blog),
    ...(input.tags?.length ? { keywords: input.tags.join(", ") } : {}),
    ...(input.dossier ? { articleSection: input.dossier } : {}),
  };
}

export interface CollectionInput {
  /** Canonical URL of the dossier. */
  url: string;
  title: string;
  description: string;
  language: string;
  blog: BlogRef;
  /** Published episodes, in reading order. */
  episodes: readonly { url: string; title: string }[];
}

/** schema.org CollectionPage of a dossier: its published episodes, in order. */
export function collectionPage(
  input: CollectionInput,
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: input.title,
    description: input.description,
    url: input.url,
    inLanguage: input.language,
    isPartOf: blogNode(input.blog),
    mainEntity: {
      "@type": "ItemList",
      itemListOrder: "https://schema.org/ItemListOrderAscending",
      numberOfItems: input.episodes.length,
      itemListElement: input.episodes.map((episode, i) => ({
        "@type": "ListItem",
        position: i + 1,
        url: episode.url,
        name: episode.title,
      })),
    },
  };
}

/**
 * JSON for a `<script type="application/ld+json">` element. `<` is escaped so that
 * no text of a piece (a title holding "</script>") can close the element.
 */
export function jsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
