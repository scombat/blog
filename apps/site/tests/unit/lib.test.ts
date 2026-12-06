import { describe, expect, it } from "vitest";
import { treeLines } from "../../src/lib/tree";
import { splitHighlight } from "../../src/lib/highlight";
import { readingMinutes } from "../../src/lib/reading";
import {
  computeBacklinks,
  computeRelated,
  extractInternalPaths,
  type LinkNode,
} from "../../src/lib/links";
import {
  nearby,
  normalize,
  searchDocs,
  type SearchDoc,
} from "../../src/lib/search";
import { sectionPath, switchLocalePath } from "../../src/i18n";
import { withTypography } from "../../src/lib/typography";

describe("treeLines", () => {
  it("gives └── to the last visible item, even when later items are hidden", () => {
    const items = [
      { n: 1, todo: false },
      { n: 2, todo: false },
      { n: 3, todo: true },
      { n: 4, todo: true },
    ];
    const lines = treeLines(items, (i) => !i.todo);
    expect(lines.map((l) => l.connector)).toEqual(["├── ", "└── "]);
    expect(lines.at(-1)?.item.n).toBe(2);
  });
  it("uses └── for a single item and returns nothing for an empty list", () => {
    expect(treeLines([1]).map((l) => l.connector)).toEqual(["└── "]);
    expect(treeLines([])).toEqual([]);
  });
});

describe("splitHighlight", () => {
  it("splits around the highlighted words", () => {
    expect(splitHighlight("Durcir un pipeline", "Durcir")).toEqual({
      before: "",
      mark: "Durcir",
      after: " un pipeline",
    });
  });
  it("returns the whole title without a highlight field", () => {
    expect(splitHighlight("Titre", undefined)).toEqual({
      before: "Titre",
      after: "",
    });
  });
  it("throws when the highlight is not in the title", () => {
    expect(() => splitHighlight("Titre", "absent")).toThrow();
  });
});

describe("readingMinutes", () => {
  it("is at least one minute", () => {
    expect(readingMinutes("Bonjour")).toBe(1);
  });
  it("counts about 220 words a minute", () => {
    expect(readingMinutes("mot ".repeat(660))).toBe(3);
  });
  it("counts code blocks at a third of their words", () => {
    const code = "```js\n" + "x ".repeat(660) + "\n```";
    expect(readingMinutes(code)).toBe(2);
  });
});

const node = (over: Partial<LinkNode>): LinkNode => ({
  key: "articles/fr/a",
  path: "/articles/a/",
  locale: "fr",
  slug: "a",
  tags: [],
  related: [],
  date: new Date("2026-01-01"),
  body: "",
  ...over,
});

describe("links", () => {
  it("extracts internal Markdown and HTML links, without anchors or queries", () => {
    const paths = extractInternalPaths(
      "[a](/articles/a/) [b](/notes/b#x) <a href='/labs/c/?q=1'>c</a> [ext](https://x.fr/)",
    );
    expect([...paths].sort()).toEqual([
      "/articles/a/",
      "/labs/c/",
      "/notes/b/",
    ]);
  });
  it("computes backlinks, newest first, without self links", () => {
    const a = node({});
    const b = node({
      key: "b",
      path: "/notes/b/",
      slug: "b",
      body: "[a](/articles/a/)",
      date: new Date("2026-02-01"),
    });
    const c = node({
      key: "c",
      path: "/notes/c/",
      slug: "c",
      body: "[a](/articles/a/) [c](/notes/c/)",
      date: new Date("2026-03-01"),
    });
    const map = computeBacklinks([a, b, c]);
    expect(map.get("/articles/a/")?.map((n) => n.key)).toEqual(["c", "b"]);
    expect(map.get("/notes/c/")).toEqual([]);
  });
  it("puts explicit related pieces first, then shared tags, same language only", () => {
    const me = node({ tags: ["x", "y"], related: ["z"] });
    const z = node({ key: "z", slug: "z", path: "/z/" });
    const two = node({
      key: "two",
      slug: "two",
      path: "/two/",
      tags: ["x", "y"],
    });
    const one = node({ key: "one", slug: "one", path: "/one/", tags: ["x"] });
    const en = node({
      key: "en",
      slug: "en",
      path: "/en/",
      locale: "en",
      tags: ["x", "y"],
    });
    expect(computeRelated(me, [me, one, two, z, en]).map((n) => n.key)).toEqual(
      ["z", "two", "one"],
    );
  });
});

describe("search", () => {
  const docs: SearchDoc[] = [
    {
      t: "Durcir un pipeline GitHub Actions",
      d: "Épingler les actions",
      f: "Article",
      u: "/articles/durcir/",
      g: ["securite"],
    },
    {
      t: "Canary sur Workers",
      d: "Rollback automatique",
      f: "Article",
      u: "/articles/canary/",
      g: ["ci-cd"],
    },
  ];
  it("ignores accents and case", () => {
    expect(normalize("Épingler LES Actions")).toBe("epingler les actions");
    expect(searchDocs(docs, "epingl").map((d) => d.u)).toEqual([
      "/articles/durcir/",
    ]);
  });
  it("requires every word to match", () => {
    expect(searchDocs(docs, "pipeline rollback")).toEqual([]);
  });
  it("finds nearby content for a mistyped URL", () => {
    expect(nearby(docs, "/articles/durcir-pipline/")[0]?.u).toBe(
      "/articles/durcir/",
    );
    expect(nearby(docs, "/articles/")).toEqual([]);
  });
});

describe("i18n paths", () => {
  it("builds section paths with a trailing slash", () => {
    expect(sectionPath("dossiers", "en", "s1d1")).toBe("/en/series/s1d1/");
    expect(sectionPath("articles", "fr")).toBe("/articles/");
  });
  it("switches language, translating section segments", () => {
    expect(switchLocalePath("/dossiers/s1d1/", "en")).toBe("/en/series/s1d1/");
    expect(switchLocalePath("/en/series/s1d1/", "fr")).toBe("/dossiers/s1d1/");
    expect(switchLocalePath("/", "en")).toBe("/en/");
    expect(switchLocalePath("/en/", "fr")).toBe("/");
    expect(switchLocalePath("/mentions-legales/", "en")).toBe(
      "/en/legal-notice/",
    );
  });
});

describe("withTypography", () => {
  const data = {
    title: "Pourquoi ? La réponse : oui",
    description: "« Court » et précis !",
    highlight: "Pourquoi ?",
    changes: [{ date: new Date(0), note: "Ajout : une section" }],
    planned: ["Épisode 2 : le son"],
    tags: ["securite"],
  };
  it("sets the French no-break spaces in every prose field", () => {
    const fr = withTypography(data, "fr");
    expect(fr.title).toBe("Pourquoi\u202f? La réponse\u00a0: oui");
    expect(fr.description).toBe("«\u00a0Court\u00a0» et précis\u202f!");
    expect(fr.title).toContain(fr.highlight);
    expect(fr.changes[0]?.note).toBe("Ajout\u00a0: une section");
    expect(fr.planned[0]).toBe("Épisode 2\u00a0: le son");
    expect(fr.tags).toEqual(["securite"]);
    expect(data.title).toBe("Pourquoi ? La réponse : oui");
  });
  it("leaves English untouched", () => {
    expect(withTypography(data, "en")).toBe(data);
  });
});
