// The Markdown version of each page, written next to it as index.md. The Worker serves
// it to a client that asks for `Accept: text/markdown` (workers/site/src/markdown.ts).
// Pages whose text lives in a template (legal notice, 404) have none: the Worker
// answers them in HTML.
import type { APIContext, GetStaticPaths } from "astro";
import { SITE } from "../../config";
import { FORMATS, LOCALES, homePath, sectionPath, ui } from "../../i18n";
import type { Locale } from "../../i18n";
import {
  dossierOf,
  dossierTranslationPath,
  dossiers,
  homeLists,
  pieces,
  tagIndex,
  translateTag,
  translationPath,
  type Dossier,
  type Piece,
} from "../../lib/content";
import {
  isoDay,
  listMarkdown,
  pieceMarkdown,
  type ListItem,
} from "../../lib/markdown-pages";

type Page = { path: string; markdown: string };

const pieceItem = (p: Piece, withFormat = true): ListItem => ({
  title: p.data.title,
  path: p.path,
  facts: [
    withFormat ? ui[p.locale].format[p.format] : undefined,
    isoDay(p.date),
  ],
  description: p.data.description,
});

const dossierItem = (d: Dossier): ListItem => ({
  title: d.data.title,
  path: d.path,
  facts: [ui[d.locale].status[d.data.status]],
  description: d.data.description,
});

async function piecePage(p: Piece): Promise<Page> {
  const dossier = await dossierOf(p);
  return {
    path: p.path,
    markdown: pieceMarkdown({
      locale: p.locale,
      title: p.data.title,
      description: p.data.description,
      path: p.path,
      format: ui[p.locale].format[p.format],
      published: p.date,
      updated: p.data.updated,
      tags: p.tags,
      ...(dossier && {
        dossier: {
          title: dossier.data.title,
          path: dossier.path,
          episode: p.data.episode,
        },
      }),
      translationPath: await translationPath(p),
      body: p.body,
    }),
  };
}

async function dossierPage(d: Dossier): Promise<Page> {
  const t = ui[d.locale];
  const episode = (n: number) => `${t.episode} ${n}`;
  const planned = d.data.showPlanned ? d.data.planned : [];
  return {
    path: d.path,
    markdown: listMarkdown({
      locale: d.locale,
      title: d.data.title,
      description: d.data.description,
      path: d.path,
      translationPath: await dossierTranslationPath(d),
      body: d.entry.body,
      sections: [
        {
          heading: t.episodes,
          items: [
            ...d.episodes.map((p) => ({
              ...pieceItem(p),
              facts: [
                episode(p.data.episode ?? 0),
                t.format[p.format],
                isoDay(p.date),
              ],
            })),
            ...planned.map((title, i) => ({
              title,
              facts: [episode(d.episodes.length + i + 1), t.markdown.planned],
            })),
          ],
        },
      ],
    }),
  };
}

async function localePages(locale: Locale): Promise<Page[]> {
  const t = ui[locale];
  const other: Locale = locale === "fr" ? "en" : "fr";
  const all = await pieces(locale);
  const series = await dossiers(locale);
  const tags = await tagIndex(locale);
  const otherTags = new Set((await tagIndex(other)).map((x) => x.tag));
  const home = await homeLists(locale);

  const lists: Page[] = [
    {
      path: homePath(locale),
      markdown: listMarkdown({
        locale,
        title: SITE.author,
        description: t.siteDescription,
        path: homePath(locale),
        translationPath: homePath(other),
        sections: [
          {
            heading: t.featured,
            items: home.featured ? [pieceItem(home.featured)] : [],
          },
          { heading: t.latest, items: home.latest.map((p) => pieceItem(p)) },
          { heading: t.ongoingDossiers, items: home.ongoing.map(dossierItem) },
        ],
      }),
    },
    ...FORMATS.map((format) => ({
      path: sectionPath(format, locale),
      markdown: listMarkdown({
        locale,
        title: t.formatPlural[format],
        path: sectionPath(format, locale),
        translationPath: sectionPath(format, other),
        sections: [
          {
            items: all
              .filter((p) => p.format === format)
              .map((p) => pieceItem(p, false)),
          },
        ],
      }),
    })),
    {
      path: sectionPath("dossiers", locale),
      markdown: listMarkdown({
        locale,
        title: t.formatPlural.dossiers,
        path: sectionPath("dossiers", locale),
        translationPath: sectionPath("dossiers", other),
        sections: [{ items: series.map(dossierItem) }],
      }),
    },
    {
      path: sectionPath("tags", locale),
      markdown: listMarkdown({
        locale,
        title: t.tagsTitle,
        path: sectionPath("tags", locale),
        translationPath: sectionPath("tags", other),
        sections: [
          {
            items: tags.map((x) => ({
              title: `#${x.tag}`,
              path: sectionPath("tags", locale, x.tag),
              facts: [t.tagCount(x.pieces.length)],
            })),
          },
        ],
      }),
    },
    ...tags.map((x) => {
      const translated = translateTag(x.tag, other);
      return {
        path: sectionPath("tags", locale, x.tag),
        markdown: listMarkdown({
          locale,
          title: `#${x.tag}`,
          path: sectionPath("tags", locale, x.tag),
          translationPath:
            translated !== undefined && otherTags.has(translated)
              ? sectionPath("tags", other, translated)
              : undefined,
          sections: [{ items: x.pieces.map((p) => pieceItem(p)) }],
        }),
      };
    }),
  ];
  return [
    ...lists,
    ...(await Promise.all(series.map(dossierPage))),
    ...(await Promise.all(all.map(piecePage))),
  ];
}

export const getStaticPaths = (async () => {
  const pages = (await Promise.all(LOCALES.map(localePages))).flat();
  return pages.map((page) => ({
    // The French home page is the root: a rest parameter left undefined.
    params: { path: page.path.replace(/^\/|\/$/g, "") || undefined },
    props: { markdown: page.markdown },
  }));
}) satisfies GetStaticPaths;

export const GET = ({ props }: APIContext) =>
  new Response((props as { markdown: string }).markdown, {
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  });
