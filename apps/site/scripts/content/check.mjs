#!/usr/bin/env node
// pnpm check:content [files...] — the single content check, run by the Claude hooks,
// the pre-commit hook and CI (through `pnpm --filter @blog/site lint`).
//
// Errors (exit code 1):
//   - file location (<format>/<fr|en>/<kebab-slug>.md), YAML frontmatter, schema
//     (the same schemas as the build: src/schema.ts);
//   - images and <img> without alt text, code fences without a language,
//     Mermaid diagrams without accTitle;
//   - internal links of the sources: unknown page or asset, missing anchor, link to a
//     draft from a published piece, unknown dossier or `related` slug;
//   - a `TODO(steve)` placeholder left in a published piece.
// Warnings (never fail): heading structure (the title is the page's h1, so the body
// starts at ##, no skipped level, no final period), internal link without its
// trailing slash.
// What a translation must keep from its French version (dossier, episode, structure)
// is checked by pnpm translate:check (scripts/translate/).
//
// Usage:
//   pnpm check:content                 every piece of the real content
//   pnpm check:content <file>...       only these files (links still resolve
//                                      against all the content)
//   node scripts/content/check.mjs --root <content dir> [files...]
import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import GithubSlugger from "github-slugger";
import { toString } from "mdast-util-to-string";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { visit } from "unist-util-visit";
import { sectionPath } from "../../src/i18n.ts";
import {
  CONTENT_DIR,
  LOCALES,
  SITE_DIR,
  loadContent,
  splitFrontmatter,
  userPath,
} from "./lib.mjs";

/** Line-based checks of one Markdown source. Line numbers are file lines. */
export function checkMarkdown(source) {
  const problems = [];
  const { body, bodyLine } = splitFrontmatter(source);
  let inFence = false;
  let mermaid = undefined;
  body.split("\n").forEach((line, i) => {
    const n = i + bodyLine;
    const fence = /^\s*(```+|~~~+)(.*)$/.exec(line);
    if (fence) {
      const info = (fence[2] ?? "").trim();
      if (!inFence && !info) {
        problems.push(
          `line ${n}: code fence without a language (use \`\`\`text for plain text)`,
        );
      }
      if (!inFence && info.split(/\s/)[0] === "mermaid")
        mermaid = { line: n, title: false };
      if (inFence && mermaid) {
        if (!mermaid.title)
          problems.push(
            `line ${mermaid.line}: Mermaid diagram without accTitle`,
          );
        mermaid = undefined;
      }
      inFence = !inFence;
      return;
    }
    if (inFence) {
      if (mermaid && /^\s*accTitle\s*:/.test(line)) mermaid.title = true;
      return;
    }
    for (const m of line.matchAll(/!\[([^\]]*)\]\(/g)) {
      if (!(m[1] ?? "").trim())
        problems.push(`line ${n}: image without alt text`);
    }
    for (const m of line.matchAll(/<img\b[^>]*>/g)) {
      if (!/\balt=["'][^"']+["']/.test(m[0]))
        problems.push(`line ${n}: <img> without alt text`);
    }
  });
  return problems;
}

const processor = unified().use(remarkParse).use(remarkGfm).use(remarkMath);

/** Markdown tree of a body. MDX components are read as plain HTML/text. */
export function parseBody(body) {
  return processor.parse(body);
}

/**
 * Anchor ids of a body, computed like src/markdown/rehype-heading-anchors.mjs:
 * h2 and h3 only, accents removed, GitHub slugs.
 */
export function headingIds(tree) {
  const slugger = new GithubSlugger();
  const ids = new Set();
  visit(tree, "heading", (node) => {
    if (node.depth !== 2 && node.depth !== 3) return;
    ids.add(
      slugger.slug(
        toString(node)
          .normalize("NFD")
          .replace(/\p{Diacritic}/gu, ""),
      ),
    );
  });
  return ids;
}

/**
 * Heading structure, as warnings: the page title is the h1, so the body starts at
 * ##; no skipped level; no final period.
 */
export function checkHeadings(tree, bodyLine = 1) {
  const warnings = [];
  let previous = 1;
  visit(tree, "heading", (node) => {
    const line = (node.position?.start.line ?? 1) + bodyLine - 1;
    const text = toString(node).trim();
    if (node.depth === 1) {
      warnings.push(
        `line ${line}: level-1 heading in the body (the title is already the page's h1: use ##)`,
      );
    } else if (node.depth > previous + 1) {
      warnings.push(
        `line ${line}: heading level skipped (h${previous} then h${node.depth})`,
      );
    }
    if (/[^.]\.$/.test(text) || text === ".") {
      warnings.push(`line ${line}: heading ends with a period`);
    }
    previous = node.depth;
  });
  return warnings;
}

/** Every link target of a body, with its line: Markdown links, images, HTML attributes. */
export function linkTargets(tree, bodyLine = 1) {
  const out = [];
  const line = (node) => (node.position?.start.line ?? 1) + bodyLine - 1;
  visit(tree, (node) => {
    if (
      (node.type === "link" ||
        node.type === "image" ||
        node.type === "definition") &&
      node.url
    ) {
      out.push({ url: node.url, line: line(node) });
    } else if (node.type === "html") {
      for (const m of node.value.matchAll(
        /\b(?:href|src)\s*=\s*["']([^"']+)["']/g,
      )) {
        out.push({ url: m[1], line: line(node) });
      }
    }
  });
  return out;
}

/** Public paths of the static pages of src/pages (dynamic routes come from the content). */
export function staticRoutes(pagesDir = join(SITE_DIR, "src", "pages")) {
  const routes = new Set();
  const visitDir = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) {
        if (!name.includes("[")) visitDir(p);
        continue;
      }
      if (name.includes("[")) continue;
      const rel = relative(pagesDir, p).split(sep).join("/");
      const page = /^(.*?)\.(astro|md|mdx)$/.exec(rel);
      if (page) {
        const route = (page[1] ?? "").replace(/(^|\/)index$/, "");
        routes.add(route ? `/${route}/` : "/");
      } else {
        // Endpoints: rss.xml.ts → /rss.xml
        const endpoint = /^(.*)\.(ts|js|mjs)$/.exec(rel);
        if (endpoint) routes.add(`/${endpoint[1]}`);
      }
    }
  };
  visitDir(pagesDir);
  return routes;
}

/** Files served as-is from public/, as public paths. */
function publicFiles(dir = join(SITE_DIR, "public")) {
  const out = new Set();
  const visitDir = (d) => {
    if (!existsSync(d)) return;
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) visitDir(p);
      else out.add(`/${relative(dir, p).split(sep).join("/")}`);
    }
  };
  visitDir(dir);
  return out;
}

/**
 * Every public path the site builds from this content, mapped to the piece it
 * shows (or null for pages that are not a piece of content).
 */
export function buildRoutes(pieces, statics = staticRoutes()) {
  const routes = new Map();
  for (const r of statics) routes.set(r, null);
  for (const r of publicFiles()) routes.set(r, null);
  for (const p of pieces) {
    if (!LOCALES.includes(p.locale) || !p.raw) continue;
    let path;
    try {
      path = sectionPath(p.collection, p.locale, p.slug);
    } catch {
      continue;
    }
    routes.set(path, p);
    for (const tag of Array.isArray(p.raw.tags) ? p.raw.tags : []) {
      const tagPath = sectionPath("tags", p.locale, String(tag));
      routes.set(tagPath, null);
      routes.set(`${tagPath}rss.xml`, null);
    }
  }
  return routes;
}

const isDraft = (piece) => (piece.data ?? piece.raw)?.draft !== false;

/** Problems of the internal links of one piece. */
export function checkLinks(piece, tree, routes, idsOf) {
  const errors = [];
  const warnings = [];
  const published = !isDraft(piece);
  for (const { url, line } of linkTargets(tree, piece.bodyLine)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith("//")) continue;
    const [pathAndQuery, hash] = url.split("#", 2);
    const path = (pathAndQuery ?? "").split("?")[0] ?? "";
    if (path === "") {
      // In-page anchor.
      if (hash && !/^(user-content-)?fn/.test(hash)) {
        if (!idsOf(piece).has(decodeURIComponent(hash))) {
          errors.push(`line ${line}: no heading with the anchor #${hash}`);
        }
      }
      continue;
    }
    if (!path.startsWith("/")) {
      // Relative: a file next to the piece (image, download).
      const target = resolve(dirname(piece.file), decodeURIComponent(path));
      if (/\.mdx?$/.test(path)) {
        errors.push(
          `line ${line}: link to a source file "${path}": use the page path (for example /articles/<slug>/)`,
        );
      } else if (!existsSync(target)) {
        errors.push(`line ${line}: file not found: ${path}`);
      }
      continue;
    }
    const last = path.split("/").pop() ?? "";
    let key = path;
    if (!path.endsWith("/") && !last.includes(".")) {
      warnings.push(
        `line ${line}: internal link without its trailing slash: ${path}/`,
      );
      key = `${path}/`;
    }
    if (!routes.has(key)) {
      errors.push(`line ${line}: broken internal link: ${url}`);
      continue;
    }
    const target = routes.get(key);
    if (!target) continue;
    if (published && isDraft(target)) {
      errors.push(
        `line ${line}: link to a draft (${target.rel}): it is not on the site yet`,
      );
    }
    if (hash && !idsOf(target).has(decodeURIComponent(hash))) {
      errors.push(`line ${line}: no heading with the anchor ${url}`);
    }
  }
  return { errors, warnings };
}

/** Errors and warnings for the given pieces, resolved against all `pieces`. */
export function checkPieces(pieces, targets = pieces, statics = undefined) {
  const routes = buildRoutes(pieces, statics);
  const trees = new Map();
  const treeOf = (p) => {
    if (!trees.has(p)) trees.set(p, parseBody(p.body));
    return trees.get(p);
  };
  const ids = new Map();
  const idsOf = (p) => {
    if (!ids.has(p)) ids.set(p, headingIds(treeOf(p)));
    return ids.get(p);
  };
  const find = (collection, locale, slug) =>
    pieces.find(
      (p) =>
        p.collection === collection && p.locale === locale && p.slug === slug,
    );

  const results = [];
  for (const piece of targets) {
    const errors = [...piece.problems, ...checkMarkdown(piece.source)];
    const warnings = [];
    if (piece.raw && LOCALES.includes(piece.locale)) {
      const tree = treeOf(piece);
      warnings.push(...checkHeadings(tree, piece.bodyLine));
      const links = checkLinks(piece, tree, routes, idsOf);
      errors.push(...links.errors);
      warnings.push(...links.warnings);

      const data = piece.raw;
      if (typeof data.dossier === "string") {
        const dossier = find("dossiers", piece.locale, data.dossier);
        if (!dossier) {
          errors.push(
            `dossier "${data.dossier}" not found (dossiers/${piece.locale}/${data.dossier}.md)`,
          );
        } else if (!isDraft(piece) && isDraft(dossier)) {
          errors.push(
            `dossier "${data.dossier}" is a draft: a published piece needs a published dossier`,
          );
        }
      }
      for (const slug of Array.isArray(data.related) ? data.related : []) {
        const match = pieces.find(
          (p) =>
            p.locale === piece.locale &&
            p.slug === slug &&
            p.collection !== "dossiers",
        );
        if (!match)
          errors.push(`related: "${slug}" not found in ${piece.locale}`);
      }
      if (!isDraft(piece) && piece.source.includes("TODO(steve)")) {
        errors.push("TODO(steve) placeholder left in a published piece");
      }
    }
    results.push({ piece, errors, warnings });
  }
  return results;
}

function parseArgs(argv) {
  const roots = [];
  const files = [];
  for (let i = 0; i < argv.length; i++) {
    // Roots are relative to the working directory (package scripts); files are
    // relative to where the user typed the command.
    if (argv[i] === "--root") roots.push(resolve(argv[++i] ?? ""));
    else files.push(userPath(argv[i]));
  }
  return { roots: roots.length ? roots : [CONTENT_DIR], files };
}

async function main() {
  const { roots, files } = parseArgs(process.argv.slice(2));
  let errors = 0;
  let warnings = 0;
  let checked = 0;
  const display = (file) =>
    relative(process.env["INIT_CWD"] ?? process.cwd(), file);
  const claimed = new Set();
  for (const root of roots) {
    const pieces = await loadContent(root);
    let targets = pieces;
    if (files.length) {
      targets = pieces.filter((p) => files.includes(p.file));
      for (const p of targets) claimed.add(p.file);
    }
    for (const { piece, errors: e, warnings: w } of checkPieces(
      pieces,
      targets,
    )) {
      checked++;
      for (const m of e) console.error(`${display(piece.file)}: error: ${m}`);
      for (const m of w) console.warn(`${display(piece.file)}: warning: ${m}`);
      errors += e.length;
      warnings += w.length;
    }
  }
  for (const f of files) {
    if (claimed.has(f)) continue;
    if (!existsSync(f)) {
      // A deleted content file staged in a commit: nothing to check. Anything else
      // is a mistyped name: say so, a check never passes because it checked nothing.
      if (/\.mdx?$/.test(f) && roots.some((r) => f.startsWith(r + sep)))
        continue;
      console.error(
        `${display(f)}: error: no such file (check:content takes content files)`,
      );
      errors++;
      continue;
    }
    if (/\.mdx?$/.test(f) && roots.some((r) => f.startsWith(r + sep))) {
      // Under a root but not shaped like a piece (e.g. src/content/LICENSE.md).
      continue;
    }
    console.error(
      `${display(f)}: error: not a piece of content under ${roots.map(display).join(", ")}`,
    );
    errors++;
  }
  const summary = `${checked} piece(s) checked: ${errors} error(s), ${warnings} warning(s).`;
  if (errors) {
    console.error(`\n${summary}`);
    process.exit(1);
  }
  console.log(summary);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
