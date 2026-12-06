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
        generic: required((v) => v === null || isText(v)),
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
