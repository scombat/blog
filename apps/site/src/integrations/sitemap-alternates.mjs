// Language alternates of the sitemap, copied from the pages themselves.
//
// @astrojs/sitemap pairs two pages only when their paths match once the locale
// prefix is removed. A piece, a dossier or a translated tag has its own English
// slug, so it got no alternate there while its page declared one. Each page
// already says which page translates it (<link rel="alternate" hreflang>,
// layouts/Base.astro): the sitemap repeats exactly that, read from the built
// HTML, so both declarations cannot diverge.
import { readFile } from "node:fs/promises";

const attribute = (tag, name) =>
  new RegExp(`\\s${name}="([^"]*)"`, "i").exec(tag)?.[1];

/**
 * The language alternates a page declares, in the order it declares them.
 * @param {string} html
 * @returns {{ lang: string, url: string }[]}
 */
export function alternatesOf(html) {
  const links = [];
  for (const [tag] of html.matchAll(/<link\s[^>]*>/gi)) {
    if (attribute(tag, "rel") !== "alternate") continue;
    const lang = attribute(tag, "hreflang");
    const url = attribute(tag, "href");
    if (lang && url) links.push({ lang, url });
  }
  return links;
}

/**
 * `serialize` step of @astrojs/sitemap: gives each URL the alternates of its page.
 * @param {(pathname: string) => Promise<string>} readPage HTML of the page at this path
 */
export function withAlternates(readPage) {
  return async (item) => {
    const links = alternatesOf(await readPage(new URL(item.url).pathname));
    return links.length > 0 ? { ...item, links } : item;
  };
}

/**
 * The integration that learns where the build is written (`--outDir` differs
 * between the site, the drafts preview and the test fixtures), and the
 * `serialize` step that reads the pages there. @astrojs/sitemap writes the
 * sitemap once the pages are built, so they can be read.
 */
export function sitemapAlternates() {
  /** @type {URL | undefined} */
  let outDir;
  const serialize = withAlternates((pathname) => {
    if (!outDir) throw new Error("sitemap-alternates: unknown build folder");
    return readFile(new URL(`.${pathname}index.html`, outDir), "utf8");
  });
  return {
    integration: {
      name: "sitemap-alternates",
      hooks: {
        "astro:config:done": ({ config }) => {
          outDir = config.outDir;
        },
      },
    },
    serialize,
  };
}
