// Grammar report with a LanguageTool server (packages/writing/languagetool/pom.xml).
// The Markdown source is sent as annotated text: prose is checked, everything else
// (frontmatter, code, URLs, HTML, math) is markup, so that every offset LanguageTool
// returns is an offset in the source file.
import { readFileSync } from "node:fs";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { visit } from "unist-util-visit";

export const DEFAULT_URL = "http://localhost:8081";

/** LanguageTool language of each content language. */
export const LANGUAGES = { fr: "fr", en: "en-US" };

/**
 * Categories left to the other tools: spelling is cspell's job (with the glossary
 * words), typography and style are Vale's (house rules 12 to 16).
 */
export const DISABLED_CATEGORIES = ["TYPOS", "TYPOGRAPHY", "STYLE"];

/**
 * Rules left out because the house style decides otherwise:
 *   FRENCH_WHITESPACE: the source has normal spaces, the site sets the
 *     non-breaking ones at build time;
 *   POINT: headings and table cells have no final period.
 */
export const DISABLED_RULES = ["FRENCH_WHITESPACE", "POINT"];

const parser = unified()
  .use(remarkParse)
  .use(remarkFrontmatter, ["yaml"])
  .use(remarkGfm)
  .use(remarkMath);

/** Blocks whose text is prose. */
const PROSE_PARENTS = new Set([
  "paragraph",
  "heading",
  "tableCell",
  "emphasis",
  "strong",
  "delete",
  "link",
  "linkReference",
]);

/** A callout marker ("[!tip]") is not prose. */
const CALLOUT = /^\[![a-z]+\]/;

/**
 * Splits a Markdown source into LanguageTool annotated text. Concatenating every
 * part gives back the source, character for character.
 * @param {string} source
 * @returns {Array<{ text: string } | { markup: string, interpretAs?: string }>}
 */
export function annotate(source) {
  const ranges = [];
  visit(parser.parse(source), "text", (node, _index, parent) => {
    if (!parent || !PROSE_PARENTS.has(parent.type)) return;
    let start = node.position.start.offset;
    const end = node.position.end.offset;
    const callout = CALLOUT.exec(source.slice(start, end));
    if (callout) start += callout[0].length;
    if (start < end) ranges.push([start, end]);
  });
  ranges.sort((a, b) => a[0] - b[0]);

  const parts = [];
  let cursor = 0;
  const markup = (until) => {
    if (until <= cursor) return;
    const raw = source.slice(cursor, until);
    parts.push({ markup: raw, interpretAs: readAs(raw) });
    cursor = until;
  };
  for (const [start, end] of ranges) {
    if (start < cursor) continue;
    markup(start);
    // Inside a blockquote or a list, the text of a paragraph spans several source
    // lines, each starting with its container's marker ("> "): markers are markup.
    const text = source.slice(start, end);
    for (const line of text.matchAll(/([^\n]*)(\n[ \t]*(?:>[ \t]?)*)?/g)) {
      if (!line[0]) continue;
      if (line[1]) parts.push({ text: line[1] });
      if (line[2]) {
        parts.push({ text: "\n" });
        if (line[2].length > 1)
          parts.push({ markup: line[2].slice(1), interpretAs: "" });
      }
    }
    cursor = end;
  }
  markup(source.length);
  return parts;
}

/**
 * How LanguageTool reads a piece of markup: a blank line keeps two blocks apart
 * ("## Title" and the next paragraph are not one sentence), and so does a table
 * cell separator; inline code and math
 * read as one word ("lancer `pnpm build` ensuite"), emphasis marks and link
 * targets read as nothing.
 */
function readAs(raw) {
  if (/\n[ \t>]*\n/.test(raw) || raw.includes("|")) return "\n\n";
  if (raw.includes("\n")) return "\n";
  if (/[`$]/.test(raw)) return "X";
  return "";
}

/** 1-based line and column of an offset. */
export function position(source, offset) {
  const before = source.slice(0, offset);
  const line = before.split("\n").length;
  return { line, column: offset - before.lastIndexOf("\n") };
}

/**
 * Checks one Markdown file.
 * @param {string} file path of the file
 * @param {"fr" | "en"} language content language
 * @param {{ url?: string, fetch?: typeof fetch }} [options]
 * @returns {Promise<Array<{ line: number, column: number, rule: string, message: string, replacements: string[], excerpt: string }>>}
 */
export async function checkFile(
  file,
  language,
  { url = DEFAULT_URL, fetch: doFetch = fetch } = {},
) {
  const source = readFileSync(file, "utf8");
  const body = new URLSearchParams({
    language: LANGUAGES[language],
    data: JSON.stringify({ annotation: annotate(source) }),
    disabledCategories: DISABLED_CATEGORIES.join(","),
    disabledRules: DISABLED_RULES.join(","),
  });
  const response = await doFetch(`${url}/v2/check`, { method: "POST", body });
  if (!response.ok)
    throw new Error(
      `LanguageTool answered ${response.status}: ${await response.text()}`,
    );
  const { matches } = await response.json();
  return matches.map((match) => ({
    ...position(source, match.offset),
    rule: match.rule.id,
    message: match.message,
    replacements: match.replacements.slice(0, 3).map((r) => r.value),
    excerpt: source.slice(match.offset, match.offset + match.length),
  }));
}

/** Escapes the message of a GitHub Actions workflow command. */
function escapeData(value) {
  return String(value)
    .replace(/%/g, "%25")
    .replace(/\r/g, "%0D")
    .replace(/\n/g, "%0A");
}

/** Escapes a property (file, title) of a GitHub Actions workflow command. */
function escapeProperty(value) {
  return escapeData(value).replace(/:/g, "%3A").replace(/,/g, "%2C");
}

/** One line per finding, for the terminal. */
export function formatText(file, findings) {
  return findings.map((f) => {
    const fix = f.replacements.length ? ` → ${f.replacements.join(" | ")}` : "";
    return `${file}:${f.line}:${f.column}  ${f.message} « ${f.excerpt} »${fix}  (${f.rule})`;
  });
}

/** GitHub Actions annotations, shown on the lines of the PR diff. */
export function formatAnnotations(file, findings) {
  return findings.map(
    (f) =>
      `::notice file=${escapeProperty(file)},line=${f.line},col=${f.column},title=${escapeProperty(`LanguageTool ${f.rule}`)}::${escapeData(`${f.message} « ${f.excerpt} »`)}`,
  );
}

/** Markdown summary of the job. */
export function formatSummary(results) {
  const total = results.reduce((n, r) => n + r.findings.length, 0);
  const lines = [
    "## Grammar report (LanguageTool)",
    "",
    total
      ? `${total} finding(s) in ${results.filter((r) => r.findings.length).length} file(s). This report never blocks the PR.`
      : `No finding in ${results.length} file(s).`,
  ];
  for (const { file, findings } of results) {
    if (!findings.length) continue;
    lines.push(
      "",
      `### ${file}`,
      "",
      "| Line | Text | Message | Suggestions | Rule |",
      "| --- | --- | --- | --- | --- |",
    );
    for (const f of findings) {
      const cell = (value) =>
        String(value).replace(/\|/g, "\\|").replace(/\n/g, " ");
      lines.push(
        `| ${f.line} | ${cell(f.excerpt)} | ${cell(f.message)} | ${cell(f.replacements.join(", "))} | ${f.rule} |`,
      );
    }
  }
  return `${lines.join("\n")}\n`;
}
