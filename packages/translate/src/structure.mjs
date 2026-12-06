// What a translation must keep: the structure of a Markdown body, read without
// understanding either language.
import { toString } from "mdast-util-to-string";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { visit } from "unist-util-visit";

const processor = unified().use(remarkParse).use(remarkGfm).use(remarkMath);

/** Markdown tree of a body. MDX components are read as plain HTML/text. */
export const parse = (body) => processor.parse(body);

const CALLOUT = /^\[!([a-z]+)\]/i;

/** Language of a code block; `diff lang=yaml` is a YAML diff. */
export function codeLanguage(node) {
  const lang = (node.lang ?? "").toLowerCase();
  if (lang === "diff") {
    const inner = /(?:^|\s)lang=["']?([\w+-]+)/.exec(node.meta ?? "");
    if (inner) return { lang, inner: inner[1].toLowerCase() };
  }
  return { lang, inner: lang };
}

/**
 * Structure of a body. Lines are lines of the body (1-based); callers add the
 * frontmatter offset.
 */
export function structureOf(body) {
  const tree = parse(body);
  const s = {
    headings: [],
    code: [],
    images: [],
    callouts: [],
    footnotes: 0,
    tables: 0,
    math: 0,
    links: [],
    inlineCode: [],
    paragraphs: 0,
    prose: [],
  };
  const line = (node) => node.position?.start.line ?? 1;
  visit(tree, (node, _index, parent) => {
    switch (node.type) {
      case "heading":
        s.headings.push({ depth: node.depth, line: line(node) });
        break;
      case "code":
        s.code.push({
          ...codeLanguage(node),
          meta: node.meta ?? "",
          value: node.value,
          line: line(node),
        });
        return "skip";
      case "math":
        s.math++;
        return "skip";
      case "inlineMath":
        return "skip";
      case "image":
        s.images.push({ url: node.url, line: line(node) });
        break;
      case "link":
      case "definition":
        if (node.url) s.links.push({ url: node.url, line: line(node) });
        break;
      case "html":
        for (const m of node.value.matchAll(
          /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/g,
        )) {
          s.images.push({ url: m[1], line: line(node) });
        }
        for (const m of node.value.matchAll(
          /<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/g,
        )) {
          s.links.push({ url: m[1], line: line(node) });
        }
        return "skip";
      case "blockquote": {
        const first = node.children[0];
        const m = first?.type === "paragraph" && CALLOUT.exec(toString(first));
        if (m) s.callouts.push({ type: m[1].toLowerCase(), line: line(node) });
        break;
      }
      case "footnoteDefinition":
        s.footnotes++;
        break;
      case "table":
        s.tables++;
        break;
      case "paragraph":
        if (parent?.type === "root") s.paragraphs++;
        break;
      case "inlineCode":
        s.inlineCode.push(node.value);
        break;
      case "text":
        s.prose.push(node.value);
        break;
      default:
        break;
    }
    return undefined;
  });
  s.prose = s.prose.join(" ");
  return s;
}

// Comment syntaxes, by language. A code block may differ between the two versions
// only in its comments.
const HASH = new Set(
  "bash sh shell zsh fish console shellsession yaml yml toml python py ruby rb dockerfile docker hcl terraform tf make makefile ini conf cfg nginx r perl pl powershell ps1 properties env dotenv gitignore elixir ex nix".split(
    " ",
  ),
);
const SLASH = new Set(
  "js javascript mjs cjs jsx ts typescript tsx jsonc json5 go rust rs c h cpp cc hpp cs csharp java kotlin kt swift scala css scss less php dart groovy gradle proto protobuf hcl terraform tf zig".split(
    " ",
  ),
);
const DASH = new Set("sql lua haskell hs elm ada".split(" "));
const MARKUP = new Set("html xml svg md markdown mdx astro vue".split(" "));

/** Languages whose blocks are prose in disguise: only their count is compared. */
export const TRANSLATED_BLOCKS = new Set(["mermaid", "math", "latex", "tex"]);

/**
 * A code block without its comments, for comparison. Comments are removed only where
 * they start a line or follow a space, so that `#` in a URL or `//` in a string
 * survive. Diff markers (+, -, space) stay in place.
 */
export function stripComments(value, lang, inner = lang) {
  let text = value.replace(/\r\n?/g, "\n");
  const isDiff = lang === "diff";
  if (SLASH.has(inner)) text = text.replace(/\/\*[\s\S]*?\*\//g, "");
  if (MARKUP.has(inner)) text = text.replace(/<!--[\s\S]*?-->/g, "");
  const markers = [];
  if (HASH.has(inner)) markers.push("#");
  if (SLASH.has(inner)) markers.push("//");
  if (DASH.has(inner)) markers.push("--");
  return text
    .split("\n")
    .map((raw) => {
      let prefix = "";
      let line = raw;
      if (isDiff && /^[+\- ]/.test(line)) {
        prefix = line[0];
        line = line.slice(1);
      }
      for (const marker of markers) {
        const escaped = marker.replace(/[/]/g, "\\/");
        const re = new RegExp(`(^|\\s)${escaped}(?!!).*$`);
        // A shebang is code, not a comment.
        if (marker === "#" && /^#!/.test(line)) continue;
        line = line.replace(re, "$1");
      }
      line = line.replace(/\s+$/, "");
      // A line left empty (a comment line) is dropped: one comment may take more
      // lines in one language than in the other.
      return line.trim() === "" ? undefined : prefix + line;
    })
    .filter((l) => l !== undefined)
    .join("\n");
}
