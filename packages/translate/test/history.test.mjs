import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  findSourceVersion,
  gitIn,
  hashOfSource,
  translatableDiff,
} from "../src/index.mjs";

const v1 =
  "---\ntitle: Titre\ndescription: Résumé.\ndraft: false\n---\n\nPremier jet.\n\nFin.\n";
const v2 = v1.replace("Premier jet.", "Second jet, corrigé.");
const v3 = v2.replace("draft: false", "draft: false\nfeatured: true");

function repo() {
  const dir = mkdtempSync(join(tmpdir(), "translate-history-"));
  const git = gitIn(dir);
  git(["init", "-q", "-b", "main"]);
  git(["config", "user.email", "test@example.com"]);
  git(["config", "user.name", "Test"]);
  git(["config", "commit.gpgsign", "false"]);
  mkdirSync(join(dir, "notes/fr"), { recursive: true });
  return { dir, git };
}

function commit({ dir, git }, file, source, message) {
  writeFileSync(join(dir, file), source);
  git(["add", "-A"]);
  git(["commit", "-q", "-m", message]);
}

test("finds the stamped French version in the history, renames included", () => {
  const r = repo();
  commit(r, "notes/fr/a.md", v1, "v1");
  const stamped = hashOfSource("notes", v1);
  r.git(["mv", "notes/fr/a.md", "notes/fr/b.md"]);
  commit(r, "notes/fr/b.md", v2, "v2");
  const found = findSourceVersion({
    git: r.git,
    file: "notes/fr/b.md",
    collection: "notes",
    hash: stamped,
    current: v3,
  });
  assert.equal(found?.source, v1);
  assert.match(found?.ref ?? "", /^[0-9a-f]{40}$/);
});

test("the working tree first, nothing when the hash is unknown", () => {
  const r = repo();
  commit(r, "notes/fr/a.md", v1, "v1");
  const args = { git: r.git, file: "notes/fr/a.md", collection: "notes" };
  assert.equal(
    findSourceVersion({ ...args, hash: hashOfSource("notes", v3), current: v3 })
      ?.ref,
    "working tree",
  );
  assert.equal(
    findSourceVersion({ ...args, hash: "0000000000000000", current: v3 }),
    undefined,
  );
});

test("the diff shows only the translatable text", () => {
  const diff = translatableDiff("notes", v1, v3, ["a@v1", "a@now"]);
  assert.match(diff, /^-Premier jet\.$/m);
  assert.match(diff, /^\+Second jet, corrigé\.$/m);
  assert.doesNotMatch(diff, /featured/);
  assert.equal(translatableDiff("notes", v2, v3, ["a", "b"]), "");
});
