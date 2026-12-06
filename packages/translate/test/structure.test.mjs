import assert from "node:assert/strict";
import { test } from "node:test";
import { stripComments, structureOf } from "../src/index.mjs";

test("comments are removed, code is kept", () => {
  assert.equal(
    stripComments(
      "# Installer\npnpm install # vite\ncurl https://x.dev/#top",
      "bash",
    ),
    "pnpm install\ncurl https://x.dev/#top",
  );
  assert.equal(stripComments("#!/bin/sh\necho ok", "sh"), "#!/bin/sh\necho ok");
  assert.equal(
    stripComments("/* Bloc\n sur deux lignes */\nconst a = 1; // un\n", "ts"),
    "const a = 1;",
  );
  assert.equal(
    stripComments("permissions: # réduit\n  contents: read", "yaml"),
    "permissions:\n  contents: read",
  );
  // A diff keeps its markers; the inner language gives the comment syntax.
  assert.equal(
    stripComments("-  a: 1 # avant\n+  a: 2 # après", "diff", "yaml"),
    "-  a: 1\n+  a: 2",
  );
  // Unknown languages are compared as they are.
  assert.equal(
    stripComments("# pas un commentaire", "text"),
    "# pas un commentaire",
  );
});

test("the structure of a body", () => {
  const s = structureOf(`Intro avec \`pnpm ci\` et [un lien](/notes/x/)[^1].

## Un

> [!tip] Astuce
> Corps.

\`\`\`diff lang=yaml title="ci.yml"
- a
\`\`\`

![Alt](./a.png)

<img src="./b.png" alt="B">

| a | b |
| - | - |
| 1 | 2 |

$$
x
$$

### Deux

[^1]: Note.
`);
  assert.deepEqual(
    s.headings.map((h) => h.depth),
    [2, 3],
  );
  assert.deepEqual(
    s.code.map((c) => [c.lang, c.inner]),
    [["diff", "yaml"]],
  );
  assert.deepEqual(
    s.images.map((i) => i.url),
    ["./a.png", "./b.png"],
  );
  assert.deepEqual(
    s.callouts.map((c) => c.type),
    ["tip"],
  );
  assert.equal(s.footnotes, 1);
  assert.equal(s.tables, 1);
  assert.equal(s.math, 1);
  assert.deepEqual(s.inlineCode, ["pnpm ci"]);
  assert.deepEqual(
    s.links.map((l) => l.url),
    ["/notes/x/"],
  );
  assert.match(s.prose, /Intro avec/);
  assert.doesNotMatch(s.prose, /pnpm ci/);
});
