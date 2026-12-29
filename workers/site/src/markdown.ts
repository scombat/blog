// Content negotiation: a page asked with `Accept: text/markdown` is answered
// with the Markdown version generated next to it at build time (index.md).

interface MediaRange {
  type: string;
  q: number;
}

function parseAccept(accept: string): MediaRange[] {
  return accept
    .split(",")
    .map((part) => {
      const [type = "", ...params] = part.trim().toLowerCase().split(";");
      const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      const value = q ? Number.parseFloat(q.slice(2)) : 1;
      return { type: type.trim(), q: Number.isFinite(value) ? value : 0 };
    })
    .filter((range) => range.type !== "");
}

function quality(ranges: MediaRange[], type: string): number {
  const [major] = type.split("/");
  const exact = ranges.find((r) => r.type === type);
  if (exact) return exact.q;
  const partial = ranges.find((r) => r.type === `${major}/*`);
  if (partial) return partial.q;
  return ranges.find((r) => r.type === "*/*")?.q ?? 0;
}

/**
 * True when the client explicitly asks for Markdown and ranks it above HTML.
 * Wildcards alone never select Markdown: browsers send `*\/*`.
 */
export function prefersMarkdown(accept: string | null): boolean {
  if (!accept) return false;
  const ranges = parseAccept(accept);
  const markdown = ranges.find((r) => r.type === "text/markdown")?.q ?? 0;
  return markdown > 0 && markdown > quality(ranges, "text/html");
}

/** Path of the Markdown version of a page, or null if the path is not a page. */
export function markdownPath(pathname: string): string | null {
  return pathname.endsWith("/") ? `${pathname}index.md` : null;
}

/**
 * Path of the page a Markdown file is the version of, or null. The file is also
 * reachable at its own address: its response names the page as the canonical one.
 */
export function pageOfMarkdown(pathname: string): string | null {
  return pathname.endsWith("/index.md")
    ? pathname.slice(0, -"index.md".length)
    : null;
}

export const MARKDOWN_TYPE = "text/markdown; charset=utf-8";
