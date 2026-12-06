// Content model. One folder per format, one sub-folder per language:
//   src/content/<format>/<lang>/<slug>.md(x)
// An English file has its own English slug and names the French piece it
// translates in `translationOf` (docs/authoring.md, "Translating").
// Schemas live in src/schema.ts (shared with the content tools); format contracts
// are described in docs/formats/<format>.md and tested against them.
import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { schemas, type CollectionName } from "./schema";

// Tests and template previews build the site from fixtures instead of the real content.
const base = process.env["CONTENT_DIR"] ?? "./src/content";

const loader = (name: CollectionName) =>
  glob({ base: `${base}/${name}`, pattern: "**/*.{md,mdx}" });

export const collections = {
  articles: defineCollection({
    loader: loader("articles"),
    schema: schemas.articles,
  }),
  labs: defineCollection({ loader: loader("labs"), schema: schemas.labs }),
  notes: defineCollection({ loader: loader("notes"), schema: schemas.notes }),
  dossiers: defineCollection({
    loader: loader("dossiers"),
    schema: schemas.dossiers,
  }),
};
