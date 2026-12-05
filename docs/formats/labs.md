# Format: lab

- **Purpose:** hands-on work in episodes (for example building s1d1 in 8 episodes).
- **Folder:** `apps/site/src/content/labs/<lang>/<slug>.md`
- **URL:** `/labs/<slug>/` (French), `/en/labs/<slug>/` (English)
- **List:** summaries (L2), like articles.
- **Page:** same template as an article. A lab usually belongs to a dossier (`dossier` and
  `episode`), which adds the episode tree at the top and previous/next cards at the bottom.
- **Feed:** `/labs/rss.xml`, plus the global feed and the tag feeds.
- **Fields:** the shared fields of `apps/site/src/content.config.ts` (`entry`).
