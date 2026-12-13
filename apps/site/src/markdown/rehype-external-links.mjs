// Links to another site open in a new tab (docs/design.md, "External links"):
// target="_blank", rel="noopener" (the referrer is kept so linked sites see
// where readers come from), a small ↗ after the text and a hidden
// "(nouvel onglet)" for screen readers. Links inside the site, heading anchors
// and footnote links stay in the same tab. Timeline chips already show the URL,
// so they get the new tab and the hidden label but no arrow.
import { visit } from "unist-util-visit";

const SITE_HOSTS = new Set(["stevecombat.fr", "www.stevecombat.fr"]);

const LABELS = { fr: "(nouvel onglet)", en: "(new tab)" };

/** True for an absolute http(s) URL that leaves the site. */
export function isExternal(href) {
  if (typeof href !== "string" || !/^https?:\/\//i.test(href)) return false;
  try {
    return !SITE_HOSTS.has(new URL(href).hostname.toLowerCase());
  } catch {
    return false;
  }
}

const span = (className, value, extra = {}) => ({
  type: "element",
  tagName: "span",
  properties: { className: [className], ...extra },
  children: [{ type: "text", value }],
});

export default function rehypeExternalLinks() {
  return (tree, file) => {
    const label = /[\\/]en[\\/]/.test(file.path ?? "") ? LABELS.en : LABELS.fr;
    visit(tree, "element", (node) => {
      if (node.tagName !== "a" || !isExternal(node.properties?.href)) return;
      node.properties.target = "_blank";
      node.properties.rel = ["noopener"];
      const classes = node.properties.className ?? [];
      const chip = Array.isArray(classes) && classes.includes("tl-link");
      if (!chip) {
        node.children.push(span("ext-arrow", "↗", { ariaHidden: "true" }));
      }
      node.children.push(span("visually-hidden", ` ${label}`));
    });
  };
}
