# @blog/glossary

The editorial glossary of the blog, as data: which term is written in French, which English
term is kept, how products are spelled, how tags map between the two languages.

`data/*.yaml` is the single source of truth. Writing checks (Vale rules), the translation
checks and the tags of the site are meant to be generated from it or to read it; nothing else
in the repo keeps its own list of terms. This package holds the data, a loader and the checks
that keep the data sound; the Vale rules and the spelling words are generated from it by
[`packages/writing`](../writing/README.md).

## Files

| File                    | Content                                                                                 |
| ----------------------- | --------------------------------------------------------------------------------------- |
| `terminology.yaml`      | French terms imposed in French prose, with the English term imposed in the translation  |
| `anglicisms.yaml`       | English terms kept as they are in both languages                                        |
| `contextual-terms.yaml` | Terms whose rule depends on the meaning (generic prose or technical use)                |
| `products.yaml`         | Brands, products and projects: canonical spelling, and wrong spellings to detect        |
| `protected-terms.yaml`  | Kinds of technical elements never translated nor modified (commands, identifiers, ...)  |
| `acronyms.yaml`         | Acronyms kept in both languages, polysemous ones, and those that change with a language |
| `standards.yaml`        | Frameworks, bodies and standards: protected names                                       |
| `tags.yaml`             | French tag to English tag, and technology tags identical in both languages              |
| `content-types.yaml`    | Editorial formats: French name to English name                                          |
| `spelling.yaml`         | English spelling conventions (American English, technical spellings)                    |
| `verbs.yaml`            | French verbs derived from English terms, with the wording to prefer                     |

Each file starts with a comment that gives its shape. Notes inside the data are in French: they
describe French usage and are meant to be shown to the writer.

## Levels

A terminology entry may carry a `level`:

| Level       | Meaning                                                                          |
| ----------- | -------------------------------------------------------------------------------- |
| `error`     | The rejected variants block the commit and the CI                                |
| `warning`   | The rejected variants are reported and never block (default when no level)       |
| `reference` | No rule is generated: the entry documents the term for the writer and translator |

Start a new entry without a level. Raise it to `error` only when a rejected variant has no
legitimate use in prose (`crypter`, `micro-service`); use `reference` when the French word has
everyday meanings a rule cannot tell apart (`débit`, `seuil`, `précision`).

Wrong product spellings (`products.yaml`, `misspellings`) always block. Verbs (`verbs.yaml`)
are warnings; a verb marked `homonym: true` has an infinitive that is also an allowed English
noun (`logger`, `parser`), so only its conjugated forms are flagged.

## Priority between files

When several files talk about the same word, the most specific one wins:

1. protected elements and product names (`protected-terms.yaml`, `products.yaml`,
   `standards.yaml`): never touched, in any context;
2. contextual terms (`contextual-terms.yaml`): no absolute rule is ever generated for them. A
   term that `terminology.yaml` translates and `anglicisms.yaml` keeps must have an entry here
   that says when each applies;
3. general rules (`terminology.yaml`, `anglicisms.yaml`, `verbs.yaml`).

A generated rule must also leave alone a rejected word that is part of a kept term: `request`
is rejected in favour of `requête`, yet `pull request` stays
(`protectedPhrasesContaining(glossary, "request")`).

## Changing the glossary

1. Edit the YAML file. Check a product spelling with its publisher before adding it.
2. Run `pnpm --filter @blog/glossary test`. The pre-commit hook and the CI run it too.
3. Run `pnpm writing:generate` to rebuild the Vale rules and spelling words, and commit them
   (`pnpm --filter @blog/writing test` fails while they are out of date).
4. Open a PR: a glossary change is an editorial decision, approved by Steve.

## Usage

```js
import { loadGlossary, terms, keptTerms, tagMap } from "@blog/glossary";

const glossary = loadGlossary();
terms(glossary); // [{ domain: "software", fr: "bibliothèque", en: "library", rejected: ["librairie"] }, ...]
keptTerms(glossary); // [{ domain: "git", term: "commit", avoid: ["validation", "soumission"] }, ...]
tagMap(glossary).get("securite"); // "security"
```

`isContextual(glossary, term)` and `levelOf(entry)` answer the two questions a rule generator
asks before flagging a word.

## Checks

`src/checks.mjs` holds the two checks run by the tests. Each returns a list of problems, empty
when the data is sound.

- `checkShape(glossary)`: unknown or missing fields, invalid values, invalid tag slugs.
- `checkConsistency(glossary)`: no duplicate entry; no term both imposed in French and kept in
  English without a contextual entry; contextual entries that make a real distinction; French
  and English tags in a one-to-one correspondence; product spellings that do not collide;
  known polysemous acronyms; no spelling both preferred and rejected.
