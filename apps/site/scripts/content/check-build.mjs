#!/usr/bin/env node
// pnpm check:build — every published piece of content has its page in the build.
//
// The build that CI uploads is the one deployed to production after the merge
// (scripts/deploy/find-artifact.mjs). A build that silently drops pages would ship:
// on 2026-12-19 a CI build lost a whole collection and one article, and the site
// answered 404 on them. This check reads the sources with the content tools, not with
// Astro, and fails when a published piece or dossier has no page in the build.
//
// Usage:
//   pnpm check:build                              the real content against apps/site/dist
//   node scripts/content/check-build.mjs --root <content dir> --dist <build dir>
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sectionPath } from "../../src/i18n.ts";
import { CONTENT_DIR, LOCALES, SITE_DIR, loadContent } from "./lib.mjs";

/**
 * Paths of the pages a build must hold: one per published piece and dossier.
 * @returns {{ rel: string, path: string }[]}
 */
export function expectedPages(pieces) {
  return pieces
    .filter((p) => LOCALES.includes(p.locale) && p.data?.draft === false)
    .map((p) => ({
      rel: p.rel,
      path: sectionPath(p.collection, p.locale, p.slug),
    }));
}

/**
 * The expected pages that have no index.html in the build directory.
 * @returns {{ rel: string, path: string }[]}
 */
export function missingPages(pieces, dist) {
  return expectedPages(pieces).filter(
    ({ path }) => !existsSync(join(dist, path, "index.html")),
  );
}

function parseArgs(argv) {
  const options = { root: CONTENT_DIR, dist: join(SITE_DIR, "dist") };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--root") options.root = resolve(argv[++i] ?? "");
    else if (argv[i] === "--dist") options.dist = resolve(argv[++i] ?? "");
    else throw new Error(`unknown argument "${argv[i]}"`);
  }
  return options;
}

async function main() {
  const { root, dist } = parseArgs(process.argv.slice(2));
  if (!existsSync(dist)) {
    console.error(
      `${dist}: no build found. Run pnpm --filter @blog/site build first.`,
    );
    process.exit(1);
  }
  const pieces = await loadContent(root);
  const expected = expectedPages(pieces);
  const missing = missingPages(pieces, dist);
  for (const { rel, path } of missing) {
    console.error(`${rel}: published, but ${path} is not in the build`);
  }
  console.log(
    `${expected.length} published page(s) expected, ${missing.length} missing from the build.`,
  );
  if (missing.length) process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
