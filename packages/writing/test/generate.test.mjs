// Rules and words generated from the glossary: pnpm --filter @blog/writing test
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadGlossary } from "@blog/glossary";
import { generatedFiles } from "../src/generate.mjs";
import {
  spellingWords,
  valeRules,
  verbForms,
  wordOutsidePhrases,
} from "../src/glossary-rules.mjs";

const glossary = loadGlossary();

test("the generated files are up to date (run `pnpm writing:generate`)", () => {
  for (const [href, content] of generatedFiles(glossary)) {
    const path = fileURLToPath(href);
    assert.ok(existsSync(path), `${path} is missing`);
    assert.equal(readFileSync(path, "utf8"), content, `${path} is out of date`);
  }
});

test("a rejected word is not flagged inside a kept phrase", () => {
  const pattern = new RegExp(
    wordOutsidePhrases("request", ["pull request", "Request-Reply"]),
    "giu",
  );
  const text = "une request, une pull request et le motif Request-Reply";
  assert.deepEqual(
    [...text.matchAll(pattern)].map((m) => m.index),
    [4],
  );
});

test("verbs are flagged in their conjugated forms, never as an allowed noun", () => {
  const forms = verbForms({ forms: ["merger"] }, new Set(["merge"]));
  assert.ok(forms.includes("mergé") && forms.includes("mergez"));
  assert.ok(!forms.includes("merge"));
  const homonym = verbForms({ forms: ["logger"], homonym: true }, new Set());
  assert.ok(!homonym.includes("logger") && homonym.includes("loggé"));
});

test("reference and contextual entries generate no rule", () => {
  const rules = valeRules(glossary).Glossary;
  const flagged = [
    ...Object.keys(rules.Terms.swap),
    ...Object.keys(rules.TermsError.swap),
  ].join("\n");
  assert.doesNotMatch(flagged, /^throughput$/m); // débit: reference
  assert.doesNotMatch(flagged, /^digital$/m); // digital: contextual
  assert.match(flagged, /^librairie$/m);
  assert.equal(rules.TermsError.swap.librairie, "bibliothèque");
});

test("rule levels follow the glossary levels", () => {
  const { Glossary, GlossaryEN } = valeRules(glossary);
  assert.equal(Glossary.Terms.level, "warning");
  assert.equal(Glossary.TermsError.level, "error");
  assert.equal(Glossary.Verbs.level, "warning");
  assert.equal(Glossary.ProductCase.level, "error");
  assert.equal(GlossaryEN.Spelling.level, "error");
});

test("the spelling words cover products, kept terms and verbs", () => {
  const words = new Set(spellingWords(glossary));
  for (const word of [
    "GitHub",
    "Kubernetes",
    "commit",
    "commiter",
    "commité",
    "IaC",
  ])
    assert.ok(words.has(word), word);
});
