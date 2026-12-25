// French typography of the prose fields shown outside the Markdown body: titles,
// descriptions, highlights, change notes, planned episodes. The body gets the same
// rules from src/markdown/rehype-french-spacing.mjs; the source keeps normal spaces.
import { frenchSpacing } from "../markdown/rehype-french-spacing.mjs";
import type { Locale } from "../i18n";

const TEXT_FIELDS = ["title", "seoTitle", "description", "highlight"] as const;

/** A copy of the frontmatter data with the French spacing rules applied (French only). */
export function withTypography<T extends object>(data: T, locale: Locale): T {
  if (locale !== "fr") return data;
  const out = { ...data } as Record<string, unknown>;
  for (const key of TEXT_FIELDS) {
    if (typeof out[key] === "string") out[key] = frenchSpacing(out[key]);
  }
  if (Array.isArray(out["changes"])) {
    out["changes"] = out["changes"].map((change: { note: string }) => ({
      ...change,
      note: frenchSpacing(change.note),
    }));
  }
  if (Array.isArray(out["planned"])) {
    out["planned"] = out["planned"].map((title: string) =>
      frenchSpacing(title),
    );
  }
  return out as T;
}
