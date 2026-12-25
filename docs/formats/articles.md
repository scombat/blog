# Format: article

- **Purpose:** a complete piece on one subject, written to be read from start to finish.
- **Folder:** `apps/site/src/content/articles/<lang>/<slug>.md`
- **URL:** `/articles/<slug>/` (French), `/en/articles/<slug>/` (English)
- **Translation:** the English file has its own English slug and names the French piece in
  `translationOf` (docs/authoring.md, "Translating").
- **List:** summaries (L2): date, reading time, dossier, title, summary, tags.
- **Page:** highlighted title, meta, table of contents from 3 sections, end of article
  (backlinks and related content), episode navigation when it belongs to a dossier.
- **Feed:** `/articles/rss.xml`, plus the global feed and the tag feeds.
- **New:** `pnpm new articles <slug>` (docs/authoring.md).

## Fields

Frontmatter of `apps/site/src/schema.ts` (`entry`, shared by articles, labs and notes).
The site unit tests (`pnpm --filter @blog/site test`) check this table against the
schema.

| Field           | Required | Default | Meaning                                                                       |
| --------------- | -------- | ------- | ----------------------------------------------------------------------------- |
| `title`         | yes      |         | Title of the page.                                                            |
| `description`   | yes      |         | Summary shown in lists, feeds and link previews.                              |
| `date`          | yes      |         | Publication date (YYYY-MM-DD).                                                |
| `updated`       | no       |         | Date of the last update, set by `pnpm update:content`.                        |
| `changes`       | no       | `[]`    | Update notes (`date`, `note`), set by `pnpm update:content`.                  |
| `tags`          | no       | `[]`    | Kebab-case tags.                                                              |
| `dossier`       | no       |         | Slug of the dossier the piece belongs to (with `episode`).                    |
| `episode`       | no       |         | Position in the dossier (with `dossier`).                                     |
| `highlight`     | no       |         | Words of the title to highlight; no field, no highlight.                      |
| `seoTitle`      | no       |         | Shorter title for the browser tab and search results, 45 characters at most.  |
| `featured`      | no       | `false` | Pins the piece in the home page "À la une" card.                              |
| `related`       | no       | `[]`    | "Voir aussi" slugs, any format; falls back to shared tags.                    |
| `translationOf` | no       |         | English only: slug of the French piece it translates.                         |
| `sourceHash`    | no       |         | English only: hash of the translated French version (`pnpm translate:stamp`). |
| `draft`         | no       | `true`  | Hidden from the site while true. Never set to false automatically.            |
