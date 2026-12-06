// Adds the validated heading anchor to h2 and h3: a link icon in the left margin,
// always visible. A click copies the section URL (see src/scripts/anchors.ts);
// without JavaScript it is a plain link to the section.
import GithubSlugger from "github-slugger";
import { toString } from "hast-util-to-string";
import { visit } from "unist-util-visit";

const LABELS = {
  fr: {
    aria: "Copier le lien vers cette section",
    copied: "Lien copié",
    footnotes: "Notes",
    backref: "Revenir au texte",
  },
  en: {
    aria: "Copy the link to this section",
    copied: "Link copied",
    footnotes: "Notes",
    backref: "Back to the text",
  },
};

const icon = {
  type: "element",
  tagName: "svg",
  properties: {
    viewBox: "0 0 24 24",
    width: 16,
    height: 16,
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    ariaHidden: "true",
  },
  children: [
    {
      type: "element",
      tagName: "path",
      properties: { d: "M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1" },
      children: [],
    },
    {
      type: "element",
      tagName: "path",
      properties: { d: "M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" },
      children: [],
    },
  ],
};

export default function rehypeHeadingAnchors() {
  return (tree, file) => {
    const t = /[\\/]en[\\/]/.test(file.path ?? "") ? LABELS.en : LABELS.fr;
    const slugger = new GithubSlugger();
    visit(tree, "element", (node) => {
      // Footnotes: localized label and back links, and no anchor icon.
      if (node.properties?.id === "footnote-label") {
        node.children = [{ type: "text", value: t.footnotes }];
        return;
      }
      if (
        node.tagName === "a" &&
        node.properties?.dataFootnoteBackref !== undefined
      ) {
        node.properties.ariaLabel = t.backref;
        return;
      }
      if (node.tagName !== "h2" && node.tagName !== "h3") return;
      // ASCII ids: links stay readable once shared ("epingler-par-empreinte").
      const id = slugger.slug(
        toString(node)
          .normalize("NFD")
          .replace(/\p{Diacritic}/gu, ""),
      );
      node.properties.id = id;
      node.properties.className = [...(node.properties.className ?? []), "anc"];
      node.children.unshift({
        type: "element",
        tagName: "a",
        properties: {
          className: ["al"],
          href: `#${id}`,
          ariaLabel: t.aria,
          dataCopied: t.copied,
        },
        children: [structuredClone(icon)],
      });
    });
  };
}
