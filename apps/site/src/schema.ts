// Frontmatter schemas of every format. Shared by the Astro content collections
// (src/content.config.ts) and the content tools (scripts/content/), so that
// `pnpm check:content` validates exactly what the build validates.
// Format contracts (docs/formats/<format>.md) are tested against these schemas.
// Plain TypeScript without Astro virtual modules: Node runs it directly.
import { z } from "astro/zod";

const slug = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "slugs are kebab-case");

/**
 * Fields of an English file only: the French piece it translates, and the hash of
 * the French version it was checked against (`pnpm translate:stamp`).
 */
const translation = {
  /** English only: slug of the French piece this file translates. */
  translationOf: slug.optional(),
  /** English only: source hash of the translated French version, set by pnpm translate:stamp. */
  sourceHash: z
    .string()
    .regex(/^[0-9a-f]{16}$/, "sourceHash is set by pnpm translate:stamp")
    .optional(),
};

/**
 * Longest `seoTitle`: search results show about 60 characters of a page title, and
 * the site adds " · Steve Combat" (15 characters) to it.
 */
export const SEO_TITLE_MAX = 45;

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
    /**
     * Shorter title for the browser tab and search results, when `title` followed
     * by the site name would be cut there. Written in each language.
     */
    seoTitle: z
      .string()
      .min(1)
      .max(SEO_TITLE_MAX, `seoTitle is at most ${SEO_TITLE_MAX} characters`)
      .optional(),
    /** Pins the piece in the home page "À la une" card. */
    featured: z.boolean().default(false),
    /** Explicit "Voir aussi" list (slugs, any format). Falls back to shared tags. */
    related: z.array(z.string()).default([]),
    ...translation,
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
    ...translation,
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
