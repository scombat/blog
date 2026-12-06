// The editorial glossary as data. Source of truth: data/*.yaml (see README.md).
import { readFileSync } from "node:fs";
import { parse } from "yaml";

/** Glossary part → file in data/. */
export const FILES = {
  terminology: "terminology.yaml",
  anglicisms: "anglicisms.yaml",
  contextualTerms: "contextual-terms.yaml",
  products: "products.yaml",
  protectedTerms: "protected-terms.yaml",
  acronyms: "acronyms.yaml",
  standards: "standards.yaml",
  tags: "tags.yaml",
  contentTypes: "content-types.yaml",
  spelling: "spelling.yaml",
  verbs: "verbs.yaml",
};

/** Levels of a terminology entry. Without a level, an entry is a warning. */
export const LEVELS = ["error", "warning", "reference"];
export const DEFAULT_LEVEL = "warning";

/** Tag slugs follow the rule of the site schema (apps/site/src/content.config.ts). */
export const TAG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Reads every glossary file.
 * @param {URL} [dir] folder of the YAML files (tests pass their own)
 * @returns {Record<keyof typeof FILES, any>}
 */
export function loadGlossary(dir = new URL("../data/", import.meta.url)) {
  return Object.fromEntries(
    Object.entries(FILES).map(([part, file]) => [
      part,
      parse(readFileSync(new URL(file, dir), "utf8")),
    ]),
  );
}

/** Every terminology entry, with its domain. */
export function terms(glossary) {
  return Object.entries(glossary.terminology).flatMap(([domain, entries]) =>
    entries.map((entry) => ({ domain, ...entry })),
  );
}

/** Every English term kept in both languages, with its domain. */
export function keptTerms(glossary) {
  return Object.entries(glossary.anglicisms).flatMap(([domain, entries]) =>
    entries.map((entry) => ({ domain, ...entry })),
  );
}

/** French tag → English tag, technology tags included (identical in both languages). */
export function tagMap(glossary) {
  const map = new Map();
  for (const group of Object.values(glossary.tags.pairs)) {
    for (const [fr, en] of Object.entries(group)) map.set(fr, en);
  }
  for (const tag of glossary.tags.same) map.set(tag, tag);
  return map;
}
