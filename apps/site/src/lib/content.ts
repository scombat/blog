// Content queries shared by every page. All filtering of drafts happens here.
import { getCollection, type CollectionEntry } from "astro:content";
import { tagMap } from "@blog/glossary";
// Read at build time: the glossary's own loader reads files next to its sources,
// which a bundled chunk cannot do.
import tagsYaml from "@blog/glossary/data/tags.yaml?raw";
import { parse } from "yaml";
import { FORMATS, sectionPath, type Format, type Locale } from "../i18n";
import { computeBacklinks, computeRelated, type LinkNode } from "./links";
import { readingMinutes } from "./reading";
import { withTypography } from "./typography";

/** Drafts are visible only in `astro dev` and in the `build:drafts` preview. */
export const SHOW_DRAFTS =
  import.meta.env.DEV || process.env["SHOW_DRAFTS"] === "1";

export type Piece = LinkNode & {
  format: Format;
  locale: Locale;
  entry: CollectionEntry<Format>;
  data: CollectionEntry<Format>["data"];
  minutes: number;
};

export type Dossier = {
  slug: string;
  locale: Locale;
  path: string;
  entry: CollectionEntry<"dossiers">;
  data: CollectionEntry<"dossiers">["data"];
  episodes: Piece[];
};

/** French tag → English tag (packages/glossary/data/tags.yaml). */
const frToEnTags: Map<string, string> = tagMap({ tags: parse(tagsYaml) });

/** Splits a glob id "fr/my-slug" into its locale and slug. */
export function splitId(id: string): { locale: Locale; slug: string } {
  const [locale, ...rest] = id.split("/");
  if (locale !== "fr" && locale !== "en") {
    throw new Error(`Content "${id}" must live in a fr/ or en/ folder.`);
  }
  return { locale, slug: rest.join("/") };
}

let cache: Promise<Piece[]> | undefined;

/** Every visible piece of content, all formats and languages, newest first. */
export function allPieces(): Promise<Piece[]> {
  cache ??= (async () => {
    const lists = await Promise.all(FORMATS.map((f) => getCollection(f)));
    const pieces = lists.flatMap((list, i) => {
      const format = FORMATS[i] as Format;
      return list
        .filter((e) => SHOW_DRAFTS || !e.data.draft)
        .map((entry): Piece => {
          const { locale, slug } = splitId(entry.id);
          const body = entry.body ?? "";
          return {
            key: `${format}/${entry.id}`,
            path: sectionPath(format, locale, slug),
            locale,
            slug,
            format,
            tags: entry.data.tags,
            related: entry.data.related,
            date: entry.data.date,
            body,
            entry,
            data: withTypography(entry.data, locale),
            minutes: readingMinutes(body),
          };
        });
    });
    return pieces.sort((a, b) => +b.date - +a.date);
  })();
  return cache;
}

export async function pieces(
  locale: Locale,
  format?: Format,
): Promise<Piece[]> {
  return (await allPieces()).filter(
    (p) => p.locale === locale && (format === undefined || p.format === format),
  );
}

export async function dossiers(locale: Locale): Promise<Dossier[]> {
  const list = (await getCollection("dossiers")).filter(
    (d) => SHOW_DRAFTS || !d.data.draft,
  );
  const all = await pieces(locale);
  return list
    .map((entry) => ({ entry, ...splitId(entry.id) }))
    .filter((d) => d.locale === locale)
    .map((d) => ({
      slug: d.slug,
      locale: d.locale,
      path: sectionPath("dossiers", d.locale, d.slug),
      entry: d.entry,
      data: withTypography(d.entry.data, d.locale),
      episodes: all
        .filter((p) => p.data.dossier === d.slug)
        .sort((a, b) => (a.data.episode ?? 0) - (b.data.episode ?? 0)),
    }))
    .sort((a, b) => +b.data.date - +a.data.date);
}

/**
 * What a home page lists. À la une: the latest pinned piece, else the latest piece
 * of any format. Shared by the HTML page and its Markdown version.
 */
export async function homeLists(locale: Locale): Promise<{
  featured: Piece | undefined;
  latest: Piece[];
  ongoing: Dossier[];
}> {
  const all = await pieces(locale);
  const featured = all.find((p) => p.data.featured) ?? all[0];
  return {
    featured,
    latest: all.filter((p) => p !== featured).slice(0, 8),
    ongoing: (await dossiers(locale)).filter(
      (d) => d.data.status === "ongoing" && d.episodes.length > 0,
    ),
  };
}

export async function dossierOf(piece: Piece): Promise<Dossier | undefined> {
  if (!piece.data.dossier) return undefined;
  return (await dossiers(piece.locale)).find(
    (d) => d.slug === piece.data.dossier,
  );
}

let backlinks: Promise<Map<string, Piece[]>> | undefined;
export async function backlinksOf(piece: Piece): Promise<Piece[]> {
  backlinks ??= allPieces().then((all) => computeBacklinks(all));
  return (await backlinks).get(piece.path) ?? [];
}

/** "Voir aussi", without the pieces already listed in "Cité dans". */
export async function relatedOf(piece: Piece): Promise<Piece[]> {
  const cited = new Set((await backlinksOf(piece)).map((p) => p.key));
  return computeRelated(
    piece,
    (await allPieces()).filter((p) => !cited.has(p.key)),
  );
}

/**
 * Path of the same piece in the other language, if it is visible. The English file
 * names the French piece it translates in `translationOf`; slugs differ.
 */
export async function translationPath(
  piece: Piece,
): Promise<string | undefined> {
  const all = await allPieces();
  const other =
    piece.locale === "en"
      ? all.find(
          (p) =>
            p.locale === "fr" &&
            p.format === piece.format &&
            p.slug === piece.data.translationOf,
        )
      : all.find(
          (p) =>
            p.locale === "en" &&
            p.format === piece.format &&
            p.data.translationOf === piece.slug,
        );
  return other?.path;
}

/** Path of the same dossier in the other language, if it is visible. */
export async function dossierTranslationPath(
  dossier: Dossier,
): Promise<string | undefined> {
  const other = dossier.locale === "fr" ? "en" : "fr";
  const list = await dossiers(other);
  const match =
    dossier.locale === "en"
      ? list.find((d) => d.slug === dossier.data.translationOf)
      : list.find((d) => d.data.translationOf === dossier.slug);
  return match?.path;
}

/** The same tag in the other language, through the editorial glossary. */
export function translateTag(tag: string, to: Locale): string | undefined {
  if (to === "en") return frToEnTags.get(tag);
  for (const [fr, en] of frToEnTags) if (en === tag) return fr;
  return undefined;
}

/** Tags with their pieces, most used first, then alphabetical. */
export async function tagIndex(
  locale: Locale,
): Promise<{ tag: string; pieces: Piece[] }[]> {
  const map = new Map<string, Piece[]>();
  for (const p of await pieces(locale)) {
    for (const t of p.tags) map.set(t, [...(map.get(t) ?? []), p]);
  }
  return [...map.entries()]
    .map(([tag, list]) => ({ tag, pieces: list }))
    .sort(
      (a, b) => b.pieces.length - a.pieces.length || a.tag.localeCompare(b.tag),
    );
}
