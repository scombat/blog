// Glossary checks of a translation: the French terms of the glossary must reach the
// English text in their imposed form. These are warnings: a word count cannot tell a
// rephrasing from a mistake, Steve's reading can.
import {
  isContextual,
  keptTerms,
  levelOf,
  tagMap,
  terms,
} from "@blog/glossary";

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A word with its plural forms, as a regex source. */
function inflect(word, lang) {
  const w = escape(word);
  if (lang === "en") {
    if (/[^aeiou]y$/i.test(word)) return `${w.slice(0, -1)}(?:y|ies)`;
    return `${w}(?:s|es)?`;
  }
  return `${w}(?:s|x)?`;
}

/** Regex that finds a term (any case, plural allowed) as whole words. */
export function termPattern(term, lang) {
  const words = term
    .trim()
    .split(/\s+/)
    .map((w) => inflect(w, lang));
  return new RegExp(
    `(?<![\\p{L}\\p{N}])${words.join("\\s+")}(?![\\p{L}\\p{N}])`,
    "iu",
  );
}

/** One regex that matches any of several. */
const anyOf = (patterns) =>
  new RegExp(patterns.map((p) => `(?:${p.source})`).join("|"), "iu");

/** Regex that finds a name with its exact case, as whole words. */
function namePattern(name) {
  return new RegExp(
    `(?<![\\p{L}\\p{N}])${escape(name)}(?![\\p{L}\\p{N}])`,
    "u",
  );
}

/**
 * The correspondences a translation must keep, computed once per glossary:
 * imposed terms (French → English), kept English terms, product and standard names.
 */
export function glossaryRules(glossary) {
  const rules = [];
  for (const entry of terms(glossary)) {
    if (levelOf(entry) === "reference" || isContextual(glossary, entry.fr)) {
      continue;
    }
    const en = [entry.en].flat().map(String);
    rules.push({
      fr: termPattern(entry.fr, "fr"),
      en: anyOf(en.map((t) => termPattern(t, "en"))),
      message: `"${entry.fr}" is translated "${en.join('" or "')}"`,
    });
  }
  for (const kept of keptTerms(glossary)) {
    if (isContextual(glossary, kept.term)) continue;
    const frForms = [kept.term, kept.fr].filter(Boolean);
    rules.push({
      fr: anyOf(frForms.map((f) => termPattern(f, "fr"))),
      en: termPattern(kept.term, "en"),
      message: `"${kept.term}" stays "${kept.term}"`,
    });
  }
  const names = [
    ...Object.values(glossary.products.names).flat(),
    ...Object.values(glossary.standards).flat(),
  ];
  for (const name of new Set(names)) {
    // Two-letter names collide with units and words ("5 Go").
    if (typeof name !== "string" || name.length < 3) continue;
    rules.push({
      fr: namePattern(name),
      en: namePattern(name),
      message: `"${name}" keeps its spelling`,
    });
  }
  return rules;
}

/** Warnings for the glossary terms of the French prose missing from the English. */
export function glossaryWarnings(frProse, enProse, rules) {
  const warnings = [];
  for (const rule of rules) {
    if (rule.fr.test(frProse) && !rule.en.test(enProse)) {
      warnings.push(`glossary: ${rule.message}, not found in the English text`);
    }
  }
  return warnings;
}

/**
 * English tags of a French piece, through the glossary. Tags without an English
 * correspondence are returned apart: the glossary needs an entry first.
 */
export function englishTags(glossary, frTags, map = tagMap(glossary)) {
  const tags = [];
  const unknown = [];
  for (const tag of frTags) {
    const en = map.get(tag);
    if (en === undefined) unknown.push(tag);
    else tags.push(en);
  }
  return { tags, unknown };
}
