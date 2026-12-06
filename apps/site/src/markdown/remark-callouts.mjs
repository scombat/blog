// Turns Obsidian / GitHub style callouts into the "A1" callout validated by Steve.
//
//   > [!tip] Optional custom title
//   > Body, any Markdown.
//
// Types: note, tip, warning, danger (plus common aliases). The same syntax works in
// Obsidian and on GitHub, so a draft reads correctly everywhere.
import { visit } from "unist-util-visit";

export const CALLOUT_TYPES = {
  note: { icon: "i", fr: "Note", en: "Note" },
  tip: { icon: "✓", fr: "Astuce", en: "Tip" },
  warning: { icon: "!", fr: "Attention", en: "Warning" },
  danger: { icon: "×", fr: "Danger", en: "Danger" },
};

const ALIASES = {
  info: "note",
  important: "note",
  abstract: "note",
  hint: "tip",
  success: "tip",
  caution: "warning",
  attention: "warning",
  error: "danger",
  failure: "danger",
  bug: "danger",
};

const MARKER = /^\[!(\w+)\][+-]?[ \t]*(.*)$/;

/** Returns `{ type, title }` when the first line of a blockquote is a callout marker. */
export function parseCalloutMarker(line) {
  const m = MARKER.exec(line);
  if (!m) return undefined;
  const raw = m[1].toLowerCase();
  const type = CALLOUT_TYPES[raw] ? raw : ALIASES[raw];
  if (!type)
    throw new Error(
      `Unknown callout type "[!${m[1]}]". Use note, tip, warning or danger.`,
    );
  return { type, title: m[2].trim() || undefined };
}

const localeOf = (path = "") => (/[\\/]en[\\/]/.test(path) ? "en" : "fr");

export default function remarkCallouts() {
  return (tree, file) => {
    const locale = localeOf(file.path ?? file.history?.[0]);
    visit(tree, "blockquote", (node) => {
      const first = node.children[0];
      if (first?.type !== "paragraph") return;
      const head = first.children[0];
      if (head?.type !== "text") return;
      const [firstLine, ...rest] = head.value.split("\n");
      const marker = parseCalloutMarker(firstLine);
      if (!marker) return;

      // Remove the marker line from the first paragraph.
      head.value = rest.join("\n");
      if (!head.value) first.children.shift();
      if (first.children[0]?.type === "break") first.children.shift();
      if (first.children.length === 0) node.children.shift();

      const def = CALLOUT_TYPES[marker.type];
      const label = marker.title ?? def[locale];
      node.data = {
        hName: "aside",
        hProperties: {
          className: ["co", marker.type],
          role: "note",
          ariaLabel: label,
        },
      };
      node.children.unshift({
        type: "paragraph",
        data: { hProperties: { className: ["ct"] } },
        children: [
          {
            type: "emphasis",
            data: {
              hName: "span",
              hProperties: { className: ["ic"], ariaHidden: "true" },
            },
            children: [{ type: "text", value: def.icon }],
          },
          {
            type: "strong",
            data: { hName: "span", hProperties: { className: ["lbl"] } },
            children: [{ type: "text", value: label }],
          },
        ],
      });
    });
  };
}
