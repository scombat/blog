import assert from "node:assert/strict";
import { test } from "node:test";
import { loadGlossary } from "@blog/glossary";
import {
  englishTags,
  glossaryRules,
  glossaryWarnings,
  termPattern,
} from "../src/index.mjs";

const glossary = loadGlossary();
const rules = glossaryRules(glossary);

test("terms match whole words, plurals included", () => {
  assert.match("Deux bibliothèques.", termPattern("bibliothèque", "fr"));
  assert.match("Two libraries.", termPattern("library", "en"));
  assert.match("Package managers", termPattern("package manager", "en"));
  assert.doesNotMatch("librarian", termPattern("library", "en"));
});

test("an imposed term missing from the English text is a warning", () => {
  assert.deepEqual(
    glossaryWarnings(
      "Cette bibliothèque est utile.",
      "This library is useful.",
      rules,
    ),
    [],
  );
  assert.deepEqual(
    glossaryWarnings(
      "Cette bibliothèque est utile.",
      "This lib is useful.",
      rules,
    ),
    [
      'glossary: "bibliothèque" is translated "library", not found in the English text',
    ],
  );
});

test("kept terms and product names keep their form", () => {
  assert.match(
    glossaryWarnings("Ouvrir une pull request.", "Open a PR.", rules).join(
      "\n",
    ),
    /"pull request" stays "pull request"/,
  );
  assert.match(
    glossaryWarnings("Sur Cloudflare.", "On cloudflare.", rules).join("\n"),
    /"Cloudflare" keeps its spelling/,
  );
});

test("English tags come from the glossary", () => {
  assert.deepEqual(englishTags(glossary, ["securite", "rust", "inconnu"]), {
    tags: ["security", "rust"],
    unknown: ["inconnu"],
  });
});
