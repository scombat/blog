// French typography: the non-breaking spaces are set at build time, so that the
// source keeps normal spaces (docs/authoring.md, house style rule 13).
//   - before ; ! ?   a space becomes a narrow no-break space (U+202F);
//   - before :       a space becomes a no-break space (U+00A0);
//   - inside « »     the space becomes a no-break space, added when missing.
// Only French pages, and never inside code, math, keyboard keys or SVG.
import { localeOf } from "./rehype-code.mjs";

export const NNBSP = " ";
export const NBSP = " ";

/** Elements whose text is not prose. */
const SKIPPED = new Set([
  "code",
  "pre",
  "kbd",
  "samp",
  "script",
  "style",
  "svg",
  "math",
]);

/** Applies the French spacing rules to a piece of text. */
export function frenchSpacing(text) {
  return text
    .replace(/[   ]+(?=[;!?])/g, NNBSP)
    .replace(/[   ]+(?=:)/g, NBSP)
    .replace(/«[   ]*/g, `«${NBSP}`)
    .replace(/[   ]*»/g, `${NBSP}»`);
}

/** True for an element whose text is not prose. */
function isSkipped(node) {
  if (node.type !== "element") return false;
  if (SKIPPED.has(node.tagName)) return true;
  const classes = [].concat(node.properties?.className ?? []).map(String);
  return classes.some((c) => /^(?:katex|math)/.test(c));
}

function walk(node) {
  if (node.type === "text") node.value = frenchSpacing(node.value);
  else if (!isSkipped(node)) node.children?.forEach(walk);
}

export default function rehypeFrenchSpacing() {
  return (tree, file) => {
    if (localeOf(file.path ?? file.history?.[0]) !== "fr") return;
    walk(tree);
  };
}
