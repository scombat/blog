// Which frontmatter fields a translation translates, and which it copies.
// Two kinds of content: "entry" (articles, labs, notes) and "dossier".

/** Kind of a collection: dossiers have their own fields. */
export const kindOf = (collection) =>
  collection === "dossiers" ? "dossier" : "entry";

/**
 * Translatable fields: their French text is part of the source hash, the English
 * file holds their translation. `changes` counts through its notes only, `tags`
 * through the glossary (the English tags are derived, not written).
 */
export const TRANSLATED = {
  entry: ["title", "description", "highlight", "tags", "changes"],
  dossier: ["title", "description", "highlight", "tags", "planned"],
};

/**
 * Fields copied as they are from the French file: identical in both languages.
 * `dossier` and `related` hold slugs, so they are copied through the English slug
 * of the piece they name; `changes` dates are copied entry by entry.
 */
export const COPIED = {
  entry: ["date", "updated", "episode", "featured"],
  dossier: ["date", "status", "showPlanned"],
};

/** Copied through the English slug of the piece they name. */
export const MAPPED = {
  entry: ["dossier", "related"],
  dossier: [],
};

/** Fields of the English file only. */
export const TRANSLATION_FIELDS = ["translationOf", "sourceHash"];

/** Never copied: publishing each language is Steve's decision. */
export const NEVER_COPIED = ["draft"];

/** A date field as YAML writes it (YYYY-MM-DD), whatever the parser returned. */
export function asDay(value) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return value === undefined || value === null ? undefined : String(value);
}
