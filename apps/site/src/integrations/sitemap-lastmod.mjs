// <lastmod> of the sitemap, from the dates Steve writes in the frontmatter.
//
// @astrojs/sitemap knows the URLs, not the content: without this, the sitemap has
// no <lastmod> and a crawler cannot tell which page changed. Only pages whose date
// is known get one: a piece (its `updated`, else its `date`) and a dossier (its
// latest episode, else its own `date`). Lists and the home page get none, since a
// build date repeated on every page says nothing.
//
// Reads the sources with the content tools: astro.config.mjs runs before Astro's
// content collections exist.
import { sectionPath } from "../i18n.ts";

/** YYYY-MM-DD of a date parsed from the frontmatter (UTC midnight). */
const day = (date) => date.toISOString().slice(0, 10);

/**
 * Public path → last modification day, for the pieces given by loadContent().
 * @param {{ collection: string | undefined, locale: string | undefined, slug: string | undefined, data?: any }[]} pieces
 * @param {{ drafts?: boolean }} [options] drafts: also date the drafts (preview build)
 * @returns {Map<string, string>}
 */
export function lastmodByPath(pieces, { drafts = false } = {}) {
  const visible = pieces.filter((p) => p.data && (drafts || !p.data.draft));
  const map = new Map();
  for (const p of visible) {
    if (p.collection === "dossiers") continue;
    map.set(
      sectionPath(p.collection, p.locale, p.slug),
      day(p.data.updated ?? p.data.date),
    );
  }
  for (const d of visible) {
    if (d.collection !== "dossiers") continue;
    const days = visible
      .filter(
        (p) =>
          p.collection !== "dossiers" &&
          p.locale === d.locale &&
          p.data.dossier === d.slug,
      )
      .map((p) => day(p.data.updated ?? p.data.date));
    map.set(
      sectionPath("dossiers", d.locale, d.slug),
      [day(d.data.date), ...days].sort().at(-1),
    );
  }
  return map;
}

/** `serialize` option of @astrojs/sitemap: adds <lastmod> where the day is known. */
export function withLastmod(map) {
  return (item) => {
    const lastmod = map.get(new URL(item.url).pathname);
    return lastmod ? { ...item, lastmod } : item;
  };
}
