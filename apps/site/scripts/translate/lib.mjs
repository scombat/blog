// Translation state of the content: pairs French pieces with their English
// translation and evaluates each pair with the logic of @blog/translate.
// Used by the pnpm translate:* CLIs (cli.mjs) and their tests.
import { dirname, relative, resolve, sep } from "node:path";
import { loadGlossary, tagMap } from "@blog/glossary";
import {
  asDay,
  compareCopiedFields,
  editFrontmatter,
  readData,
  compareStructure,
  englishTags,
  glossaryRules,
  glossaryWarnings,
  sourceHash,
  structureOf,
  TRANSLATION_FIELDS,
} from "@blog/translate";
import { SEGMENTS, sectionPath, switchLocalePath } from "../../src/i18n.ts";

const isDraft = (piece) => piece.raw?.draft !== false;

/**
 * Pairs every French piece with the English file whose `translationOf` names it.
 * Pairing problems (a missing or unknown `translationOf`, two translations of one
 * piece, translation fields in a French file) are errors of the file concerned.
 */
export function indexPairs(pieces) {
  const fr = pieces.filter((p) => p.locale === "fr" && p.raw);
  const en = pieces.filter((p) => p.locale === "en" && p.raw);
  const problems = new Map();
  const add = (piece, message) =>
    problems.set(piece, [...(problems.get(piece) ?? []), message]);
  const enOf = new Map();
  const frOf = new Map();
  for (const p of fr) {
    for (const key of TRANSLATION_FIELDS) {
      if (p.raw[key] !== undefined) {
        add(p, `"${key}" belongs to the English version only`);
      }
    }
  }
  for (const e of en) {
    const target = e.raw.translationOf;
    if (typeof target !== "string") {
      add(
        e,
        '"translationOf" is missing: the slug of the French piece this file translates',
      );
      continue;
    }
    const f = fr.find(
      (p) => p.collection === e.collection && p.slug === target,
    );
    if (!f) {
      add(
        e,
        `"translationOf": no French piece ${e.collection}/fr/${target}.md`,
      );
      continue;
    }
    if (enOf.has(f)) {
      add(e, `"translationOf": ${enOf.get(f).rel} already translates ${f.rel}`);
      continue;
    }
    enOf.set(f, e);
    frOf.set(e, f);
  }
  return { fr, en, enOf, frOf, problems };
}

/** Slug and path helpers of one content root, for @blog/translate. */
export function context(pairs, glossary) {
  const tags = tagMap(glossary);
  const findFr = (collection, slug) =>
    pairs.fr.find((p) => p.collection === collection && p.slug === slug);
  const enSlug = (collection, slug) => {
    const fr = findFr(collection, slug);
    return fr ? pairs.enOf.get(fr)?.slug : undefined;
  };
  const enRelated = (slug) => {
    const fr = pairs.fr.find(
      (p) => p.slug === slug && p.collection !== "dossiers",
    );
    return fr ? pairs.enOf.get(fr)?.slug : undefined;
  };
  /** English counterpart of a French internal path. */
  const expectedLink = (path) => {
    if (path === "/en" || path.startsWith("/en/")) return path;
    const parts = path.split("/").filter(Boolean);
    const file = (parts.at(-1) ?? "").includes(".");
    const section = Object.keys(SEGMENTS).find(
      (s) => SEGMENTS[s].fr === parts[0],
    );
    if (!section) {
      if (path === "/rss.xml") return "/en/rss.xml";
      // Files of public/ are the same in both languages.
      return file ? path : switchLocalePath(path, "en");
    }
    const rest = parts.slice(2);
    if (["articles", "labs", "notes", "dossiers"].includes(section)) {
      if (parts.length >= 2) {
        const slug = enSlug(section, parts[1]);
        // No English version yet: the English text keeps the French link.
        if (slug === undefined) return path;
        return `${sectionPath(section, "en", slug)}${rest.join("/")}${rest.length && !file ? "/" : ""}`;
      }
    }
    if (section === "tags" && parts.length >= 2) {
      const tag = tags.get(parts[1]) ?? parts[1];
      return `${sectionPath("tags", "en", tag)}${rest.join("/")}${rest.length && !file ? "/" : ""}`;
    }
    const base = `/en/${parts.map((p, i) => (i === 0 ? SEGMENTS[section].en : p)).join("/")}`;
    return file ? base : `${base}/`;
  };
  return {
    enSlug,
    enRelated,
    expectedLink,
    englishTags: (frTags) => englishTags(glossary, frTags, tags),
  };
}

/**
 * Translation state of every French piece (and of English files that translate
 * nothing). Severity follows decision 1 of the writing method: a missing or stale
 * translation blocks only when the French piece is published; an inconsistent
 * one always blocks.
 *
 * Result: [{ fr, en, state, hash, errors, warnings }], findings as { file, message },
 * state one of
 * "missing" | "unstamped" | "stale" | "up-to-date" | "orphan".
 */
export function evaluate(pieces, root, options = {}) {
  const glossary = options.glossary ?? loadGlossary();
  // Built only when there is an English text to check: ~1,000 patterns.
  let rules = options.rules;
  const rulesOf = () => (rules ??= glossaryRules(glossary));
  const pairs = indexPairs(pieces);
  const ctx = context(pairs, glossary);
  const display = (abs) => relative(root, abs).split(sep).join("/");
  ctx.resolve = (piece, url) =>
    display(resolve(dirname(piece.file), decodeURIComponent(url)));

  const results = [];
  for (const fr of pairs.fr) {
    const en = pairs.enOf.get(fr);
    const at = (piece) => (message) => ({ file: piece.file, message });
    const errors = (pairs.problems.get(fr) ?? []).map(at(fr));
    const warnings = [];
    const hash = sourceHash(fr.collection, fr.raw, fr.body);
    const published = !isDraft(fr);
    const severity = published ? errors : warnings;
    const result = { fr, en, hash, errors, warnings, state: "missing" };
    results.push(result);
    if (!en) {
      severity.push(
        at(fr)(
          `no English version${published ? " of a published piece" : ""}: pnpm translate:sync ${fr.slug} --slug <english-slug>`,
        ),
      );
      continue;
    }
    const copied = compareCopiedFields(
      { ...fr, data: fr.raw },
      { ...en, data: en.raw },
      ctx,
    );
    errors.push(...copied.errors.map(at(en)));
    if (en.raw.sourceHash === undefined) {
      result.state = "unstamped";
      severity.push(
        at(en)(
          `not stamped yet: once reviewed, pnpm translate:stamp ${en.slug}`,
        ),
      );
      // A translation in progress: what the stamp would refuse, as warnings.
      const structure = compareStructure(
        { ...fr, data: fr.raw },
        { ...en, data: en.raw },
        ctx,
      );
      warnings.push(
        ...[...structure.errors, ...structure.warnings].map((m) =>
          at(en)(`before stamping: ${m}`),
        ),
      );
    } else if (en.raw.sourceHash !== hash) {
      result.state = "stale";
      severity.push(
        at(en)(
          `the French version changed since the translation: pnpm translate:diff ${en.slug} shows what to retranslate`,
        ),
      );
    } else {
      result.state = "up-to-date";
      const structure = compareStructure(
        { ...fr, data: fr.raw },
        { ...en, data: en.raw },
        ctx,
      );
      errors.push(...structure.errors.map(at(en)));
      warnings.push(...structure.warnings.map(at(en)));
    }
    if (published && isDraft(en)) {
      warnings.push(
        at(en)(
          "the French version is published, the English one is still a draft",
        ),
      );
    }
    warnings.push(
      ...glossaryWarnings(
        structureOf(fr.body).prose,
        structureOf(en.body).prose,
        rulesOf(),
      ).map(at(en)),
    );
  }
  for (const en of pairs.en) {
    if (pairs.frOf.has(en)) continue;
    results.push({
      fr: undefined,
      en,
      hash: undefined,
      state: "orphan",
      errors: (pairs.problems.get(en) ?? []).map((message) => ({
        file: en.file,
        message,
      })),
      warnings: [],
    });
  }
  return { results, pairs, ctx, glossary };
}

/**
 * The English source after copying what the French version dictates: copied
 * fields, English tags, slugs of `dossier` and `related`, dates of `changes`
 * (new French change notes are appended in French, to translate). Without an
 * English source, a new translation starts as a copy of the French file, to be
 * translated in place: same structure, `translationOf`, `draft: true`.
 * Throws when the French version names something that has no English version yet.
 */
export function syncSource(fr, enSource, ctx) {
  const copied = compareCopiedFields(
    { ...fr, data: fr.raw },
    { collection: fr.collection, data: enSource ? readData(enSource) : {} },
    ctx,
  );
  const blocking = copied.errors.filter((m) =>
    m.includes("has no English version"),
  );
  if (blocking.length) throw new Error(blocking.join("; "));
  const { tags, unknown } = ctx.englishTags(
    (Array.isArray(fr.raw.tags) ? fr.raw.tags : []).map(String),
  );
  if (unknown.length) {
    throw new Error(
      `no English tag in the glossary for: ${unknown.join(", ")} (packages/glossary/data/tags.yaml)`,
    );
  }
  const changes = { ...copied.expected, tags };
  if (changes.featured === false && fr.raw.featured === undefined) {
    changes.featured = undefined;
  }
  if (Array.isArray(changes.related) && changes.related.length === 0) {
    changes.related = fr.raw.related === undefined ? undefined : [];
  }
  if (!enSource) {
    return editFrontmatter(fr.source, {
      ...changes,
      translationOf: fr.slug,
      sourceHash: undefined,
      draft: true,
    });
  }
  const en = readData(enSource);
  if (Array.isArray(fr.raw.changes)) {
    const enChanges = Array.isArray(en.changes) ? en.changes : [];
    changes.changes = fr.raw.changes.map((c, i) => ({
      date: asDay(c?.date),
      note: enChanges[i]?.note ?? c?.note,
    }));
    if (enChanges.length > fr.raw.changes.length) {
      changes.changes.push(...enChanges.slice(fr.raw.changes.length));
    }
  }
  changes.translationOf = fr.slug;
  return editFrontmatter(enSource, changes);
}
