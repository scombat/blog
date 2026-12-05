// Content model. One folder per format, one sub-folder per language:
//   src/content/<format>/<lang>/<slug>.md(x)
// The French and English versions of a piece share the same slug.
// Format contracts are described in docs/formats/<format>.md.
import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

// Tests and template previews build the site from fixtures instead of the real content.
const base = process.env["CONTENT_DIR"] ?? "./src/content";

const change = z.object({
  date: z.coerce.date(),
  note: z.string().min(1),
});

/** Fields shared by every published format. */
const entry = z
  .object({
    title: z.string().min(1),
    description: z.string().min(1),
    date: z.coerce.date(),
    /** Set by the "update" flow; shown as "mis à jour le". */
    updated: z.coerce.date().optional(),
    /** Short notes shown in the "Ce qui a changé" disclosure. */
    changes: z.array(change).default([]),
    tags: z
      .array(
        z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "tags are kebab-case"),
      )
      .default([]),
    /** Slug of the dossier this piece belongs to, and its position in it. */
    dossier: z.string().optional(),
    episode: z.number().int().positive().optional(),
    /** Words of the title to highlight. No field, no highlight. */
    highlight: z.string().optional(),
    /** Pins the piece in the home page "À la une" card. */
    featured: z.boolean().default(false),
    /** Explicit "Voir aussi" list (slugs, any format). Falls back to shared tags. */
    related: z.array(z.string()).default([]),
    /** Never set to false automatically: Steve decides. */
    draft: z.boolean().default(true),
  })
  .refine((d) => !d.highlight || d.title.includes(d.highlight), {
    message: "highlight must be a part of the title",
    path: ["highlight"],
  })
  .refine((d) => (d.dossier === undefined) === (d.episode === undefined), {
    message: "dossier and episode go together",
    path: ["episode"],
  });

const loader = (dir: string) =>
  glob({ base: `${base}/${dir}`, pattern: "**/*.{md,mdx}" });

const articles = defineCollection({
  loader: loader("articles"),
  schema: entry,
});
const labs = defineCollection({ loader: loader("labs"), schema: entry });
const notes = defineCollection({ loader: loader("notes"), schema: entry });

const dossiers = defineCollection({
  loader: loader("dossiers"),
  schema: z
    .object({
      title: z.string().min(1),
      description: z.string().min(1),
      date: z.coerce.date(),
      highlight: z.string().optional(),
      status: z.enum(["ongoing", "done"]).default("ongoing"),
      /** Shows the planned episodes as dimmed "# TODO" lines. Off by default. */
      showPlanned: z.boolean().default(false),
      planned: z.array(z.string()).default([]),
      tags: z.array(z.string()).default([]),
      draft: z.boolean().default(true),
    })
    .refine((d) => !d.highlight || d.title.includes(d.highlight), {
      message: "highlight must be a part of the title",
      path: ["highlight"],
    }),
});

export const collections = { articles, labs, notes, dossiers };
