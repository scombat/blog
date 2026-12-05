// RSS feeds (global, one per format, one per tag) and the static search index.
import rss from "@astrojs/rss";
import { SITE } from "../config";
import { homePath, sectionPath, ui, type Format, type Locale } from "../i18n";
import { pieces } from "./content";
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
