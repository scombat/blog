// Files generated from the glossary: their paths and their expected content.
import { loadGlossary } from "@blog/glossary";
import { stringify } from "yaml";
import { spellingWords, valeRules } from "./glossary-rules.mjs";

export const PACKAGE_DIR = new URL("../", import.meta.url);
export const STYLES_DIR = new URL("vale/styles/", PACKAGE_DIR);
export const WORDS_FILE = new URL("dictionary/glossary-words.txt", PACKAGE_DIR);

const NOTICE =
  "Generated from packages/glossary/data by `pnpm writing:generate`: do not edit.";

/**
 * Every generated file, keyed by its URL.
 * @param {ReturnType<typeof loadGlossary>} [glossary]
 * @returns {Map<string, string>}
 */
export function generatedFiles(glossary = loadGlossary()) {
  const files = new Map();
  for (const [style, rules] of Object.entries(valeRules(glossary))) {
    for (const [name, rule] of Object.entries(rules)) {
      const { description, ...body } = rule;
      const yaml = stringify(body, { lineWidth: 0, sortMapEntries: false });
      files.set(
        new URL(`${style}/${name}.yml`, STYLES_DIR).href,
        `# ${description}\n# ${NOTICE}\n${yaml}`,
      );
    }
  }
  files.set(
    WORDS_FILE.href,
    `# ${NOTICE}\n${spellingWords(glossary).join("\n")}\n`,
  );
  return files;
}
