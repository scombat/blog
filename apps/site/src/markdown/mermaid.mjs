// Mermaid diagrams are rendered to inline SVG at build time (no client JavaScript).
//
// To follow the 3-state theme toggle, the diagram is rendered once with sentinel colours,
// then each sentinel is replaced by a CSS variable defined in src/styles/content.css.
// Key steps use the accent: write `A:::key` in the diagram.
import { visit } from "unist-util-visit";

/** Sentinel colour → CSS variable. Sentinels are unlikely to appear in a real diagram. */
export const MERMAID_SENTINELS = {
  "#010101": "var(--mm-bg)",
  "#020202": "var(--mm-node)",
  "#030303": "var(--mm-border)",
  "#040404": "var(--mm-text)",
  "#050505": "var(--mm-line)",
  "#060606": "var(--mm-cluster)",
  "#070707": "var(--mm-note)",
};

const s = Object.fromEntries(
  Object.entries(MERMAID_SENTINELS).map(([k, v]) => [v, k]),
);

export const mermaidConfig = {
  theme: "base",
  fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  themeVariables: {
    background: s["var(--mm-bg)"],
    mainBkg: s["var(--mm-node)"],
    primaryColor: s["var(--mm-node)"],
    secondaryColor: s["var(--mm-node)"],
    tertiaryColor: s["var(--mm-cluster)"],
    primaryBorderColor: s["var(--mm-border)"],
    secondaryBorderColor: s["var(--mm-border)"],
    tertiaryBorderColor: s["var(--mm-border)"],
    nodeBorder: s["var(--mm-border)"],
    clusterBkg: s["var(--mm-cluster)"],
    clusterBorder: s["var(--mm-border)"],
    primaryTextColor: s["var(--mm-text)"],
    secondaryTextColor: s["var(--mm-text)"],
    tertiaryTextColor: s["var(--mm-text)"],
    textColor: s["var(--mm-text)"],
    titleColor: s["var(--mm-text)"],
    nodeTextColor: s["var(--mm-text)"],
    lineColor: s["var(--mm-line)"],
    defaultLinkColor: s["var(--mm-line)"],
    edgeLabelBackground: s["var(--mm-bg)"],
    noteBkgColor: s["var(--mm-note)"],
    noteBorderColor: s["var(--mm-border)"],
    noteTextColor: s["var(--mm-text)"],
    actorBkg: s["var(--mm-node)"],
    actorBorder: s["var(--mm-border)"],
    actorTextColor: s["var(--mm-text)"],
    actorLineColor: s["var(--mm-line)"],
    signalColor: s["var(--mm-line)"],
    signalTextColor: s["var(--mm-text)"],
    labelBoxBkgColor: s["var(--mm-node)"],
    labelBoxBorderColor: s["var(--mm-border)"],
    labelTextColor: s["var(--mm-text)"],
    loopTextColor: s["var(--mm-text)"],
    sequenceNumberColor: s["var(--mm-bg)"],
  },
};

/** Replaces every sentinel colour (any case) in a string by its CSS variable. */
export function themeSvgText(value) {
  let out = value;
  for (const [hex, cssVar] of Object.entries(MERMAID_SENTINELS)) {
    out = out.replace(new RegExp(hex, "gi"), cssVar);
  }
  return out;
}

/** Rehype plugin, run after rehype-mermaid: themes the SVGs and wraps them in a figure. */
export default function rehypeMermaidTheme() {
  return (tree) => {
    visit(tree, "element", (node, index, parent) => {
      if (
        node.tagName !== "svg" ||
        !String(node.properties.id ?? "").startsWith("mermaid")
      )
        return;
      visit(node, (n) => {
        if (n.type === "text") n.value = themeSvgText(n.value);
        if (n.type === "element") {
          for (const [k, v] of Object.entries(n.properties)) {
            if (typeof v === "string") n.properties[k] = themeSvgText(v);
          }
        }
      });
      node.properties.role = "img";
      if (parent && index !== undefined && parent.tagName !== "figure") {
        parent.children[index] = {
          type: "element",
          tagName: "figure",
          properties: { className: ["diagram"] },
          children: [node],
        };
      }
    });
  };
}
