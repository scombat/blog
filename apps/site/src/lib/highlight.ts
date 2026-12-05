// Splits a title around the words to highlight (frontmatter `highlight`).
// No `highlight` field means no highlight: the whole title is `before`.

export type TitleParts = { before: string; mark?: string; after: string };

export function splitHighlight(title: string, highlight?: string): TitleParts {
  if (!highlight) return { before: title, after: "" };
  const i = title.indexOf(highlight);
  if (i < 0)
    throw new Error(
      `highlight "${highlight}" is not part of the title "${title}"`,
    );
  return {
    before: title.slice(0, i),
    mark: highlight,
    after: title.slice(i + highlight.length),
  };
}
