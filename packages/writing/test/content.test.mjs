// Content files picked by the writing checks: pnpm --filter @blog/writing test
import assert from "node:assert/strict";
import { test } from "node:test";
import { contentFiles, isContentFile, languageOf } from "../src/content.mjs";

test("the language comes from the content location", () => {
  assert.equal(languageOf("apps/site/src/content/articles/fr/a.md"), "fr");
  assert.equal(languageOf("apps/site/src/content/notes/en/b.mdx"), "en");
  assert.equal(languageOf("apps/site/src/content/LICENSE.md"), undefined);
  assert.equal(languageOf("docs/authoring.md"), undefined);
});

test("only Markdown pieces of content are checked", () => {
  assert.ok(isContentFile("apps/site/src/content/articles/fr/a.md"));
  assert.ok(!isContentFile("apps/site/src/content/articles/fr/pipeline.svg"));
  assert.ok(!isContentFile("apps/site/src/content/LICENSE.md"));
  assert.deepEqual(
    contentFiles([
      "apps/site/src/content/LICENSE.md",
      "apps/site/src/content/labs/fr/x.md",
    ]),
    ["apps/site/src/content/labs/fr/x.md"],
  );
});
