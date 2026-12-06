// Structure of the glossary files: pnpm --filter @blog/glossary test
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkShape } from "../src/checks.mjs";
import { FILES, loadGlossary, tagMap, terms } from "../src/index.mjs";

const glossary = loadGlossary();

test("every glossary file is loaded", () => {
  assert.deepEqual(Object.keys(glossary), Object.keys(FILES));
});

test("the glossary files have the expected structure", () => {
  assert.deepEqual(checkShape(glossary), []);
});

test("the structure check reports what is wrong", () => {
  const broken = structuredClone(glossary);
  broken.terminology.software[0] = {
    fr: "bibliothèque",
    rejcted: ["librairie"],
  };
  broken.terminology.software[1].level = "blocking";
  broken.tags.pairs.domains["Sécurité"] = "security";
  broken.contextualTerms[0].generic = null;
  broken.verbs[0].forms = [];
  broken.verbs[1].homonym = "yes";
  assert.deepEqual(checkShape(broken), [
    'terminology.software[0] (bibliothèque): unknown field "rejcted"',
    'terminology.software[0] (bibliothèque): missing field "en"',
    'terminology.software[1] (numérique): invalid value for "level"',
    'contextualTerms[0] (token): invalid value for "generic"',
    'tags.pairs.domains: "Sécurité" is not a valid tag slug',
    'verbs[0]: invalid value for "forms"',
    'verbs[1] (commiter): invalid value for "homonym"',
  ]);
});

test("helpers expose terms and tags", () => {
  assert.ok(
    terms(glossary).some(
      (t) => t.fr === "chiffrement" && t.domain === "security",
    ),
  );
  assert.equal(tagMap(glossary).get("securite"), "security");
  assert.equal(tagMap(glossary).get("terraform"), "terraform");
});
