// RSS feeds (global, one per format, one per tag), the static search index and
// llms.txt.
import rss from "@astrojs/rss";
import { SITE } from "../config";
import {
  FORMATS,
  homePath,
  prefix,
  sectionPath,
  ui,
  type Format,
  type Locale,
} from "../i18n";
import { dossiers, pieces } from "./content";
import { llmsTxt } from "./markdown-pages";
import type { SearchDoc } from "./search";

export async function feed(locale: Locale, format?: Format, tag?: string) {
  const t = ui[locale];
  const list = (await pieces(locale, format)).filter(
    (p) => !tag || p.tags.includes(tag),
  );
  const scope = tag ? `#${tag}` : format ? t.formatPlural[format] : undefined;
  return rss({
    title: scope ? `${t.feedTitle} · ${scope}` : t.feedTitle,
    description: t.siteDescription,
    site: new URL(
      tag
        ? sectionPath("tags", locale, tag)
        : format
          ? sectionPath(format, locale)
          : homePath(locale),
      SITE.url,
    ).href,
    customData: `<language>${t.htmlLang}</language>`,
    items: list.map((p) => ({
      title: p.data.title,
      description: p.data.description,
      link: p.path,
      pubDate: p.date,
      categories: [t.format[p.format], ...p.tags],
    })),
  });
}

export async function searchIndex(locale: Locale) {
  const t = ui[locale];
  const docs: SearchDoc[] = (await pieces(locale)).map((p) => ({
    t: p.data.title,
    d: p.data.description,
    f: t.format[p.format],
    u: p.path,
    g: [...p.tags],
  }));
  return new Response(JSON.stringify(docs), {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

/** Path of the llms.txt of a language: /llms.txt, /en/llms.txt. */
export const llmsPath = (locale: Locale) => `${prefix(locale)}/llms.txt`;

/**
 * llms.txt of a language: the dossiers and the pieces, newest first, each link
 * opening the Markdown version of its page. "Optional" is the section an assistant
 * may skip (llmstxt.org).
 */
export async function llms(locale: Locale) {
  const t = ui[locale];
  const other: Locale = locale === "fr" ? "en" : "fr";
  const all = await pieces(locale);
  const markdown = (path: string) => `${path}index.md`;
  const text = llmsTxt({
    locale,
    description: t.siteDescription,
    path: homePath(locale),
    translationPath: llmsPath(other),
    sections: [
      {
        heading: t.formatPlural.dossiers,
        links: (await dossiers(locale)).map((d) => ({
          title: d.data.title,
          path: markdown(d.path),
          description: d.data.description,
        })),
      },
      ...FORMATS.map((format) => ({
        heading: t.formatPlural[format],
        links: all
          .filter((p) => p.format === format)
          .map((p) => ({
            title: p.data.title,
            path: markdown(p.path),
            description: p.data.description,
          })),
      })),
      {
        heading: "Optional",
        links: [
          { title: t.tagsTitle, path: markdown(sectionPath("tags", locale)) },
          { title: t.allFeeds, path: `${homePath(locale)}rss.xml` },
        ],
      },
    ],
  });
  return new Response(text, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
