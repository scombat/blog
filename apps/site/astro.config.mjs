// @ts-check
import { fileURLToPath } from "node:url";
import { defineConfig } from "astro/config";
import mdx from "@astrojs/mdx";
import { unified } from "@astrojs/markdown-remark";
import sitemap from "@astrojs/sitemap";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeMermaid from "rehype-mermaid";
import remarkCallouts from "./src/markdown/remark-callouts.mjs";
import remarkTimeline from "./src/markdown/remark-timeline.mjs";
import rehypeCode from "./src/markdown/rehype-code.mjs";
import rehypeHeadingAnchors from "./src/markdown/rehype-heading-anchors.mjs";
import rehypeFigures from "./src/markdown/rehype-figures.mjs";
import rehypeFrenchSpacing from "./src/markdown/rehype-french-spacing.mjs";
import rehypeExternalLinks from "./src/markdown/rehype-external-links.mjs";
import rehypeMermaidTheme, { mermaidConfig } from "./src/markdown/mermaid.mjs";
import notFoundPages from "./src/integrations/not-found-pages.mjs";
import {
  lastmodByPath,
  withLastmod,
} from "./src/integrations/sitemap-lastmod.mjs";
import { sitemapAlternates } from "./src/integrations/sitemap-alternates.mjs";
import { loadContent } from "./scripts/content/lib.mjs";

// Same content root as src/content.config.ts, resolved from this file.
const contentDir = fileURLToPath(
  new URL(process.env["CONTENT_DIR"] ?? "./src/content", import.meta.url),
);
const lastmod = lastmodByPath(await loadContent(contentDir), {
  drafts: process.env["SHOW_DRAFTS"] === "1",
});

const alternates = sitemapAlternates();
const dated = withLastmod(lastmod);

export default defineConfig({
  site: "https://stevecombat.fr",
  trailingSlash: "always",
  build: { format: "directory" },
  // French at the root for everyone, English under /en/, no automatic redirect.
  i18n: {
    defaultLocale: "fr",
    locales: ["fr", "en"],
    routing: { prefixDefaultLocale: false, redirectToDefaultLocale: false },
  },
  // Validated: links are prefetched on hover.
  prefetch: { prefetchAll: true, defaultStrategy: "hover" },
  integrations: [
    mdx(),
    notFoundPages(),
    alternates.integration,
    sitemap({
      filter: (page) => !/\/404\/?$/.test(page),
      // The dates come from the frontmatter, the language alternates from the pages.
      serialize: (item) => alternates.serialize(dated(item)),
    }),
  ],
  markdown: {
    // Code blocks are rendered by src/markdown/rehype-code.mjs (validated "C1" design).
    syntaxHighlight: false,
    // unified (remark/rehype) rather than Sätteri: KaTeX and Mermaid are unified plugins.
    processor: unified({
      remarkPlugins: [remarkMath, remarkTimeline, remarkCallouts],
      rehypePlugins: [
        // First, while code and math are still plain <code> elements it skips.
        rehypeFrenchSpacing,
        [rehypeMermaid, { strategy: "inline-svg", mermaidConfig }],
        rehypeMermaidTheme,
        rehypeCode,
        [rehypeKatex, { output: "html" }],
        rehypeFigures,
        rehypeHeadingAnchors,
        rehypeExternalLinks,
      ],
    }),
  },
});
