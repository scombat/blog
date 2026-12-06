// Vale rules and spelling words generated from the editorial glossary (@blog/glossary).
// The glossary stays the single source of truth: these files are rebuilt by
// `pnpm writing:generate` and a test fails when they are out of date.
import {
  isContextual,
  keptTerms,
  levelOf,
  protectedPhrasesContaining,
  terms,
} from "@blog/glossary";

/** Characters that delimit a word: letters, digits and the joiners of a compound word. */
const WORD_CHAR = String.raw`[\p{L}\p{N}_-]`;

/** Escapes a literal for a Vale (regexp2) pattern; both apostrophes are accepted. */
export function literal(text) {
  return text
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/['’]/g, "['’]")
    .replace(/ /g, String.raw`\s+`);
}

/**
 * Pattern for a rejected word that leaves alone the kept phrases containing it:
 * "request" is flagged, "pull request" is not. Each phrase becomes a negative
 * lookahead that checks, from the end of the word, that the text around it is
 * not the phrase.
 */
export function wordOutsidePhrases(word, phrases) {
  const lower = word.toLowerCase();
  const guards = phrases.map((phrase) => {
    const at = phrase.toLowerCase().indexOf(lower);
    const before = phrase.slice(0, at);
    const after = phrase.slice(at + word.length);
    return `(?!(?<=${literal(before)}${literal(word)})${literal(after)})`;
  });
  return `${literal(word)}${guards.join("")}`;
}

/** Adds `replacement` to the swap entry of `pattern`, keeping every distinct suggestion. */
function addSwap(swap, pattern, replacement, separator) {
  const existing = swap.get(pattern);
  if (!existing) swap.set(pattern, replacement);
  else if (!existing.split(separator).includes(replacement))
    swap.set(pattern, `${existing}${separator}${replacement}`);
}

/** Sorted plain object, so that the generated files are stable. */
function sortedSwap(swap) {
  return Object.fromEntries(
    [...swap.entries()].sort(([a], [b]) => a.localeCompare(b, "en")),
  );
}

/** French endings of a first-group verb, added to its stem ("commit" + "é"). */
const VERB_ENDINGS = [
  "er",
  "e",
  "es",
  "ent",
  "ons",
  "ez",
  "é",
  "ée",
  "és",
  "ées",
  "ais",
  "ait",
  "aient",
  "ant",
  "erai",
  "eras",
  "era",
  "erons",
  "erez",
  "eront",
  "erais",
  "erait",
  "eraient",
  "iez",
  "ions",
];

/**
 * Conjugated forms of a French verb derived from English ("commiter" → "commité",
 * "commitez"...). Forms that are kept terms, product names or English nouns of the
 * glossary ("merge", "rebase") are left out: they are legitimate in prose.
 * @param {{ forms: string[], homonym?: boolean }} verb
 * @param {Set<string>} allowed lowercased words that are never flagged
 */
export function verbForms(verb, allowed) {
  const forms = new Set();
  for (const form of verb.forms) {
    if (form.includes(" ") || !form.endsWith("er")) {
      forms.add(form);
      continue;
    }
    const stem = form.slice(0, -2);
    for (const ending of VERB_ENDINGS) {
      if (ending === "er" && verb.homonym) continue;
      forms.add(`${stem}${ending}`);
    }
  }
  return [...forms].filter((form) => !allowed.has(form.toLowerCase()));
}

/** A single French word ending in "-er": a first-group infinitive. */
function isVerb(word) {
  return /^\p{L}+er$/u.test(word);
}

/** Lowercased words and phrases that the glossary keeps as they are. */
function allowedWords(glossary) {
  return new Set(
    [
      ...keptTerms(glossary).map((kept) => kept.term),
      ...Object.values(glossary.products.names).flat(),
      ...Object.values(glossary.standards).flat(),
    ].map((word) => word.toLowerCase()),
  );
}

/**
 * Vale rules of the French prose (style "Glossary"):
 *   Terms         terminology variants at level warning (house rule 4)
 *   TermsError    terminology variants at level error (house rule 4)
 *   Verbs         French verbs derived from English (house rule 4)
 * and of both languages:
 *   ProductCase   wrong spellings of product names (house rule 3, always an error)
 * English prose gets its own style, "GlossaryEN":
 *   Spelling      American and technical spellings of spelling.yaml
 * @returns {Record<string, Record<string, object>>} style → rule name → rule
 */
export function valeRules(glossary) {
  const allowed = allowedWords(glossary);
  const swaps = { warning: new Map(), error: new Map() };
  for (const entry of terms(glossary)) {
    const level = levelOf(entry);
    if (level === "reference" || !entry.rejected) continue;
    if (isContextual(glossary, entry.fr)) continue;
    for (const word of entry.rejected) {
      if (isContextual(glossary, word)) continue;
      // A verb replaced by a verb ("crypter" → "chiffrer") is flagged in every form.
      const forms =
        isVerb(entry.fr) && isVerb(word)
          ? verbForms({ forms: [word] }, allowed)
          : [word];
      for (const form of forms) {
        const pattern = wordOutsidePhrases(
          form,
          protectedPhrasesContaining(glossary, form),
        );
        addSwap(swaps[level], pattern, entry.fr, " ou ");
      }
    }
  }

  const verbs = new Map();
  for (const verb of glossary.verbs) {
    for (const form of verbForms(verb, allowed))
      addSwap(verbs, literal(form), verb.prefer, " ou ");
  }

  const products = new Map();
  for (const { name, wrong } of glossary.products.misspellings) {
    for (const spelling of wrong) {
      // A domain or a path ("github.com", "/github/") is not prose.
      const pattern = `(?<![\\p{L}\\p{N}_./@-])${literal(spelling)}(?!${WORD_CHAR}|[./][\\p{L}\\p{N}])`;
      addSwap(products, pattern, name, " or ");
    }
  }

  const spelling = new Map();
  for (const family of Object.values(glossary.spelling)) {
    for (const { prefer, reject } of family) {
      for (const word of reject)
        addSwap(spelling, literal(word), prefer, " or ");
    }
  }

  const header = (description) => ({ description });
  return {
    Glossary: {
      Terms: {
        ...header("Variants rejected by the glossary (level warning)."),
        extends: "substitution",
        message: "Glossaire : préférer « %s » à « %s ».",
        level: "warning",
        ignorecase: true,
        swap: sortedSwap(swaps.warning),
      },
      TermsError: {
        ...header("Variants rejected by the glossary (level error)."),
        extends: "substitution",
        message: "Glossaire : écrire « %s » et non « %s ».",
        level: "error",
        ignorecase: true,
        swap: sortedSwap(swaps.error),
      },
      Verbs: {
        ...header("French verbs derived from English terms."),
        extends: "substitution",
        message: "Glossaire : préférer « %s » à « %s ».",
        level: "warning",
        ignorecase: true,
        swap: sortedSwap(verbs),
      },
      ProductCase: {
        ...header("Product names spelled as their publisher does."),
        extends: "substitution",
        message: "Write '%s', not '%s'.",
        level: "error",
        ignorecase: false,
        nonword: true,
        swap: sortedSwap(products),
      },
    },
    GlossaryEN: {
      Spelling: {
        ...header(
          "American English and the technical spellings of the glossary.",
        ),
        extends: "substitution",
        message: "Use '%s' instead of '%s'.",
        level: "error",
        ignorecase: true,
        swap: sortedSwap(spelling),
      },
    },
  };
}

/**
 * Words the spell checker accepts because the glossary names them: product and
 * standard names, kept English terms, acronyms, tags, French and English terms,
 * the variants it rejects (Vale reports those with the right level) and the verbs
 * derived from English with their conjugated forms.
 * @returns {string[]} sorted, unique words
 */
export function spellingWords(glossary) {
  const phrases = [
    ...Object.values(glossary.products.names).flat(),
    ...glossary.products.misspellings.flatMap((m) => [m.name, ...m.wrong]),
    ...Object.values(glossary.standards).flat(),
    ...keptTerms(glossary).flatMap((kept) => [
      kept.term,
      ...(kept.fr ? [kept.fr] : []),
    ]),
    ...terms(glossary).flatMap((entry) => [
      entry.fr,
      entry.en,
      ...(entry.rejected ?? []),
    ]),
    ...glossary.contextualTerms.flatMap((entry) => [entry.term, entry.generic]),
    ...acronyms(glossary),
    ...[...tagSlugs(glossary)],
    ...Object.values(glossary.spelling)
      .flat()
      .map((entry) => entry.prefer),
    ...glossary.verbs.flatMap((verb) => verbForms(verb, new Set())),
  ];
  const words = new Set();
  for (const phrase of phrases) {
    for (const word of String(phrase).split(/[^\p{L}\p{N}'’]+/u)) {
      const clean = word.replace(/^['’]+|['’]+$/g, "");
      if (/\p{L}/u.test(clean)) words.add(clean);
    }
  }
  return [...words].sort((a, b) => a.localeCompare(b, "en"));
}

/** Every acronym the glossary lists, whatever its group. */
function acronyms(glossary) {
  const found = [];
  const walk = (value) => {
    if (typeof value === "string") found.push(value);
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === "object") {
      for (const [key, inner] of Object.entries(value))
        if (key !== "note" && key !== "meaning") walk(inner);
    }
  };
  walk(glossary.acronyms);
  return found;
}

/** French and English tag slugs, split later into words. */
function tagSlugs(glossary) {
  const slugs = new Set(glossary.tags.same);
  for (const group of Object.values(glossary.tags.pairs)) {
    for (const [fr, en] of Object.entries(group)) {
      slugs.add(fr);
      slugs.add(en);
    }
  }
  return slugs;
}
