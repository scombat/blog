// Markdown version of the pages, written next to each page as index.md at build time
// (src/pages/[...path]/index.md.ts). The Worker serves it to a client that asks for
// `Accept: text/markdown` (workers/site/src/markdown.ts): assistants and command-line
// readers get the text without the page around it. Pure functions, tested in tests/unit.
import { SITE } from "../config";
import { ui, type Locale } from "../i18n";

const abs = (path: string) => new URL(path, SITE.url).href;
const day = (date: Date) => date.toISOString().slice(0, 10);
/** "Label : " in French (no-break space before the colon), "Label: " in English. */
const label = (text: string, locale: Locale) =>
  `${text}${locale === "fr" ? "\u00a0: " : ": "}`;
/** Text of a link: brackets would end it. */
const linkText = (text: string) => text.replace(/[[\]]/g, "\\$&");
const link = (text: string, path: string) =>
  `[${linkText(text)}](${abs(path)})`;

const IMAGE = /!\[([^\]]*)\]\(\s*[^\s)]+(?:\s+"([^"]*)")?\s*\)/g;
const FENCE = /^\s*(`{3,}|~{3,})/;

/**
 * Replaces each image by its alternative text. A piece names its images by relative
 * path (`./figure.svg`), which leads nowhere once the Markdown is served on its own;
 * the alternative text, mandatory, already describes the figure. Code blocks are left
 * as they are.
 */
export function imagesToText(body: string, locale: Locale): string {
  const figure = ui[locale].markdown.figure;
  let fence: string | undefined;
  return body
    .split("\n")
    .map((line) => {
      const marker = FENCE.exec(line)?.[1];
      if (marker) {
        if (!fence) fence = marker;
        else if (marker[0] === fence[0] && marker.length >= fence.length) {
          fence = undefined;
        }
        return line;
      }
      if (fence) return line;
      return line.replace(IMAGE, (_, alt: string, caption?: string) =>
        caption
          ? `**${label(figure, locale)}${/[.!?…]$/.test(caption) ? caption : `${caption}.`}** ${alt}`
          : `**${label(figure, locale).trimEnd()}** ${alt}`,
      );
    })
    .join("\n");
}

export interface PieceDoc {
  locale: Locale;
  title: string;
  description: string;
  /** Path of the HTML page. */
  path: string;
  /** Name of the format in the language of the piece ("Article", "Lab", "Note"). */
  format: string;
  published: Date;
  updated?: Date | undefined;
  tags: readonly string[];
  /** The dossier the piece is an episode of. */
  dossier?: { title: string; path: string; episode?: number | undefined };
  /** Path of the same piece in the other language. */
  translationPath?: string | undefined;
  /** Source text of the piece, as written. */
  body: string;
}

/** Lines "- Label: value", without the entries that have no value. */
function facts(
  locale: Locale,
  entries: readonly (readonly [string, string | undefined])[],
): string {
  return entries
    .filter((entry): entry is readonly [string, string] => Boolean(entry[1]))
    .map(([name, value]) => `- ${label(name, locale)}${value}`)
    .join("\n");
}

/**
 * A piece: its title, what a reader needs to cite it (author, dates, page), then the
 * text as written. The frontmatter itself is not exposed.
 */
export function pieceMarkdown(doc: PieceDoc): string {
  const t = ui[doc.locale];
  const m = t.markdown;
  const dossier = doc.dossier
    ? link(doc.dossier.title, doc.dossier.path) +
      (doc.dossier.episode
        ? `, ${t.episode.toLowerCase()} ${doc.dossier.episode}`
        : "")
    : undefined;
  return [
    `# ${doc.title}`,
    doc.description,
    facts(doc.locale, [
      [m.author, SITE.author],
      [m.published, day(doc.published)],
      [m.updated, doc.updated ? day(doc.updated) : undefined],
      [m.format, doc.format],
      [t.format.dossiers, dossier],
      [t.tagsTitle, doc.tags.join(", ")],
      [m.page, abs(doc.path)],
      [m.translation, doc.translationPath && abs(doc.translationPath)],
    ]),
    "---",
    imagesToText(doc.body.trim(), doc.locale),
  ]
    .join("\n\n")
    .concat("\n");
}

export interface ListItem {
  title: string;
  /** Path of the HTML page; an item without a path is not a link (planned episode). */
  path?: string | undefined;
  /** Short facts shown after the title: format, date, count. */
  facts?: readonly (string | undefined)[];
  description?: string | undefined;
}

export interface ListSection {
  heading?: string | undefined;
  items: readonly ListItem[];
}

export interface ListDoc {
  locale: Locale;
  title: string;
  description?: string | undefined;
  /** Path of the HTML page. */
  path: string;
  translationPath?: string | undefined;
  /** Source text shown before the lists (introduction of a dossier). */
  body?: string | undefined;
  sections: readonly ListSection[];
}

function itemLine(item: ListItem): string {
  const title = item.path ? link(item.title, item.path) : linkText(item.title);
  const known = (item.facts ?? []).filter(Boolean).join(", ");
  const head = known ? `${title} (${known})` : title;
  return `- ${item.description ? `${head}. ${item.description}` : head}`;
}

/** A page made of lists of links: home, section, tag, dossier. Empty lists are left out. */
export function listMarkdown(doc: ListDoc): string {
  const m = ui[doc.locale].markdown;
  const sections = doc.sections
    .filter((section) => section.items.length > 0)
    .map((section) =>
      [
        ...(section.heading ? [`## ${section.heading}`, ""] : []),
        ...section.items.map(itemLine),
      ].join("\n"),
    );
  return [
    `# ${doc.title}`,
    doc.description,
    facts(doc.locale, [
      [m.page, abs(doc.path)],
      [m.translation, doc.translationPath && abs(doc.translationPath)],
    ]),
    doc.body?.trim() ? imagesToText(doc.body.trim(), doc.locale) : undefined,
    ...sections,
  ]
    .filter(Boolean)
    .join("\n\n")
    .concat("\n");
}

export interface LlmsLink {
  title: string;
  /** Path of what the link opens: the Markdown version of a page, or a feed. */
  path: string;
  description?: string | undefined;
}

export interface LlmsDoc {
  locale: Locale;
  /** One-sentence summary of the site. */
  description: string;
  /** Path of the home page. */
  path: string;
  /** Path of the llms.txt of the other language. */
  translationPath: string;
  sections: readonly { heading: string; links: readonly LlmsLink[] }[];
}

/**
 * llms.txt (https://llmstxt.org): the name of the site, a summary in a quote, then
 * one list of links per section, each link as `[name](url): notes`. An assistant
 * reads it to find what the site holds. Empty sections are left out.
 */
export function llmsTxt(doc: LlmsDoc): string {
  const m = ui[doc.locale].markdown;
  const sections = doc.sections
    .filter((section) => section.links.length > 0)
    .map((section) =>
      [
        `## ${section.heading}`,
        "",
        ...section.links.map((l) =>
          l.description
            ? `- ${link(l.title, l.path)}: ${l.description}`
            : `- ${link(l.title, l.path)}`,
        ),
      ].join("\n"),
    );
  return [
    `# ${SITE.author}`,
    `> ${doc.description}`,
    facts(doc.locale, [
      [m.page, abs(doc.path)],
      [m.translation, abs(doc.translationPath)],
    ]),
    ...sections,
  ]
    .join("\n\n")
    .concat("\n");
}

/** `YYYY-MM-DD`, the date format of every Markdown page. */
export const isoDay = day;
