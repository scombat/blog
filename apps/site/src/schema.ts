// Frontmatter schemas of every format. Shared by the Astro content collections
// (src/content.config.ts) and the content tools (scripts/content/), so that
// `pnpm check:content` validates exactly what the build validates.
// Format contracts (docs/formats/<format>.md) are tested against these schemas.
// Plain TypeScript without Astro virtual modules: Node runs it directly.
import { z } from "astro/zod";

const change = z.object({
  date: z.coerce.date(),
  note: z.string().min(1),
});

/** Fields shared by every published format. */
export const entry = z
  .object({
    title: z.string().min(1),
    description: z.string().min(1),
    date: z.coerce.date(),
    /** Set by the "update" flow (`pnpm update:content`); shown as "mis à jour le". */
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

export const dossier = z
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
  });

/** One schema per collection; the collection name is also its content folder. */
export const schemas = {
  articles: entry,
  labs: entry,
  notes: entry,
  dossiers: dossier,
} as const;

export type CollectionName = keyof typeof schemas;
