# Format: article

- **Purpose:** a complete piece on one subject, written to be read from start to finish.
- **Folder:** `apps/site/src/content/articles/<lang>/<slug>.md`
- **URL:** `/articles/<slug>/` (French), `/en/articles/<slug>/` (English)
- **List:** summaries (L2): date, reading time, dossier, title, summary, tags.
- **Page:** highlighted title, meta, table of contents from 3 sections, end of article
  (backlinks and related content), episode navigation when it belongs to a dossier.
- **Feed:** `/articles/rss.xml`, plus the global feed and the tag feeds.
- **Fields:** the shared fields of `apps/site/src/content.config.ts` (`entry`).
