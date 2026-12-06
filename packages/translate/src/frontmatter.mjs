// Reading and editing frontmatter while keeping it as written (order, comments,
// flow lists), the way Prettier and the docs write it.
import { isSeq, parseDocument } from "yaml";

/** Keeps the frontmatter as Prettier and the docs write it. */
export const YAML_OUT = { lineWidth: 0, flowCollectionPadding: false };

/**
 * Splits a Markdown source into its YAML frontmatter and body.
 * `bodyLine` is the 1-based line of the file where the body starts.
 */
export function splitFrontmatter(source) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(source);
  if (!m) return { frontmatter: undefined, body: source, bodyLine: 1 };
  const bodyLine = m[0].split("\n").length + (m[0].endsWith("\n") ? 0 : 1);
  return { frontmatter: m[1], body: source.slice(m[0].length), bodyLine };
}

/** Frontmatter data of a source (plain YAML 1.2: dates stay strings). */
export function readData(source) {
  const { frontmatter } = splitFrontmatter(source);
  if (frontmatter === undefined) throw new Error("no YAML frontmatter");
  const doc = parseDocument(frontmatter);
  if (doc.errors.length) {
    throw new Error(`invalid YAML frontmatter: ${doc.errors[0].message}`);
  }
  return doc.toJS() ?? {};
}

/**
 * Applies `changes` to the frontmatter of a source: a value sets a field, undefined
 * removes it. New fields go before `draft`, which stays last. A list keeps the
 * flow style (`[a, b]`) of the list it replaces.
 */
export function editFrontmatter(source, changes) {
  const { frontmatter, body } = splitFrontmatter(source);
  if (frontmatter === undefined) throw new Error("no YAML frontmatter");
  const doc = parseDocument(frontmatter);
  if (doc.errors.length) {
    throw new Error(`invalid YAML frontmatter: ${doc.errors[0].message}`);
  }
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined) {
      doc.delete(key);
      continue;
    }
    const before = doc.get(key, true);
    const node = doc.createNode(value);
    if (isSeq(node)) node.flow = isSeq(before) ? before.flow : true;
    doc.set(key, node);
  }
  // Keep `draft` last, where pnpm new and the docs put it.
  if (doc.has("draft")) {
    const draft = doc.get("draft");
    doc.delete("draft");
    doc.set("draft", draft);
  }
  return `---\n${doc.toString(YAML_OUT).trimEnd()}\n---\n${body}`;
}
