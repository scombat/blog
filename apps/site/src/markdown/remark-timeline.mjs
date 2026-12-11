// Turns a `[!timeline]` quote into the "git log" timeline (docs/design.md, "Timeline").
//
//   > [!timeline] git log --reverse vllm
//   > - juin 2023 · Naissance de vLLM (UC Berkeley)
//   >   Lancement public par le Sky Computing Lab de l'UC Berkeley.
//   >   [blog](https://vllm.ai/blog/2023-06-20-vllm)
//   > - `o` juil. 2024 · Linux Foundation
//   >   Le projet rejoint la fondation.
//
// Each list item: a first line `date · title (optional ref)`, then any lines of text, then an
// optional last line made only of links (one chip per link). A leading `o` in inline code marks
// a secondary milestone (grey `o` instead of the violet `*`). The text stays Markdown, so the
// writing checks read it. Runs before remark-callouts, which would reject the marker.
import { visit } from "unist-util-visit";

const MARKER = /^\[!timeline\][ \t]*(.*)$/i;
const SEP = " · ";
const LABEL = { fr: "Frise chronologique", en: "Timeline" };

const localeOf = (path = "") => (/[\\/]en[\\/]/.test(path) ? "en" : "fr");

const el = (hName, className, children, extra = {}) => ({
  // Not "paragraph": a tight list item would unwrap it and drop its tag.
  type: "emphasis",
  data: { hName, hProperties: { className: [className], ...extra } },
  children,
});
const text = (value) => ({ type: "text", value });

/** Splits phrasing content into lines, on soft line breaks and hard breaks. */
export function splitLines(children) {
  const lines = /** @type {any[][]} */ ([[]]);
  for (const node of children) {
    if (node.type === "break") {
      lines.push([]);
      continue;
    }
    if (node.type !== "text") {
      lines.at(-1).push(node);
      continue;
    }
    node.value.split("\n").forEach((part, i) => {
      if (i > 0) lines.push([]);
      if (part) lines.at(-1).push(text(part));
    });
  }
  return lines.filter((line) => line.length > 0);
}

/** Parses `juin 2023 · Naissance de vLLM (UC Berkeley)`. */
export function parseHead(value) {
  const at = value.indexOf(SEP);
  if (at < 1)
    throw new Error(`Timeline item "${value}" must start with "date · title".`);
  const date = value.slice(0, at).trim();
  let title = value.slice(at + SEP.length).trim();
  let ref;
  const m = /^(.*\S)\s+(\([^()]+\))$/.exec(title);
  if (m) [, title, ref] = m;
  if (!title) throw new Error(`Timeline item "${value}" has no title.`);
  return { date, title, ref };
}

const isLinksLine = (line) =>
  line.some((n) => n.type === "link") &&
  line.every(
    (n) => n.type === "link" || (n.type === "text" && !n.value.trim()),
  );

/** Shows a URL without its scheme, `www.` or trailing slash. */
export function displayUrl(url) {
  return url
    .replace(/^[a-z]+:\/\//i, "")
    .replace(/^www\./, "")
    .replace(/\/$/, "");
}

function item(listItem) {
  const para = listItem.children[0];
  if (para?.type !== "paragraph")
    throw new Error("A timeline item must start with a line of text.");
  const lines = splitLines(para.children);
  const head = lines.shift();
  let minor = false;
  if (head[0]?.type === "inlineCode") {
    if (head[0].value !== "o")
      throw new Error(
        `Unknown timeline marker \`${head[0].value}\`. Use \`o\` or nothing.`,
      );
    minor = true;
    head.shift();
  }
  const headText = head
    .map((n) => (n.type === "text" ? n.value : undefined))
    .join("");
  if (head.some((n) => n.type !== "text"))
    throw new Error(
      `Timeline item "${headText}": the first line is plain text.`,
    );
  const { date, title, ref } = parseHead(headText.trim());
  const links =
    lines.length > 0 && isLinksLine(lines.at(-1)) ? lines.pop() : [];

  const main = [
    el("p", "tl-title", [
      text(title),
      ...(ref ? [text(" "), el("span", "tl-ref", [text(ref)])] : []),
    ]),
    ...lines.map((line) => el("p", "tl-text", line)),
  ];
  const anchors = links.filter((n) => n.type === "link");
  if (anchors.length > 0) {
    main.push(
      el(
        "p",
        "tl-links",
        anchors.map((a) => ({
          ...a,
          data: { hProperties: { className: ["tl-link"] } },
          children: [
            el("span", "tl-chip", a.children),
            el("span", "tl-url", [text(displayUrl(a.url))]),
          ],
        })),
      ),
    );
  }
  return {
    type: "listItem",
    data: {
      hProperties: { className: minor ? ["tl-item", "minor"] : ["tl-item"] },
    },
    children: [
      el("span", "tl-date", [text(date)]),
      el("span", "tl-g", [text(minor ? "o" : "*")], { ariaHidden: "true" }),
      el("div", "tl-main", main),
    ],
  };
}

/**
 * The marker line as written in the source. Astro's smartypants runs before this plugin and
 * turns the `--` of a command into a dash: the command is read from the source instead.
 */
function rawLine(file, node) {
  const start = node.position?.start.offset;
  if (start === undefined || typeof file.value !== "string") return undefined;
  const end = file.value.indexOf("\n", start);
  return file.value.slice(start, end === -1 ? undefined : end);
}

export default function remarkTimeline() {
  return (tree, file) => {
    const locale = localeOf(file.path ?? file.history?.[0]);
    visit(tree, "blockquote", (node) => {
      const first = node.children[0];
      const head = first?.type === "paragraph" ? first.children[0] : undefined;
      if (head?.type !== "text") return;
      const m = MARKER.exec(head.value.split("\n")[0]);
      if (!m) return;
      const command =
        rawLine(file, head)?.match(MARKER)?.[1].trim() ?? m[1].trim();
      const list = node.children.find((n) => n.type === "list");
      if (!list) throw new Error("A [!timeline] needs a list of milestones.");

      node.data = {
        hName: "figure",
        hProperties: {
          className: ["tl"],
          role: "group",
          ariaLabel: command || LABEL[locale],
        },
      };
      node.children = [
        el("div", "tl-bar", [
          el(
            "span",
            "tl-dots",
            [1, 2, 3].map(() => el("i", "tl-dot", [])),
            {
              ariaHidden: "true",
            },
          ),
          text("Terminal"),
        ]),
        el("div", "tl-body", [
          ...(command
            ? [
                el("p", "tl-cmd", [
                  el("span", "tl-prompt", [text("$ ")], { ariaHidden: "true" }),
                  // Inline code: the typography plugins leave it alone (`--` stays `--`).
                  { type: "inlineCode", value: command },
                ]),
              ]
            : []),
          {
            type: "list",
            ordered: true,
            spread: false,
            data: { hProperties: { className: ["tl-list"] } },
            children: list.children.map(item),
          },
        ]),
      ];
    });
  };
}
