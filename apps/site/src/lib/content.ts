// Content queries shared by every page. All filtering of drafts happens here.
import { getCollection, type CollectionEntry } from "astro:content";
import { FORMATS, sectionPath, type Format, type Locale } from "../i18n";
import { computeBacklinks, computeRelated, type LinkNode } from "./links";
import { readingMinutes } from "./reading";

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
            data: entry.data,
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
      data: d.entry.data,
      episodes: all
        .filter((p) => p.data.dossier === d.slug)
        .sort((a, b) => (a.data.episode ?? 0) - (b.data.episode ?? 0)),
    }))
    .sort((a, b) => +b.data.date - +a.data.date);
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

/** Whether the same piece exists in the other language. */
export async function hasTranslation(piece: Piece): Promise<boolean> {
  const other: Locale = piece.locale === "fr" ? "en" : "fr";
  return (await allPieces()).some(
    (p) =>
      p.format === piece.format && p.slug === piece.slug && p.locale === other,
  );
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
