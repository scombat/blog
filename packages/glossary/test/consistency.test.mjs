// Coherence of the glossary: pnpm --filter @blog/glossary test
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkConsistency } from "../src/checks.mjs";
import {
  isContextual,
  levelOf,
  loadGlossary,
  protectedPhrasesContaining,
  terms,
} from "../src/index.mjs";

const glossary = loadGlossary();

test("the glossary does not contradict itself", () => {
  assert.deepEqual(checkConsistency(glossary), []);
});

test("duplicates are reported", () => {
  const broken = structuredClone(glossary);
  broken.terminology.ai.push({ fr: "Jeton", en: "token" });
  broken.anglicisms.software.push({ term: "Sandbox" });
  broken.contextualTerms.push({
    term: "token",
    generic: "jeton",
    technical: "`max_tokens`",
  });
  broken.verbs.push({ forms: ["merger"], prefer: "fusionner" });
  assert.deepEqual(checkConsistency(broken), [
    'terminology: "jeton" has several entries',
    'terminology: "token" is the translation of several French terms (jeton, Jeton)',
    'anglicisms: "sandbox" has several entries',
    'contextualTerms: "token" has several entries',
    'verbs: "merger" is listed several times',
  ]);
});

test("a term both imposed in French and kept in English needs a contextual entry", () => {
  const broken = structuredClone(glossary);
  broken.anglicisms.software.push({ term: "debugger" }, { term: "repo" });
  assert.deepEqual(checkConsistency(broken), [
    '"repo" is rejected by terminology (dépôt) and kept by anglicisms, without a contextual entry',
    '"debugger" is translated by terminology (débogueur) and kept by anglicisms, without a contextual entry',
  ]);

  broken.contextualTerms.push(
    { term: "debugger", generic: "débogueur", technical: "`debugger`" },
    {
      term: "repo",
      generic: "dépôt",
      technical: "`repo` en ligne de commande",
    },
  );
  assert.deepEqual(checkConsistency(broken), []);
});

test("a contextual entry makes a real distinction", () => {
  const broken = structuredClone(glossary);
  broken.contextualTerms.push({
    term: "service",
    generic: "Service",
    technical: "Kubernetes `Service`",
  });
  assert.deepEqual(checkConsistency(broken), [
    "contextualTerms (service): the generic rendering is the term itself",
  ]);
});

test("level error needs a variant to reject", () => {
  const broken = structuredClone(glossary);
  broken.terminology.software.push({
    fr: "ordinateur",
    en: "computer",
    level: "error",
  });
  broken.terminology.software.push({
    fr: "logiciel",
    en: "software",
    rejected: ["Logiciel"],
  });
  assert.deepEqual(checkConsistency(broken), [
    'terminology (ordinateur): level "error" needs rejected variants',
    "terminology (logiciel): rejects its own French term",
  ]);
});

test("tags stay in a one-to-one correspondence", () => {
  const broken = structuredClone(glossary);
  broken.tags.pairs.ai.securite = "safe-ai";
  broken.tags.pairs.ai.confidentialite = "privacy";
  broken.tags.same.push("terraform", "security");
  assert.deepEqual(checkConsistency(broken), [
    'tags: French tag "securite" is defined several times',
    'tags: English tag "privacy" matches several French tags',
    'tags.same: "terraform" is listed several times',
    'tags.same: "security" is also in tags.pairs',
  ]);
});

test("product spellings do not collide", () => {
  const broken = structuredClone(glossary);
  broken.products.names.cloud.push("Cloudflare");
  broken.products.misspellings.push(
    { name: "GitHub", wrong: ["GitHUB"] },
    { name: "Faiss", wrong: ["Faiss"] },
    { name: "Kubernetes", wrong: ["K3s"] },
  );
  assert.deepEqual(checkConsistency(broken), [
    'products.names: "Cloudflare" is listed several times',
    'products.misspellings: "github" has several entries',
    'products.misspellings: "faiss" has several entries',
    'products.misspellings: "kubernetes" has several entries',
    'products.misspellings (Faiss): "Faiss" is the right spelling',
    'products.misspellings (Kubernetes): "K3s" is a product name',
  ]);
});

test("acronyms and spellings stay coherent", () => {
  const broken = structuredClone(glossary);
  broken.acronyms.polysemous.push("XYZ");
  broken.spelling.american.push({ prefer: "behaviour", reject: ["behavor"] });
  assert.deepEqual(checkConsistency(broken), [
    'acronyms.polysemous: "XYZ" is not a known acronym',
    'spelling.american: "behaviour" is both preferred and rejected',
  ]);
});

test("a rejected word inside a kept term is found", () => {
  assert.deepEqual(protectedPhrasesContaining(glossary, "request"), [
    "pull request",
    "merge request",
    "Request-Reply",
  ]);
  assert.deepEqual(protectedPhrasesContaining(glossary, "requ"), []);
  assert.ok(
    protectedPhrasesContaining(glossary, "gateway").includes("API gateway"),
  );
});

test("contextual terms and levels are exposed", () => {
  assert.equal(isContextual(glossary, "Timeout"), true);
  assert.equal(isContextual(glossary, "library"), false);
  const level = (fr) => levelOf(terms(glossary).find((t) => t.fr === fr));
  assert.equal(level("chiffrement"), "error");
  assert.equal(level("dépôt"), "warning");
  assert.equal(level("débit"), "reference");
});
