import assert from "node:assert/strict";
import { test } from "node:test";
import { editFrontmatter, readData } from "../src/index.mjs";

const source = `---
title: Titre # gardé
tags: [a, b]
related:
  - x
draft: true
---

Corps.
`;

test("sets, removes and adds fields, keeps comments, flow lists and draft last", () => {
  const out = editFrontmatter(source, {
    tags: ["c"],
    related: ["y", "z"],
    title: undefined,
    sourceHash: "0123456789abcdef",
  });
  assert.equal(
    out,
    `---
tags: [c]
related:
  - y
  - z
sourceHash: 0123456789abcdef
draft: true
---

Corps.
`,
  );
  assert.deepEqual(readData(out).tags, ["c"]);
});

test("new lists are written in flow style", () => {
  const out = editFrontmatter("---\ntitle: T\n---\n", { tags: ["a"] });
  assert.match(out, /tags: \[a\]/);
});
