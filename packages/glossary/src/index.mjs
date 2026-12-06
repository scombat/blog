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

/**
 * Kept terms and product names that contain a word. A rule generated for a
 * rejected word must leave them alone: "request" is rejected in French prose,
 * "pull request" is kept.
 * @param {string} word
 * @returns {string[]}
 */
export function protectedPhrasesContaining(glossary, word) {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`,
    "iu",
  );
  const phrases = [
    ...keptTerms(glossary).map((kept) => kept.term),
    ...Object.values(glossary.products.names).flat(),
    ...Object.values(glossary.standards).flat(),
  ];
  return phrases.filter(
    (phrase) =>
      phrase.toLowerCase() !== word.toLowerCase() && pattern.test(phrase),
  );
}

/** True when a contextual entry exists for the term: no absolute rule applies to it. */
export function isContextual(glossary, term) {
  const key = term.toLocaleLowerCase("fr");
  return glossary.contextualTerms.some(
    (entry) => entry.term.toLocaleLowerCase("fr") === key,
  );
}

/** Level of a terminology entry. */
export function levelOf(entry) {
  return entry.level ?? DEFAULT_LEVEL;
}
