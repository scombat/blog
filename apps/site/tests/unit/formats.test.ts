// Format contracts (docs/formats/<format>.md) must match the schemas
// (src/schema.ts) and the collections (src/content.config.ts): one contract per
// collection, the right folder and URLs, and a Fields table equal to the schema.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { z } from "astro/zod";
import { sectionPath } from "../../src/i18n";
import { schemas, type CollectionName } from "../../src/schema";

const docsDir = new URL("../../../../docs/formats/", import.meta.url);
const read = (url: URL) => readFileSync(url, "utf8");
const names = Object.keys(schemas) as CollectionName[];

type Row = { field: string; required: boolean; default: string };

/** Rows of the table under "## Fields". */
function fieldsTable(markdown: string): Row[] {
  const section = /^## Fields\n([\s\S]*?)(?=^## |$(?![\s\S]))/m.exec(markdown);
  if (!section) return [];
  return (section[1] ?? "")
    .split("\n")
    .filter((l) => /^\|\s*`/.test(l))
    .map((l) => {
      const cells = l.split("|").map((c) => c.trim());
      return {
        field: (cells[1] ?? "").replace(/`/g, ""),
        required: cells[2] === "yes",
        default: (cells[3] ?? "").replace(/`/g, ""),
      };
    });
}

/** What the schema says about one field, written like the table. */
function describeField(type: z.ZodType): Omit<Row, "field"> {
  const empty = type.safeParse(undefined);
  if (!empty.success) return { required: true, default: "" };
  const value = empty.data;
  return {
    required: false,
    default:
      value === undefined
        ? ""
        : typeof value === "string"
          ? value
          : JSON.stringify(value),
  };
}

test("one contract per collection, and no other", () => {
  const docs = readdirSync(docsDir)
    .filter((f) => f.endsWith(".md"))
    .map((f) => f.replace(/\.md$/, ""))
    .sort();
  expect(docs).toEqual([...names].sort());
});

test("content.config.ts declares every schema as a collection", () => {
  const config = read(new URL("../../src/content.config.ts", import.meta.url));
  const declared = [
    ...config.matchAll(
      /(\w+): defineCollection\(\{\s*loader: loader\("(\w+)"\),\s*schema: schemas\.(\w+)/g,
    ),
  ];
  for (const m of declared) expect([m[2], m[3]]).toEqual([m[1], m[1]]);
  expect(declared.map((m) => m[1]).sort()).toEqual([...names].sort());
});

describe.each(names)("docs/formats/%s.md", (name) => {
  const doc = read(new URL(`${name}.md`, docsDir));

  test("folder", () => {
    expect(doc).toContain(
      `**Folder:** \`apps/site/src/content/${name}/<lang>/<slug>.md\``,
    );
  });

  test("URLs", () => {
    const url = /\*\*URL:\*\*(.*)/.exec(doc)?.[1] ?? "";
    expect(url).toContain(`\`${sectionPath(name, "fr", "<slug>")}\` (French)`);
    expect(url).toContain(`\`${sectionPath(name, "en", "<slug>")}\` (English)`);
  });

  test("Fields table matches the schema", () => {
    const shape = schemas[name].shape as Record<string, z.ZodType>;
    const expected = Object.entries(shape).map(([field, type]) => ({
      field,
      ...describeField(type),
    }));
    expect(fieldsTable(doc)).toEqual(expected);
  });

  test("names the tool that creates a piece", () => {
    expect(doc).toContain(`\`pnpm new ${name} <slug>\``);
  });
});
