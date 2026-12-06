// Grammar report helpers (no server needed): pnpm --filter @blog/writing test
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  annotate,
  checkFile,
  formatAnnotations,
  formatSummary,
  position,
} from "../src/languagetool.mjs";

const SOURCE = `---
title: Un titre
draft: true
---

## Pourquoi épingler

On lance \`pnpm build\` puis on **relit** le [plan](https://example.com/plan).

\`\`\`sh
tu peux lancer le le build
\`\`\`

| Permission | Avant |
| ---------- | ----- |
| contents   | write |

> [!tip] Astuce
> Renovate épingle les versions, voir $n$ dépendances.
`;

const prose = (parts) =>
  parts.map((p) => ("text" in p ? p.text : p.interpretAs)).join("");

test("the annotation gives back the source, so offsets are file offsets", () => {
  assert.equal(
    annotate(SOURCE)
      .map((p) => p.text ?? p.markup)
      .join(""),
    SOURCE,
  );
});

test("only prose is read: frontmatter, code, URLs and callout markers are markup", () => {
  const read = prose(annotate(SOURCE));
  assert.match(
    read,
    /^\n\nPourquoi épingler\n\nOn lance X puis on relit le plan\.\n\n/,
  );
  assert.doesNotMatch(read, /draft|tu peux|example\.com|\[!tip\]/);
  assert.match(read, /Permission\n\nAvant/);
  assert.match(
    read,
    /Astuce\nRenovate épingle les versions, voir X dépendances\./,
  );
});

test("offsets become 1-based lines and columns", () => {
  assert.deepEqual(position("ab\ncd", 4), { line: 2, column: 2 });
  assert.deepEqual(position("ab\ncd", 0), { line: 1, column: 1 });
});

test("a LanguageTool answer becomes findings on file lines", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "lt-")), "a.md");
  writeFileSync(file, "---\ntitle: T\n---\n\nLe le cache expire.\n");
  let request;
  const fetch = async (url, init) => {
    request = { url, body: init.body };
    return new Response(
      JSON.stringify({
        matches: [
          {
            offset: 18,
            length: 5,
            message: "Un mot est répété.",
            replacements: [{ value: "Le" }],
            rule: { id: "FRENCH_WORD_REPEAT_RULE" },
          },
        ],
      }),
    );
  };
  const findings = await checkFile(file, "fr", { url: "http://lt", fetch });
  assert.equal(request.url, "http://lt/v2/check");
  assert.equal(request.body.get("language"), "fr");
  assert.match(request.body.get("disabledCategories"), /TYPOS/);
  assert.deepEqual(findings, [
    {
      line: 5,
      column: 1,
      rule: "FRENCH_WORD_REPEAT_RULE",
      message: "Un mot est répété.",
      replacements: ["Le"],
      excerpt: "Le le",
    },
  ]);

  const finding = findings[0];
  assert.deepEqual(formatAnnotations("a,b.md", [finding]), [
    "::notice file=a%2Cb.md,line=5,col=1,title=LanguageTool FRENCH_WORD_REPEAT_RULE::Un mot est répété. « Le le »",
  ]);
  assert.match(
    formatSummary([{ file: "a.md", findings }]),
    /\| 5 \| Le le \| Un mot est répété\. \| Le \|/,
  );
  assert.match(
    formatSummary([{ file: "a.md", findings: [] }]),
    /No finding in 1 file/,
  );
});
