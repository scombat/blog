// Comparison of a French piece and its English translation: the copied fields, and
// the structure of the body. Pure functions: the caller resolves paths and slugs.
import { asDay, COPIED, kindOf } from "./fields.mjs";
import { normalizeBody } from "./hash.mjs";
import { stripComments, structureOf, TRANSLATED_BLOCKS } from "./structure.mjs";

/** Multiset difference: items of `a` missing from `b`. */
function missing(a, b) {
  const left = [...b];
  const out = [];
  for (const item of a) {
    const i = left.indexOf(item);
    if (i === -1) out.push(item);
    else left.splice(i, 1);
  }
  return out;
}

const list = (value) => (Array.isArray(value) ? value : []);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const show = (v) => (v === undefined ? "(none)" : JSON.stringify(v));

/**
 * Copied fields of the English file that differ from what the French file says.
 * `ctx.enSlug(collection, frSlug)` gives the English slug of a French piece, or
 * undefined when it has no translation.
 * Returns { expected, errors }: `expected` is the value each copied field must take.
 */
export function compareCopiedFields(fr, en, ctx) {
  const kind = kindOf(fr.collection);
  const expected = {};
  const errors = [];
  for (const key of COPIED[kind]) {
    const value = fr.data[key];
    expected[key] = ["date", "updated"].includes(key) ? asDay(value) : value;
  }
  if (kind === "entry") {
    if (typeof fr.data.dossier === "string") {
      const slug = ctx.enSlug("dossiers", fr.data.dossier);
      if (slug === undefined) {
        errors.push(
          `dossier "${fr.data.dossier}" has no English version: translate the dossier first`,
        );
      }
      expected.dossier = slug ?? en.data.dossier;
    } else {
      expected.dossier = undefined;
    }
    // A related piece without an English version cannot be shown in English.
    expected.related = list(fr.data.related)
      .map((slug) => ctx.enRelated(String(slug)))
      .filter((slug) => slug !== undefined);
  }
  for (const [key, value] of Object.entries(expected)) {
    let actual = en.data[key];
    if (["date", "updated"].includes(key)) actual = asDay(actual);
    if (key === "related") actual = list(actual);
    if (key === "featured") {
      actual = actual ?? false;
      expected[key] = value ?? false;
    }
    if (!same(actual, expected[key])) {
      errors.push(
        `"${key}" must be copied from the French version: ${show(expected[key])}, found ${show(actual)}`,
      );
    }
  }
  if (kind === "entry") {
    const frChanges = list(fr.data.changes);
    const enChanges = list(en.data.changes);
    if (frChanges.length === enChanges.length) {
      frChanges.forEach((c, i) => {
        if (asDay(c?.date) !== asDay(enChanges[i]?.date)) {
          errors.push(
            `"changes" entry ${i + 1}: the date must be copied from the French version (${asDay(c?.date)})`,
          );
        }
      });
    }
  }
  if (en.data.draft === false && fr.data.draft !== false) {
    errors.push(
      "the English version is published while the French version is a draft",
    );
  }
  return { expected, errors };
}

/**
 * Structure differences between the French body and its translation. Only
 * meaningful when the translation claims to be up to date (or is being stamped):
 * a stale translation differs by definition.
 *
 * ctx:
 *   expectedLink(url)  English counterpart of a French internal link (path only)
 *   resolve(piece, url) absolute path of a relative link of a piece
 *   englishTags(tags)  { tags, unknown } through the glossary
 */
export function compareStructure(fr, en, ctx) {
  const errors = [];
  const warnings = [];
  const a = structureOf(fr.body);
  const b = structureOf(en.body);
  const frLine = (n) => n + (fr.bodyLine ?? 1) - 1;
  const enLine = (n) => n + (en.bodyLine ?? 1) - 1;

  // Translatable fields that have a shape.
  const kind = kindOf(fr.collection);
  const { tags, unknown } = ctx.englishTags(list(fr.data.tags).map(String));
  for (const tag of unknown) {
    errors.push(
      `tag "${tag}" has no English tag in the glossary (packages/glossary/data/tags.yaml)`,
    );
  }
  if (unknown.length === 0 && !same(list(en.data.tags), tags)) {
    errors.push(
      `"tags" must be the English tags of the glossary: ${show(tags)}, found ${show(list(en.data.tags))}`,
    );
  }
  if ((fr.data.highlight === undefined) !== (en.data.highlight === undefined)) {
    errors.push(
      fr.data.highlight === undefined
        ? '"highlight" is set in English but not in French'
        : '"highlight" is missing: the French version highlights a part of its title',
    );
  }
  const listField = kind === "entry" ? "changes" : "planned";
  if (list(fr.data[listField]).length !== list(en.data[listField]).length) {
    errors.push(
      `"${listField}": ${list(fr.data[listField]).length} entries in French, ${list(en.data[listField]).length} in English`,
    );
  }

  // Untranslated text.
  const frBody = normalizeBody(fr.body);
  if (frBody !== "" && frBody === normalizeBody(en.body)) {
    errors.push("the English body is still the French text");
  } else if (
    String(fr.data.title ?? "") === String(en.data.title ?? "") &&
    String(fr.data.description ?? "") === String(en.data.description ?? "")
  ) {
    errors.push("the English title and description are still the French ones");
  }

  // Headings.
  if (a.headings.length !== b.headings.length) {
    errors.push(
      `headings: ${a.headings.length} in French, ${b.headings.length} in English`,
    );
  } else {
    a.headings.forEach((h, i) => {
      const other = b.headings[i];
      if (other && other.depth !== h.depth) {
        errors.push(
          `line ${enLine(other.line)}: heading level h${other.depth}, the French heading at line ${frLine(h.line)} is h${h.depth}`,
        );
      }
    });
  }

  // Code blocks.
  if (a.code.length !== b.code.length) {
    errors.push(
      `code blocks: ${a.code.length} in French, ${b.code.length} in English`,
    );
  } else {
    a.code.forEach((block, i) => {
      const other = b.code[i];
      if (!other) return;
      const where = `line ${enLine(other.line)}: code block ${i + 1}`;
      if (other.lang !== block.lang || other.inner !== block.inner) {
        errors.push(
          `${where} is "${other.lang}", the French block at line ${frLine(block.line)} is "${block.lang}"`,
        );
        return;
      }
      if (other.meta.trim() !== block.meta.trim()) {
        warnings.push(
          `${where}: its options differ from the French block (${block.meta.trim() || "none"})`,
        );
      }
      if (TRANSLATED_BLOCKS.has(block.inner)) return;
      if (
        stripComments(block.value, block.lang, block.inner) !==
        stripComments(other.value, other.lang, other.inner)
      ) {
        errors.push(
          `${where} differs from the French block at line ${frLine(block.line)} outside its comments`,
        );
      }
    });
  }

  // Images: the same files, whatever the alt text and the relative path.
  const frImages = a.images.map((i) => ctx.resolve(fr, i.url));
  const enImages = b.images.map((i) => ctx.resolve(en, i.url));
  for (const img of missing(frImages, enImages)) {
    errors.push(`image missing in English: ${img}`);
  }
  for (const img of missing(enImages, frImages)) {
    errors.push(`image not in the French version: ${img}`);
  }

  // Callouts, footnotes, tables, formulas.
  const frCallouts = a.callouts.map((c) => c.type);
  const enCallouts = b.callouts.map((c) => c.type);
  if (!same(frCallouts, enCallouts)) {
    errors.push(
      `callouts: [${frCallouts.join(", ")}] in French, [${enCallouts.join(", ")}] in English`,
    );
  }
  for (const [key, label] of [
    ["footnotes", "footnotes"],
    ["tables", "tables"],
    ["math", "display formulas"],
  ]) {
    if (a[key] !== b[key]) {
      errors.push(`${label}: ${a[key]} in French, ${b[key]} in English`);
    }
  }

  // Inline code: as many spans on both sides. A span may hold words to translate (a
  // label), which nothing tells apart from a command: a changed one is a warning, for
  // the full reading.
  if (a.inlineCode.length !== b.inlineCode.length) {
    errors.push(
      `inline code: ${a.inlineCode.length} in French, ${b.inlineCode.length} in English`,
    );
  }
  for (const code of missing(a.inlineCode, b.inlineCode)) {
    warnings.push(`inline code missing or changed in English: \`${code}\``);
  }
  for (const code of missing(b.inlineCode, a.inlineCode)) {
    warnings.push(`inline code not in the French version: \`${code}\``);
  }

  // Internal links point to the English pages.
  const internal = (piece, url, map) => {
    if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith("//")) return null;
    const path = url.split("#")[0].split("?")[0];
    if (path === "") return null;
    if (!path.startsWith("/")) return ctx.resolve(piece, path);
    const withSlash =
      path.endsWith("/") || (path.split("/").pop() ?? "").includes(".")
        ? path
        : `${path}/`;
    return map ? ctx.expectedLink(withSlash) : withSlash;
  };
  const frLinks = a.links
    .map((l) => internal(fr, l.url, true))
    .filter((l) => l !== null);
  const enLinks = b.links
    .map((l) => internal(en, l.url, false))
    .filter((l) => l !== null);
  for (const link of missing(frLinks, enLinks)) {
    errors.push(`internal link missing in English: ${link}`);
  }
  for (const link of missing(enLinks, frLinks)) {
    errors.push(`internal link not in the French version: ${link}`);
  }

  if (a.paragraphs !== b.paragraphs) {
    warnings.push(
      `paragraphs: ${a.paragraphs} in French, ${b.paragraphs} in English (a paragraph may be missing)`,
    );
  }
  return { errors, warnings, prose: { fr: a.prose, en: b.prose } };
}
