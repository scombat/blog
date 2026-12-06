#!/usr/bin/env node
// pnpm new <format> <slug> — opens the work on a new piece of content:
// creates the branch content/<slug> and the French file, valid against the schema
// from the first second, with `draft: true`.
//
// Usage:
//   pnpm new <format> <slug> [options]
//     <format>              articles | labs | notes | dossiers
//     <slug>                kebab-case, becomes the URL: /articles/<slug>/
//   Options:
//     --title "..."         title (default: a TODO(steve) placeholder)
//     --description "..."   summary (default: a TODO(steve) placeholder)
//     --dossier <slug>      attaches the piece to a dossier (not for dossiers)
//     --episode <n>         its position (default: the next free episode)
//     --from <ref>          base of the branch (default: main)
//     --no-branch           only creates the file, on the current branch
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { stringify } from "yaml";
import {
  COLLECTIONS,
  CONTENT_DIR,
  LOCALES,
  SLUG,
  findPieceFile,
  loadContent,
  parseFrontmatter,
  today,
  userPath,
  validate,
} from "./lib.mjs";

const TODO = "TODO(steve)";

/** Frontmatter and body of a new piece. Pure: tested in tests/unit. */
export function renderTemplate(collection, options = {}) {
  const fields = {
    title: options.title ?? TODO,
    description: options.description ?? TODO,
    date: options.date ?? today(),
  };
  if (collection === "dossiers") {
    Object.assign(fields, { status: "ongoing", planned: [], tags: [] });
  } else {
    fields.tags = [];
    if (options.dossier) {
      fields.dossier = options.dossier;
      fields.episode = options.episode;
    }
  }
  // Never false here: publishing is Steve's decision.
  fields.draft = true;
  const yaml = stringify(fields).trimEnd();
  return `---\n${yaml}\n---\n\n${TODO}\n`;
}

/** Next free episode of a dossier, from the pieces already attached to it. */
export function nextEpisode(pieces, dossier, locale = "fr") {
  const episodes = pieces
    .filter((p) => p.locale === locale && p.raw?.dossier === dossier)
    .map((p) => Number(p.raw.episode) || 0);
  return Math.max(0, ...episodes) + 1;
}

export function parseArgs(argv) {
  const options = { branch: true, from: "main" };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${arg} needs a value`);
      return v;
    };
    if (arg === "--title") options.title = value();
    else if (arg === "--description") options.description = value();
    else if (arg === "--dossier") options.dossier = value();
    else if (arg === "--episode") options.episode = Number(value());
    else if (arg === "--from") options.from = value();
    else if (arg === "--no-branch") options.branch = false;
    else if (arg === "--root") options.root = value();
    else if (arg.startsWith("--")) throw new Error(`unknown option ${arg}`);
    else positional.push(arg);
  }
  const [collection, slug, ...extra] = positional;
  if (!collection || !slug || extra.length) {
    throw new Error("usage: pnpm new <format> <slug> [options]");
  }
  return { collection, slug, options };
}

/** Checks the request against the content. Returns the template options. */
export function plan(pieces, root, collection, slug, options) {
  if (!COLLECTIONS.includes(collection)) {
    const hint = COLLECTIONS.find((c) => c === `${collection}s`);
    throw new Error(
      `unknown format "${collection}"${hint ? ` (did you mean "${hint}"?)` : ""}: ${COLLECTIONS.join(", ")}`,
    );
  }
  if (!SLUG.test(slug)) {
    throw new Error(
      `"${slug}" is not a kebab-case slug (example: canary-cloudflare-workers)`,
    );
  }
  for (const locale of LOCALES) {
    const existing = findPieceFile(root, collection, locale, slug);
    if (existing) throw new Error(`${relative(root, existing)} already exists`);
  }
  const template = { title: options.title, description: options.description };
  if (options.dossier !== undefined || options.episode !== undefined) {
    if (collection === "dossiers")
      throw new Error("a dossier cannot belong to a dossier");
    if (options.dossier === undefined)
      throw new Error("--episode needs --dossier");
    if (!findPieceFile(root, "dossiers", "fr", options.dossier)) {
      throw new Error(
        `dossier "${options.dossier}" not found: create it first with pnpm new dossiers ${options.dossier}`,
      );
    }
    const episode = options.episode ?? nextEpisode(pieces, options.dossier);
    if (!Number.isInteger(episode) || episode < 1) {
      throw new Error("--episode must be a positive integer");
    }
    const taken = pieces.find(
      (p) =>
        p.locale === "fr" &&
        p.raw?.dossier === options.dossier &&
        p.raw?.episode === episode,
    );
    if (taken)
      throw new Error(
        `episode ${episode} of "${options.dossier}" is already ${taken.rel}`,
      );
    template.dossier = options.dossier;
    template.episode = episode;
  }
  return template;
}

function git(args) {
  return execFileSync("git", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function branchExists(branch) {
  try {
    git(["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`]);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  const { collection, slug, options } = parseArgs(process.argv.slice(2));
  const root = options.root ? resolve(options.root) : CONTENT_DIR;
  const pieces = await loadContent(root);
  const template = plan(pieces, root, collection, slug, options);
  const source = renderTemplate(collection, template);

  // The template must pass the same schema as the build.
  const parsed = parseFrontmatter(source);
  const { problems } = validate(collection, parsed.data);
  if (problems.length)
    throw new Error(`template invalid: ${problems.join("; ")}`);

  if (options.branch) {
    const branch = `content/${slug}`;
    if (branchExists(branch))
      throw new Error(`branch ${branch} already exists`);
    git(["switch", "--create", branch, options.from]);
    console.log(`Branch ${branch} created from ${options.from}.`);
  }

  const file = join(root, collection, "fr", `${slug}.md`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, source, { flag: "wx" });
  const shown = relative(process.env["INIT_CWD"] ?? process.cwd(), file);
  console.log(`Created ${shown} (draft).`);
  console.log(
    `Next: write it, preview with \`pnpm --filter @blog/site dev\`, check with \`pnpm check:content ${shown}\`.`,
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    await main();
  } catch (e) {
    console.error(`pnpm new: ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }
}
