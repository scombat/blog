#!/usr/bin/env node
// pnpm update:content <file> --note "..." — records an update of a published piece:
// sets `updated` and adds the note to `changes` (shown to readers as
// "mis à jour le" and in the "Ce qui a changé" disclosure). The rest of the
// frontmatter is kept as written. Running it twice with the same note and date
// changes nothing.
//
// Usage:
//   pnpm update:content <file> --note "Ajout de la section sur Renovate."
//   Options:
//     --date YYYY-MM-DD   date of the update (default: today)
//
// Only the given file changes: the English version follows with the translation
// flow (the note is translated, `updated` is copied).
import { readFileSync, writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { parseDocument } from "yaml";
import {
  CONTENT_DIR,
  ENTRY_COLLECTIONS,
  locate,
  splitFrontmatter,
  today,
  userPath,
  validate,
} from "./lib.mjs";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Keeps the frontmatter as Prettier and the docs write it. */
const YAML_OUT = { lineWidth: 0, flowCollectionPadding: false };

const asDay = (value) =>
  value instanceof Date ? value.toISOString().slice(0, 10) : String(value);

/**
 * Returns the source with `updated` set and the change note added.
 * Pure: tested in tests/unit. Throws with a readable message on a refusal.
 */
export function applyUpdate(source, collection, { date, note }) {
  if (!ENTRY_COLLECTIONS.includes(collection)) {
    throw new Error(
      `${collection} have no update notes (only ${ENTRY_COLLECTIONS.join(", ")})`,
    );
  }
  if (!DATE.test(date) || Number.isNaN(Date.parse(date))) {
    throw new Error(`--date must be YYYY-MM-DD, got "${date}"`);
  }
  const text = (note ?? "").trim();
  if (!text)
    throw new Error('--note "..." is required: it is shown to readers');

  const { frontmatter, body } = splitFrontmatter(source);
  if (frontmatter === undefined) throw new Error("no YAML frontmatter");
  const doc = parseDocument(frontmatter);
  if (doc.errors.length)
    throw new Error(`invalid YAML frontmatter: ${doc.errors[0].message}`);
  const data = doc.toJS() ?? {};

  if (data.draft !== false) {
    throw new Error(
      "this piece is a draft: edit it freely, update notes are for published pieces",
    );
  }
  if (date < asDay(data.date)) {
    throw new Error(
      `the update (${date}) is older than the publication (${asDay(data.date)})`,
    );
  }
  if (data.updated !== undefined && date < asDay(data.updated)) {
    throw new Error(
      `the update (${date}) is older than the last one (${asDay(data.updated)})`,
    );
  }

  const changes = Array.isArray(data.changes) ? data.changes : [];
  const already = changes.some(
    (c) => asDay(c?.date) === date && String(c?.note ?? "").trim() === text,
  );
  doc.set("updated", date);
  if (!already) {
    if (!doc.has("changes") || !Array.isArray(data.changes)) {
      doc.set("changes", doc.createNode([]));
    }
    doc.get("changes").add(doc.createNode({ date, note: text }));
  }
  // Keep `draft` last, where pnpm new and the docs put it.
  if (doc.has("draft")) {
    const draft = doc.get("draft");
    doc.delete("draft");
    doc.set("draft", draft);
  }

  const updated = `---\n${doc.toString(YAML_OUT).trimEnd()}\n---\n${body}`;
  const check = validate(
    collection,
    parseDocument(doc.toString(YAML_OUT)).toJS(),
  );
  if (check.problems.length)
    throw new Error(`result invalid: ${check.problems.join("; ")}`);
  return updated;
}

export function parseArgs(argv) {
  const options = { date: today() };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--note") options.note = argv[++i];
    else if (arg === "--date") options.date = argv[++i] ?? "";
    else if (arg === "--root") options.root = argv[++i];
    else if (arg.startsWith("--")) throw new Error(`unknown option ${arg}`);
    else positional.push(arg);
  }
  if (positional.length !== 1) {
    throw new Error(
      'usage: pnpm update:content <file> --note "..." [--date YYYY-MM-DD]',
    );
  }
  return { file: userPath(positional[0]), options };
}

function main() {
  const { file, options } = parseArgs(process.argv.slice(2));
  const root = options.root ? resolve(options.root) : CONTENT_DIR;
  const where = locate(root, file);
  if (!where)
    throw new Error(`${file} is not a piece of content under ${root}`);
  const source = readFileSync(file, "utf8");
  const result = applyUpdate(source, where.collection, options);
  const shown = relative(process.env["INIT_CWD"] ?? process.cwd(), file);
  if (result === source) {
    console.log(`${shown}: already up to date.`);
    return;
  }
  writeFileSync(file, result);
  console.log(`${shown}: updated ${options.date}, note added.`);
  if (where.locale === "fr") {
    console.log(
      "The English version needs the same update (translation flow).",
    );
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    main();
  } catch (e) {
    console.error(`pnpm update:content: ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }
}
