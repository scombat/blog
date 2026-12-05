// Renders fenced code blocks with Shiki into the "C1" code block validated by Steve:
// a title bar (file name or "Terminal", copy button), line numbers on file blocks,
// highlighted lines, diff lines with separate +/− markers, and a `$` prompt in terminals.
//
// Fence syntax (documented in docs/authoring.md):
//   ```hcl title="infra/main.tf" {3,5-7}   file block, lines 3 and 5 to 7 highlighted
//   ```bash                                 terminal block (shell without a title)
//   ```console                              terminal block; lines starting with "$ " are commands
//   ```diff lang=yaml title="ci.yml"        diff block highlighted as YAML
//   ```bash title="deploy.sh"               file block (a title makes it a file)
//   ```text nonum                           no line numbers
import { createHighlighter } from "shiki";
import { visit } from "unist-util-visit";
import { toString } from "hast-util-to-string";
import {
  darkTheme,
  extraLanguages,
  languageAliases,
  languages,
  lightTheme,
} from "./code-theme.mjs";

const TERMINAL_LANGS = new Set(["console", "terminal", "shell-session"]);
const SHELL_LANGS = new Set(["bash", "sh", "shell", "zsh", "shellscript"]);
const PLAIN_LANGS = new Set(["text", "txt", "plain", "plaintext", ""]);

const LABELS = {
  fr: {
    copy: "Copier",
    copied: "Copié",
    copyAria: "Copier le code",
    terminal: "Terminal",
  },
  en: {
    copy: "Copy",
    copied: "Copied",
    copyAria: "Copy the code",
    terminal: "Terminal",
  },
};

let highlighterPromise;
/** One highlighter per build, shared by every page. */
export function getHighlighter() {
  highlighterPromise ??= createHighlighter({
    themes: [lightTheme, darkTheme],
    langs: [...extraLanguages, ...languages],
  });
  return highlighterPromise;
}

/** Parses `{1,3-5}` into a set of line numbers (1-based). */
export function parseLineRanges(spec) {
  const lines = new Set();
  if (!spec) return lines;
  for (const part of spec.split(",")) {
    const [a, b] = part.trim().split("-").map(Number);
    if (!Number.isInteger(a)) continue;
    const end = Number.isInteger(b) ? b : a;
    for (let n = a; n <= end; n++) lines.add(n);
  }
  return lines;
}

/** Parses the fence meta string: title="…", lang=…, {ranges}, and bare flags. */
export function parseMeta(meta = "") {
  const out = {
    title: undefined,
    lang: undefined,
    highlight: new Set(),
    flags: new Set(),
  };
  const re = /(\w+)="([^"]*)"|(\w+)=(\S+)|\{([\d,\s-]+)\}|(\S+)/g;
  for (const m of meta.matchAll(re)) {
    if (m[1]) out[m[1] === "title" ? "title" : m[1]] = m[2];
    else if (m[3]) out[m[3] === "title" ? "title" : m[3]] = m[4];
    else if (m[5]) out.highlight = parseLineRanges(m[5]);
    else if (m[6]) out.flags.add(m[6]);
  }
  return out;
}

/** Decides the block kind from the fence language and meta. */
export function blockKind(lang, meta) {
  if (TERMINAL_LANGS.has(lang) || meta.flags.has("terminal")) return "term";
  if (SHELL_LANGS.has(lang) && !meta.title) return "term";
  return "file";
}

/** Splits a terminal block into commands (`$ ` prefix) and output lines. */
export function splitTerminal(code) {
  const lines = code.split("\n");
  const hasPrompt = lines.some((l) => l.startsWith("$ "));
  return lines.map((l) =>
    !hasPrompt || l.startsWith("$ ")
      ? { text: hasPrompt ? l.slice(2) : l, cmd: true }
      : { text: l, cmd: false },
  );
}

/** Splits a diff into its lines, with their +/−/context marker removed. */
export function splitDiff(code) {
  return code.split("\n").map((l) => {
    const m = l[0];
    if (m === "+") return { text: l.slice(1), kind: "ins" };
    if (m === "-") return { text: l.slice(1), kind: "del" };
    return { text: m === " " ? l.slice(1) : l, kind: "ctx" };
  });
}

const h = (tagName, properties = {}, children = []) => ({
  type: "element",
  tagName,
  properties,
  children,
});
const text = (value) => ({ type: "text", value });

function copyButton(t) {
  const icon = h(
    "svg",
    {
      viewBox: "0 0 24 24",
      width: 15,
      height: 15,
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 1.8,
      ariaHidden: "true",
    },
    [
      h("rect", { x: 9, y: 9, width: 11, height: 11, rx: 2 }),
      h("path", { d: "M5 15V5a2 2 0 0 1 2-2h10" }),
    ],
  );
  return h(
    "button",
    {
      type: "button",
      className: ["cp"],
      ariaLabel: t.copyAria,
      dataCopy: t.copy,
      dataCopied: t.copied,
    },
    [icon, h("span", {}, [text(t.copy)])],
  );
}

function resolveLang(highlighter, lang) {
  const l = languageAliases[lang] ?? lang;
  if (PLAIN_LANGS.has(l)) return "text";
  if (!highlighter.getLoadedLanguages().includes(l)) {
    throw new Error(
      `Unknown code language "${lang}". Add it to src/markdown/code-theme.mjs (languages or languageAliases).`,
    );
  }
  return l;
}

/** Highlights `code` and returns one array of hast children per line. */
function highlightLines(highlighter, code, lang) {
  const tree = highlighter.codeToHast(code, {
    lang,
    themes: { light: lightTheme.name, dark: darkTheme.name },
    defaultColor: false,
  });
  const codeEl = tree.children[0].children[0];
  return codeEl.children
    .filter((n) => n.type === "element")
    .map((n) => n.children);
}

export function renderCodeBlock(
  highlighter,
  { code, lang: rawLang, meta: rawMeta, locale },
) {
  const t = LABELS[locale] ?? LABELS.fr;
  const meta = parseMeta(rawMeta);
  const fenceLang = (rawLang ?? "").toLowerCase();
  const isDiff = fenceLang === "diff" && meta.lang;
  const kind = blockKind(fenceLang, meta);
  const lang = resolveLang(highlighter, isDiff ? meta.lang : fenceLang);
  const src = code.replace(/\n$/, "");

  let rows;
  if (kind === "term") {
    const parts = splitTerminal(src);
    const hl = highlightLines(
      highlighter,
      parts.map((p) => p.text).join("\n"),
      lang,
    );
    rows = parts.map((p, i) => ({
      classes: p.cmd ? ["cmdl"] : ["o"],
      children: p.cmd ? (hl[i] ?? []) : [text(p.text)],
    }));
  } else if (isDiff) {
    const parts = splitDiff(src);
    const hl = highlightLines(
      highlighter,
      parts.map((p) => p.text).join("\n"),
      lang,
    );
    rows = parts.map((p, i) => ({
      classes: p.kind === "ctx" ? [] : [p.kind],
      children: hl[i] ?? [],
    }));
  } else {
    rows = highlightLines(highlighter, src, lang).map((children) => ({
      classes: [],
      children,
    }));
  }

  const numbered = kind === "file" && !meta.flags.has("nonum");
  const lines = rows.map((r, i) =>
    h(
      "span",
      {
        className: [
          "ln",
          ...r.classes,
          ...(meta.highlight.has(i + 1) ? ["hlt"] : []),
        ],
        ...(numbered ? { dataN: i + 1 } : {}),
      },
      r.children.length ? r.children : [text("")],
    ),
  );

  const classes = ["cb", kind];
  if (isDiff) classes.push("diff");
  if (numbered) classes.push("num");
  const title =
    kind === "term" ? (meta.title ?? t.terminal) : (meta.title ?? lang);
  const header = h("figcaption", { className: ["hd"] }, [
    h("span", { className: ["dots"], ariaHidden: "true" }, [
      h("i"),
      h("i"),
      h("i"),
    ]),
    h("span", { className: ["tt"] }, [text(title)]),
    copyButton(t),
  ]);
  return h("figure", { className: classes, dataLang: lang }, [
    header,
    h("pre", { tabIndex: 0 }, [h("code", {}, lines)]),
  ]);
}

/** Locale of the page being rendered, from its path (`…/en/…` means English). */
export function localeOf(path = "") {
  return /[\\/]en[\\/]/.test(path) ? "en" : "fr";
}

export default function rehypeCode() {
  return async (tree, file) => {
    const highlighter = await getHighlighter();
    const locale = localeOf(file.path ?? file.history?.[0]);
    visit(tree, "element", (node, index, parent) => {
      if (node.tagName !== "pre" || !parent || index === undefined) return;
      const codeEl = node.children.find(
        (c) => c.type === "element" && c.tagName === "code",
      );
      if (!codeEl) return;
      const cls = codeEl.properties?.className ?? [];
      const langClass = cls.find((c) => String(c).startsWith("language-"));
      const lang = langClass
        ? String(langClass).slice("language-".length)
        : "text";
      if (lang === "math" || lang === "mermaid") return;
      const meta = codeEl.data?.meta ?? codeEl.properties?.metastring ?? "";
      parent.children[index] = renderCodeBlock(highlighter, {
        code: toString(codeEl),
        lang,
        meta,
        locale,
      });
    });
  };
}
