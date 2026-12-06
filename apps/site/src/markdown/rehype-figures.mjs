// Images: `![alt](src "caption")` becomes <figure><img><figcaption>caption</figcaption></figure>
// when the image is alone in its paragraph. Images stay frameless with a sober caption.
// Tables are wrapped so that wide tables scroll horizontally instead of breaking the column.
import { visit } from "unist-util-visit";

export default function rehypeFigures() {
  return (tree) => {
    visit(tree, "element", (node, index, parent) => {
      if (!parent || index === undefined) return;
      if (
        node.tagName === "table" &&
        !parent.properties?.className?.includes?.("tw")
      ) {
        parent.children[index] = {
          type: "element",
          tagName: "div",
          properties: { className: ["tw"], tabIndex: 0 },
          children: [node],
        };
        return;
      }
      if (node.tagName === "blockquote") {
        moveCitations(node);
        return;
      }
      if (node.tagName !== "p") return;
      const kids = node.children.filter(
        (c) => !(c.type === "text" && !c.value.trim()),
      );
      if (
        kids.length !== 1 ||
        kids[0].type !== "element" ||
        kids[0].tagName !== "img"
      )
        return;
      const img = kids[0];
      const caption = img.properties.title;
      delete img.properties.title;
      parent.children[index] = {
        type: "element",
        tagName: "figure",
        properties: { className: ["fig"] },
        children: caption
          ? [
              img,
              {
                type: "element",
                tagName: "figcaption",
                properties: {},
                children: [{ type: "text", value: String(caption) }],
              },
            ]
          : [img],
      };
    });
  };
}

/**
 * Quote attribution: a last paragraph starting with "— " becomes a <footer>, so that the
 * quotation marks wrap the quote only.
 *
 *   > Un pipeline est aussi sûr que la moins sûre de ses dépendances.
 *   >
 *   > — Une collègue avisée
 */
function moveCitations(quote) {
  const paras = quote.children.filter(
    (c) => c.type === "element" && c.tagName === "p",
  );
  const last = paras[paras.length - 1];
  const first = last?.children[0];
  if (
    paras.length < 2 ||
    first?.type !== "text" ||
    !/^\s*(—|--)\s/.test(first.value)
  )
    return;
  first.value = first.value.replace(/^\s*(—|--)\s+/, "");
  last.tagName = "footer";
}
