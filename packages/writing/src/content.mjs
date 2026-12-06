// The published content checked by the writing tools.
import { existsSync, readdirSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { ROOT } from "./vale.mjs";

export const CONTENT_DIR = join(ROOT, "apps/site/src/content");

/** Language of a content file, from its location (<format>/<fr|en>/<slug>.md). */
export function languageOf(file) {
  const parts = relative(CONTENT_DIR, resolve(ROOT, file)).split(sep);
  return parts.length === 3 && ["fr", "en"].includes(parts[1])
    ? parts[1]
    : undefined;
}

/** True for a Markdown piece of content (LICENSE.md and other files are left out). */
export function isContentFile(file) {
  return /\.mdx?$/.test(file) && languageOf(file) !== undefined;
}

/**
 * Files to check, relative to the repo root: the given files that are content, or
 * every piece of content when none is given.
 * @param {string[]} files paths relative to the repo root (as Lefthook gives them)
 */
export function contentFiles(files) {
  if (files.length)
    return files
      .filter((file) => isContentFile(file))
      .map((file) => relative(ROOT, resolve(ROOT, file)));
  if (!existsSync(CONTENT_DIR)) return [];
  return readdirSync(CONTENT_DIR, { recursive: true })
    .map((path) => relative(ROOT, join(CONTENT_DIR, path)))
    .filter((file) => isContentFile(file))
    .sort();
}
