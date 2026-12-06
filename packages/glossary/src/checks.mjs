// Checks on the glossary data. Each function returns the list of problems found
// (an empty list means the data is valid). Run by `pnpm --filter @blog/glossary test`.
import { LEVELS, TAG_PATTERN } from "./index.mjs";

const isText = (v) => typeof v === "string" && v !== "" && v.trim() === v;
const isTextList = (v) => Array.isArray(v) && v.length > 0 && v.every(isText);
const isTextOrList = (v) => isText(v) || isTextList(v);
const isObject = (v) =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Checks one entry against its fields.
 * @param {string} where position of the entry, for the message
 * @param {unknown} entry
 * @param {Record<string, [boolean, (v: unknown) => boolean]>} fields name → [required, validator]
 */
function entryProblems(where, entry, fields) {
  if (!isObject(entry)) return [`${where}: must be a mapping`];
  const problems = [];
  for (const key of Object.keys(entry)) {
    if (!(key in fields)) problems.push(`${where}: unknown field "${key}"`);
  }
  for (const [key, [required, valid]] of Object.entries(fields)) {
    if (!(key in entry)) {
      if (required) problems.push(`${where}: missing field "${key}"`);
    } else if (!valid(entry[key])) {
      problems.push(`${where}: invalid value for "${key}"`);
    }
  }
  return problems;
}

/** Checks a list of entries, or a mapping of lists of entries. */
function listProblems(where, list, fields, label) {
  if (!Array.isArray(list) || list.length === 0)
    return [`${where}: must be a non-empty list`];
  return list.flatMap((entry, i) =>
    entryProblems(`${where}[${i}]${label(entry)}`, entry, fields),
  );
}
function groupedProblems(where, groups, check) {
  if (!isObject(groups)) return [`${where}: must be a mapping`];
  return Object.entries(groups).flatMap(([key, value]) =>
    check(`${where}.${key}`, value),
  );
}
const named = (field) => (entry) =>
  isObject(entry) && isText(entry[field]) ? ` (${entry[field]})` : "";
const textLists = (where, value) =>
  isTextList(value) ? [] : [`${where}: must be a non-empty list of strings`];

const required = (valid) => [true, valid];
const optional = (valid) => [false, valid];

/** Structure of every file: fields, types, tag slugs. */
export function checkShape(glossary) {
  const problems = [];
  const add = (list) => problems.push(...list);

  add(
    groupedProblems("terminology", glossary.terminology, (where, list) =>
      listProblems(
        where,
        list,
        {
          fr: required(isText),
          en: required(isTextOrList),
          rejected: optional(isTextList),
          note: optional(isText),
          level: optional((v) => LEVELS.includes(v)),
        },
        named("fr"),
      ),
    ),
  );
  add(
    groupedProblems("anglicisms", glossary.anglicisms, (where, list) =>
      listProblems(
        where,
        list,
        {
          term: required(isText),
          avoid: optional(isTextList),
          group: optional(isText),
          note: optional(isText),
          fr: optional(isText),
        },
        named("term"),
      ),
    ),
  );
  add(
    listProblems(
      "contextualTerms",
      glossary.contextualTerms,
      {
        term: required(isText),
        generic: required(isText),
        technical: required(isText),
      },
      named("term"),
    ),
  );

  if (!isObject(glossary.products)) {
    add(["products: must be a mapping"]);
  } else {
    add(groupedProblems("products.names", glossary.products.names, textLists));
    add(
      listProblems(
        "products.misspellings",
        glossary.products.misspellings,
        {
          name: required(isText),
          wrong: required(isTextList),
          note: optional(isText),
        },
        named("name"),
      ),
    );
  }
  add(
    listProblems(
      "protectedTerms",
      glossary.protectedTerms,
      {
        type: required(isText),
        examples: optional(isTextList),
        note: optional(isText),
      },
      named("type"),
    ),
  );

  if (!isObject(glossary.acronyms)) {
    add(["acronyms: must be a mapping"]);
  } else {
    add(groupedProblems("acronyms.kept", glossary.acronyms.kept, textLists));
    add(textLists("acronyms.polysemous", glossary.acronyms.polysemous));
    add(
      listProblems(
        "acronyms.localized",
        glossary.acronyms.localized,
        {
          fr: required(isTextOrList),
          en: required(isText),
          meaning: required(isText),
        },
        named("en"),
      ),
    );
  }
  add(groupedProblems("standards", glossary.standards, textLists));

  if (!isObject(glossary.tags)) {
    add(["tags: must be a mapping"]);
  } else {
    add(
      groupedProblems("tags.pairs", glossary.tags.pairs, (where, group) =>
        isObject(group)
          ? Object.entries(group).flatMap(([fr, en]) =>
              [fr, en]
                .filter((tag) => !isText(tag) || !TAG_PATTERN.test(tag))
                .map((tag) => `${where}: "${tag}" is not a valid tag slug`),
            )
          : [`${where}: must be a mapping`],
      ),
    );
    add(textLists("tags.same", glossary.tags.same));
    for (const tag of glossary.tags.same ?? []) {
      if (!TAG_PATTERN.test(tag))
        add([`tags.same: "${tag}" is not a valid tag slug`]);
    }
  }
  if (
    !isObject(glossary.contentTypes) ||
    !Object.values(glossary.contentTypes).every(isText)
  ) {
    add(["contentTypes: must map a French format to an English format"]);
  }

  add(
    groupedProblems("spelling", glossary.spelling, (where, list) =>
      listProblems(
        where,
        list,
        {
          prefer: required(isText),
          reject: required(isTextList),
          note: optional(isText),
        },
        named("prefer"),
      ),
    ),
  );
  add(
    listProblems(
      "verbs",
      glossary.verbs,
      {
        forms: required(isTextList),
        prefer: required(isText),
        note: optional(isText),
        homonym: optional((v) => typeof v === "boolean"),
      },
      (entry) =>
        isObject(entry) && isTextList(entry.forms)
          ? ` (${entry.forms[0]})`
          : "",
    ),
  );
  return problems;
}

const fold = (text) => text.toLocaleLowerCase("fr");
const asList = (value) => (Array.isArray(value) ? value : [value]);

/** Values seen more than once, compared without case. */
function duplicates(values) {
  const seen = new Set();
  const twice = new Set();
  for (const value of values) {
    const key = fold(value);
    if (seen.has(key)) twice.add(key);
    seen.add(key);
  }
  return [...twice];
}

/**
 * Coherence between entries and between files: no duplicate, no term both
 * rejected and kept, tags in a one-to-one correspondence. Expects data that
 * passes checkShape.
 */
export function checkConsistency(glossary) {
  const problems = [];
  const terminology = Object.values(glossary.terminology).flat();
  const kept = Object.values(glossary.anglicisms).flat();
  const contextual = new Set(glossary.contextualTerms.map((c) => fold(c.term)));

  // Terminology: one entry per French term, one French term per English term.
  for (const fr of duplicates(terminology.map((t) => t.fr)))
    problems.push(`terminology: "${fr}" has several entries`);
  const frenchByEnglish = new Map();
  for (const term of terminology) {
    for (const en of asList(term.en)) {
      const list = frenchByEnglish.get(fold(en)) ?? [];
      frenchByEnglish.set(fold(en), [...list, term.fr]);
    }
  }
  for (const [en, french] of frenchByEnglish) {
    if (french.length > 1)
      problems.push(
        `terminology: "${en}" is the translation of several French terms (${french.join(", ")})`,
      );
  }
  for (const term of terminology) {
    if (term.level === "error" && !term.rejected)
      problems.push(
        `terminology (${term.fr}): level "error" needs rejected variants`,
      );
    if ((term.rejected ?? []).some((r) => fold(r) === fold(term.fr)))
      problems.push(`terminology (${term.fr}): rejects its own French term`);
  }

  // A term cannot be rejected in one file and kept in another, unless a
  // contextual entry says when each rule applies.
  const keptNames = new Set(kept.map((k) => fold(k.term)));
  for (const term of duplicates(kept.map((k) => k.term)))
    problems.push(`anglicisms: "${term}" has several entries`);
  for (const term of terminology) {
    const english = asList(term.en).map(fold);
    for (const en of asList(term.en)) {
      if (keptNames.has(fold(en)) && !contextual.has(fold(en)))
        problems.push(
          `"${en}" is translated by terminology (${term.fr}) and kept by anglicisms, without a contextual entry`,
        );
    }
    for (const rejected of term.rejected ?? []) {
      if (english.includes(fold(rejected))) continue; // reported above
      if (keptNames.has(fold(rejected)) && !contextual.has(fold(rejected)))
        problems.push(
          `"${rejected}" is rejected by terminology (${term.fr}) and kept by anglicisms, without a contextual entry`,
        );
    }
  }

  // Contextual terms: one entry per term, and a real distinction.
  for (const term of duplicates(glossary.contextualTerms.map((c) => c.term)))
    problems.push(`contextualTerms: "${term}" has several entries`);
  for (const { term, generic } of glossary.contextualTerms) {
    if (fold(generic) === fold(term))
      problems.push(
        `contextualTerms (${term}): the generic rendering is the term itself`,
      );
  }

  // Tags: one-to-one between French and English.
  const pairs = Object.values(glossary.tags.pairs).flatMap(Object.entries);
  for (const tag of duplicates(pairs.map(([fr]) => fr)))
    problems.push(`tags: French tag "${tag}" is defined several times`);
  for (const tag of duplicates(pairs.map(([, en]) => en)))
    problems.push(`tags: English tag "${tag}" matches several French tags`);
  for (const tag of duplicates(glossary.tags.same))
    problems.push(`tags.same: "${tag}" is listed several times`);
  const paired = new Set(pairs.flat());
  for (const tag of glossary.tags.same) {
    if (paired.has(tag))
      problems.push(`tags.same: "${tag}" is also in tags.pairs`);
  }

  // Products: one canonical spelling, never listed as a wrong one.
  const names = Object.values(glossary.products.names).flat();
  const exactNames = new Set(names);
  for (const name of names.filter((n, i) => names.indexOf(n) !== i))
    problems.push(`products.names: "${name}" is listed several times`);
  for (const name of duplicates(
    glossary.products.misspellings.map((m) => m.name),
  ))
    problems.push(`products.misspellings: "${name}" has several entries`);
  for (const { name, wrong } of glossary.products.misspellings) {
    for (const spelling of wrong) {
      if (spelling === name)
        problems.push(
          `products.misspellings (${name}): "${spelling}" is the right spelling`,
        );
      else if (exactNames.has(spelling))
        problems.push(
          `products.misspellings (${name}): "${spelling}" is a product name`,
        );
    }
  }

  // Acronyms: a polysemous acronym is a known acronym.
  const acronyms = new Set([
    ...Object.values(glossary.acronyms.kept).flat(),
    ...glossary.acronyms.localized.flatMap((a) => [...asList(a.fr), a.en]),
  ]);
  for (const acronym of glossary.acronyms.polysemous) {
    if (!acronyms.has(acronym))
      problems.push(`acronyms.polysemous: "${acronym}" is not a known acronym`);
  }

  // Verbs and spellings: a verb is listed once, a spelling is never both
  // preferred and rejected (two preferred forms may share a rejected one:
  // "full stack" the noun and "full-stack" the adjective both replace "fullstack").
  for (const form of duplicates(glossary.verbs.flatMap((v) => v.forms)))
    problems.push(`verbs: "${form}" is listed several times`);
  for (const [family, list] of Object.entries(glossary.spelling)) {
    const preferred = new Set(list.map((s) => fold(s.prefer)));
    for (const form of list.flatMap((s) => s.reject)) {
      if (preferred.has(fold(form)))
        problems.push(
          `spelling.${family}: "${form}" is both preferred and rejected`,
        );
    }
  }
  return problems;
}
