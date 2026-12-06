// Shared helpers of the content tools (pnpm new, check:content, update:content).
// Everything here is pure or reads files only: the CLIs add git and output.
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseDocument } from "yaml";
import { schemas } from "../../src/schema.ts";

export { schemas };

/** apps/site, whatever the current directory. */
export const SITE_DIR = fileURLToPath(new URL("../../", import.meta.url));
/** The real content. Tests pass their own root. */
export const CONTENT_DIR = join(SITE_DIR, "src", "content");
export const LOCALES = ["fr", "en"];
export const COLLECTIONS = Object.keys(schemas);
/** Collections whose pieces take `updated` and `changes` (every format but dossiers). */
export const ENTRY_COLLECTIONS = COLLECTIONS.filter((c) => c !== "dossiers");
export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Paths given on the command line are relative to where the user typed them. */
export function userPath(p) {
  return resolve(process.env["INIT_CWD"] ?? process.cwd(), p);
}

/** Today's date (local time) as YYYY-MM-DD. */
export function today(now = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * Splits a Markdown source into its YAML frontmatter and body.
 * `bodyLine` is the 1-based line of the file where the body starts.
 */
export function splitFrontmatter(source) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(source);
  if (!m) return { frontmatter: undefined, body: source, bodyLine: 1 };
  const bodyLine = m[0].split("\n").length + (m[0].endsWith("\n") ? 0 : 1);
  return {
    frontmatter: m[1],
    body: source.slice(m[0].length),
    bodyLine,
  };
}

/** Parses the frontmatter. Returns `{ data }` or `{ error }`. */
export function parseFrontmatter(source) {
  const { frontmatter } = splitFrontmatter(source);
  if (frontmatter === undefined) return { error: "no YAML frontmatter" };
  const doc = parseDocument(frontmatter);
  if (doc.errors.length > 0) {
    return { error: `invalid YAML frontmatter: ${doc.errors[0].message}` };
  }
  const data = doc.toJS() ?? {};
  if (typeof data !== "object" || Array.isArray(data)) {
    return { error: "the frontmatter must be a YAML mapping" };
  }
  return { data };
}

/** Validates frontmatter data against its collection schema. */
export function validate(collection, data) {
  const result = schemas[collection].safeParse(data);
  if (result.success) return { data: result.data, problems: [] };
  return {
    data: undefined,
    problems: result.error.issues.map(
      (i) => `${i.path.length ? `${i.path.join(".")}: ` : ""}${i.message}`,
    ),
  };
}

/**
 * Where a content file sits: `<collection>/<locale>/<slug>.md(x)` under a content
 * root. Returns undefined for files outside that shape (LICENSE.md, assets...).
 */
export function locate(root, file) {
  const rel = relative(root, file).split(sep).join("/");
  const m = /^([^/]+)\/([^/]+)\/(.+)\.mdx?$/.exec(rel);
  if (!m) return undefined;
  return { rel, collection: m[1], locale: m[2], slug: m[3] };
}

async function* walk(dir) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (/\.mdx?$/.test(e.name)) yield p;
  }
}

/**
 * Loads every piece of content under a root, drafts included.
 * Each piece: { file, rel, collection, locale, slug, source, body, bodyLine,
 * raw (frontmatter as written), data (parsed by the schema, or undefined),
 * problems (frontmatter and schema errors) }.
 */
export async function loadContent(root) {
  const pieces = [];
  for await (const file of walk(root)) {
    const where = locate(root, file);
    if (!where) continue;
    const source = await readFile(file, "utf8");
    const { body, bodyLine } = splitFrontmatter(source);
    const piece = {
      file,
      ...where,
      source,
      body,
      bodyLine,
      raw: undefined,
      data: undefined,
      problems: [],
    };
    if (!COLLECTIONS.includes(where.collection)) {
      piece.problems.push(
        `unknown format folder "${where.collection}" (expected one of: ${COLLECTIONS.join(", ")})`,
      );
    } else if (!LOCALES.includes(where.locale)) {
      piece.problems.push(
        `unknown language folder "${where.locale}" (expected fr or en)`,
      );
    } else {
      if (!SLUG.test(where.slug)) {
        piece.problems.push(
          `the file name "${where.slug}" is not a kebab-case slug`,
        );
      }
      const parsed = parseFrontmatter(source);
      if (parsed.error) piece.problems.push(parsed.error);
      else {
        piece.raw = parsed.data;
        const checked = validate(where.collection, parsed.data);
        piece.data = checked.data;
        for (const p of checked.problems) piece.problems.push(`schema: ${p}`);
      }
    }
    pieces.push(piece);
  }
  return pieces.sort((a, b) => a.rel.localeCompare(b.rel));
}

/** Content file of a piece, whatever its extension. */
export function findPieceFile(root, collection, locale, slug) {
  for (const ext of ["md", "mdx"]) {
    const file = join(root, collection, locale, `${slug}.${ext}`);
    if (existsSync(file)) return file;
  }
  return undefined;
}
