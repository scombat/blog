#!/usr/bin/env node
// pnpm translate:<command> — the translation tools (docs/authoring.md).
//
//   pnpm translate:status [pieces...]       state of the English version of each piece
//   pnpm translate:check [pieces...]        the same, as a check: run by the pre-commit
//                                           hook and CI; fails on errors
//   pnpm translate:diff <piece>             what changed in French since the translation
//   pnpm translate:sync <piece> [--slug s]  creates the English file (with --slug), or
//                                           copies the copied fields into it again
//   pnpm translate:stamp <piece>            syncs, checks the structure, then records
//                                           that the English version matches the French
//
// <piece>: a French or English content file, a slug, or <format>/<slug> as
// translate:status prints it. A name that matches no piece is an error in every command:
// a check never passes because it checked nothing. Option --root <dir> changes the
// content folder (tests).
//
// Severity (decision 1 of the writing method): a missing, unstamped or stale English
// version is an error when the French piece is published, a warning on a draft. An
// inconsistent one (pairing, copied fields, structure of an up-to-date translation,
// English published without French) is always an error. Glossary findings are warnings.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import {
  compareStructure,
  findSourceVersion,
  gitIn,
  readData,
  editFrontmatter,
  splitFrontmatter,
  translatableDiff,
} from "@blog/translate";
import { CONTENT_DIR, SLUG, loadContent, userPath } from "../content/lib.mjs";
import { evaluate, syncSource } from "./lib.mjs";

const COMMANDS = ["status", "check", "diff", "sync", "stamp"];

export function parseArgs(argv) {
  const [command, ...rest] = argv;
  if (!COMMANDS.includes(command ?? "")) {
    throw new Error(
      `usage: pnpm translate:<${COMMANDS.join("|")}> [...] (docs/authoring.md)`,
    );
  }
  const options = { root: CONTENT_DIR, targets: [] };
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === "--root") options.root = resolve(rest[++i] ?? "");
    else if (arg === "--slug") options.slug = rest[++i];
    else if (arg.startsWith("--")) throw new Error(`unknown option ${arg}`);
    else options.targets.push(arg);
  }
  return { command, options };
}

const display = (file) =>
  relative(process.env["INIT_CWD"] ?? process.cwd(), file);

/**
 * Where a command argument points as a file: relative to where the command was typed,
 * or to the content folder (notes/fr/a.md, as the messages print it).
 */
function targetFile(target, root) {
  const typed = userPath(target);
  if (existsSync(typed) || !root) return typed;
  const inContent = join(root, target);
  return existsSync(inContent) ? inContent : typed;
}

/**
 * The French piece a command argument names: a French or English file, a slug, or
 * <format>/<slug> as translate:status prints it.
 */
export function findPiece(pairs, target, root) {
  const file = targetFile(target, root);
  if (existsSync(file)) {
    const fr = pairs.fr.find((p) => p.file === file);
    if (fr) return fr;
    const en = pairs.en.find((p) => p.file === file);
    if (en) {
      const source = pairs.frOf.get(en);
      if (!source) {
        throw new Error(
          `${display(file)} translates no French piece (check its translationOf)`,
        );
      }
      return source;
    }
    throw new Error(`${display(file)} is not a piece of content`);
  }
  const named = (is) =>
    new Set([
      ...pairs.fr.filter(is),
      ...pairs.en
        .filter((p) => is(p) && pairs.frOf.has(p))
        .map((p) => pairs.frOf.get(p)),
    ]);
  let matches = named((p) => p.slug === target);
  const [, collection, slug] = /^([^/]+)\/([^/]+)$/.exec(target) ?? [];
  if (matches.size === 0 && slug) {
    matches = named((p) => p.collection === collection && p.slug === slug);
  }
  if (matches.size === 0) {
    throw new Error(
      `no piece named "${target}": give a slug, <format>/<slug> or a content file`,
    );
  }
  if (matches.size > 1) {
    throw new Error(
      `"${target}" names several pieces, give the file: ${[...matches].map((p) => p.rel).join(", ")}`,
    );
  }
  return [...matches][0];
}

const label = (piece) =>
  `${piece.slug}${piece.raw?.draft === false ? "" : " (draft)"}`;

const STATES = {
  missing: "missing",
  unstamped: "not stamped",
  stale: "stale",
  "up-to-date": "up to date",
  orphan: "translates nothing",
};

/**
 * Results that concern the given pieces, or all of them. A Markdown path in the content
 * folder selects its piece and is skipped when it is none: Lefthook gives every staged
 * content file, and a deleted one no longer exists. Anything else is a name or a
 * mistyped path, and throws when it matches nothing.
 */
export function select(results, pairs, targets, root) {
  if (!targets.length) return results;
  const files = new Set(
    targets.map((target) => {
      if (!/\.mdx?$/.test(target)) return findPiece(pairs, target, root).file;
      const file = targetFile(target, root);
      if (!existsSync(file) && !file.startsWith(root + sep)) {
        throw new Error(`no such file: ${target}`);
      }
      return file;
    }),
  );
  return results.filter((r) => files.has(r.fr?.file) || files.has(r.en?.file));
}

function report(results) {
  let errors = 0;
  let warnings = 0;
  for (const r of results) {
    for (const f of r.errors)
      console.error(`${display(f.file)}: error: ${f.message}`);
    for (const f of r.warnings)
      console.warn(`${display(f.file)}: warning: ${f.message}`);
    errors += r.errors.length;
    warnings += r.warnings.length;
  }
  return { errors, warnings };
}

async function main() {
  const { command, options } = parseArgs(process.argv.slice(2));
  const root = options.root;
  const pieces = await loadContent(root);
  const { results, pairs, ctx } = evaluate(pieces, root);

  if (command === "status" || command === "check") {
    const chosen = select(results, pairs, options.targets, root);
    if (command === "status") {
      for (const r of chosen) {
        const name = r.fr
          ? `${r.fr.collection}/${label(r.fr)}`
          : `${r.en.collection}/en/${r.en.slug}`;
        const en = r.en && r.fr ? ` → ${label(r.en)}` : "";
        console.log(`${name}${en}: ${STATES[r.state]}`);
      }
    }
    const { errors, warnings } = report(chosen);
    const summary = `${chosen.filter((r) => r.fr).length} piece(s): ${errors} error(s), ${warnings} warning(s).`;
    if (errors && command === "check") {
      console.error(`\n${summary}`);
      process.exit(1);
    }
    console.log(summary);
    return;
  }

  if (options.targets.length !== 1) {
    throw new Error(`usage: pnpm translate:${command} <piece>`);
  }
  const fr = findPiece(pairs, options.targets[0], root);
  const result = results.find((r) => r.fr === fr);
  const en = result?.en;

  if (command === "sync") {
    let file = en?.file;
    if (!en) {
      const slug = options.slug;
      if (!slug || !SLUG.test(slug)) {
        throw new Error(
          "a new translation needs its English slug: --slug <kebab-case-slug>",
        );
      }
      const ext = fr.file.endsWith(".mdx") ? "mdx" : "md";
      file = join(root, fr.collection, "en", `${slug}.${ext}`);
      if (existsSync(file)) throw new Error(`${display(file)} already exists`);
    } else if (options.slug && options.slug !== en.slug) {
      throw new Error(
        `${en.rel} already translates ${fr.rel}: rename the file to change its slug`,
      );
    }
    const before = en ? en.source : undefined;
    const after = syncSource(fr, before, ctx);
    if (after === before) {
      console.log(`${display(file)}: already in sync with ${fr.rel}.`);
      return;
    }
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, after);
    console.log(
      en
        ? `${display(file)}: copied fields synced from ${fr.rel}.`
        : `${display(file)}: created from ${fr.rel}, as a draft. Translate it in place, then pnpm translate:stamp ${display(file)}.`,
    );
    return;
  }

  if (!en) {
    throw new Error(
      `${fr.rel} has no English version: pnpm translate:sync ${fr.rel} --slug <english-slug>`,
    );
  }

  if (command === "diff") {
    const stamped = en.raw.sourceHash;
    if (stamped === undefined) {
      console.log(
        `${en.rel} was never stamped: there is no earlier translation to compare with, translate the whole piece.`,
      );
      return;
    }
    // Paths as git gives them: the folder may be reached through a symlink (macOS
    // /tmp and /var), and the top level git prints is then not a prefix of the file.
    const git = gitIn(dirname(fr.file));
    const top = git(["rev-parse", "--show-toplevel"]).trim();
    const prefix = git(["rev-parse", "--show-prefix"]).trim();
    const version = findSourceVersion({
      git: gitIn(top),
      file: `${prefix}${basename(fr.file)}`,
      collection: fr.collection,
      hash: stamped,
      current: fr.source,
    });
    if (!version) {
      throw new Error(
        `the French version stamped in ${en.rel} (${stamped}) is not in the git history: compare the two versions by hand`,
      );
    }
    if (version.ref === "working tree") {
      console.log(`${en.rel} is up to date: nothing to retranslate.`);
      return;
    }
    const short = version.ref.slice(0, 7);
    const diff = translatableDiff(fr.collection, version.source, fr.source, [
      `${fr.slug}@${short}`,
      `${fr.slug}@working-tree`,
    ]);
    console.log(
      `French changes since the translation of ${en.rel} (stamped against ${short}):\n`,
    );
    console.log(diff || "(only the layout changed: stamp it again)");
    return;
  }

  if (command === "stamp") {
    const synced = syncSource(fr, en.source, ctx);
    const data = readData(synced);
    const { body, bodyLine } = splitFrontmatter(synced);
    const candidate = { ...en, source: synced, raw: data, body, bodyLine };
    const others = pieces.map((p) => (p === en ? candidate : p));
    const check = evaluate(others, root).results.find(
      (r) => r.fr?.file === fr.file,
    );
    const structure = compareStructure(
      { ...fr, data: fr.raw },
      { ...candidate, data },
      ctx,
    );
    const problems = [
      ...new Set([
        ...(check?.errors ?? [])
          .map((f) => f.message)
          .filter(
            (m) => !/not stamped yet|changed since the translation/.test(m),
          ),
        ...structure.errors,
      ]),
    ];
    if (problems.length) {
      for (const m of problems)
        console.error(`${display(en.file)}: error: ${m}`);
      console.error(`\nNot stamped: ${problems.length} problem(s).`);
      process.exit(1);
    }
    for (const m of structure.warnings) {
      console.warn(`${display(en.file)}: warning: ${m}`);
    }
    const stamped = editFrontmatter(synced, { sourceHash: result.hash });
    if (stamped === en.source) {
      console.log(`${en.rel}: already stamped against ${fr.rel}.`);
      return;
    }
    writeFileSync(en.file, stamped);
    console.log(`${en.rel}: stamped against ${fr.rel} (${result.hash}).`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    await main();
  } catch (error) {
    console.error(`error: ${error.message}`);
    process.exit(1);
  }
}
