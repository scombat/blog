import assert from "node:assert/strict";
import { test } from "node:test";
import { HASH_PATTERN, normalizeBody, sourceHash } from "../src/index.mjs";

const data = {
  title: "Durcir un pipeline",
  description: "Résumé.",
  date: "2026-12-12",
  tags: ["securite"],
  changes: [{ date: "2027-01-03", note: "Ajout." }],
  draft: true,
};
const body = "Texte.\n\n## Titre\n\nSuite.\n";

test("the hash is 16 hex digits and stable", () => {
  const hash = sourceHash("articles", data, body);
  assert.match(hash, HASH_PATTERN);
  assert.equal(sourceHash("articles", { ...data }, body), hash);
});

test("line endings, trailing spaces and blank lines do not count", () => {
  assert.equal(normalizeBody("\n\nA  \r\n\r\n\r\n\r\nB\t\n\n"), "A\n\nB");
  assert.equal(
    sourceHash("articles", data, "Texte.  \r\n\r\n\r\n## Titre\r\n\r\nSuite."),
    sourceHash("articles", data, body),
  );
});

test("copied fields and draft do not count", () => {
  const hash = sourceHash("articles", data, body);
  for (const change of [
    { date: "2027-02-01" },
    { updated: "2027-02-01" },
    { featured: true },
    { dossier: "d", episode: 2 },
    { related: ["x"] },
    { draft: false },
    { changes: [{ date: "2030-01-01", note: "Ajout." }] },
  ]) {
    assert.equal(sourceHash("articles", { ...data, ...change }, body), hash);
  }
});

test("every translatable field and the body count", () => {
  const hash = sourceHash("articles", data, body);
  for (const change of [
    { title: "Autre" },
    { description: "Autre." },
    { highlight: "Durcir" },
    { tags: ["securite", "devops"] },
    { changes: [{ date: "2027-01-03", note: "Autre." }] },
  ]) {
    assert.notEqual(sourceHash("articles", { ...data, ...change }, body), hash);
  }
  assert.notEqual(sourceHash("articles", data, `${body}\nAjout.`), hash);
});

test("dossiers count their planned episodes", () => {
  const dossier = { title: "D", description: "R.", planned: ["Un"] };
  assert.notEqual(
    sourceHash("dossiers", dossier, ""),
    sourceHash("dossiers", { ...dossier, planned: ["Deux"] }, ""),
  );
  assert.equal(
    sourceHash("dossiers", dossier, ""),
    sourceHash("dossiers", { ...dossier, status: "done" }, ""),
  );
});
