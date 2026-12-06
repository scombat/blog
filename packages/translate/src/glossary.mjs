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
 * A rule whose patterns are compiled on first use: most French terms never occur in
 * a given text, and a cheap substring test (`hint`) rules them out first.
 */
function rule(hint, caseSensitive, fr, en, message) {
  let compiled;
  const patterns = () => (compiled ??= { fr: fr(), en: en() });
  return {
    hint: caseSensitive ? hint : hint.toLocaleLowerCase("fr"),
    caseSensitive,
    get fr() {
      return patterns().fr;
    },
    get en() {
      return patterns().en;
    },
    message,
  };
}

/** The shortest prefix every form of a term starts with (its first word). */
const hintOf = (term) => term.trim().split(/\s+/)[0];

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
    rules.push(
      rule(
        hintOf(entry.fr),
        false,
        () => termPattern(entry.fr, "fr"),
        () => anyOf(en.map((t) => termPattern(t, "en"))),
        `"${entry.fr}" is translated "${en.join('" or "')}"`,
      ),
    );
  }
  for (const kept of keptTerms(glossary)) {
    if (isContextual(glossary, kept.term)) continue;
    const frForms = [kept.term, kept.fr].filter(Boolean);
    for (const form of frForms) {
      rules.push(
        rule(
          hintOf(form),
          false,
          () => termPattern(form, "fr"),
          () => termPattern(kept.term, "en"),
          `"${kept.term}" stays "${kept.term}"`,
        ),
      );
    }
  }
  const names = [
    ...Object.values(glossary.products.names).flat(),
    ...Object.values(glossary.standards).flat(),
  ];
  for (const name of new Set(names)) {
    // Two-letter names collide with units and words ("5 Go").
    if (typeof name !== "string" || name.length < 3) continue;
    rules.push(
      rule(
        name,
        true,
        () => namePattern(name),
        () => namePattern(name),
        `"${name}" keeps its spelling`,
      ),
    );
  }
  return rules;
}

/** Warnings for the glossary terms of the French prose missing from the English. */
export function glossaryWarnings(frProse, enProse, rules) {
  const lower = frProse.toLocaleLowerCase("fr");
  const warnings = new Set();
  for (const r of rules) {
    if (!(r.caseSensitive ? frProse : lower).includes(r.hint)) continue;
    if (r.fr.test(frProse) && !r.en.test(enProse)) {
      warnings.add(`glossary: ${r.message}, not found in the English text`);
    }
  }
  return [...warnings];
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
