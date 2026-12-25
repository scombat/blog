// What search engines read besides the page itself: robots.txt and the
// structured data (JSON-LD) of a piece and of a dossier. Pure functions, tested in tests/unit.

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
  author: { name: string; url: string; sameAs: readonly string[] };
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

const blogNode = (blog: BlogRef) => ({ "@type": "Blog", ...blog });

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
    author: {
      "@type": "Person",
      name: input.author.name,
      url: input.author.url,
      sameAs: input.author.sameAs.filter(Boolean),
    },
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
