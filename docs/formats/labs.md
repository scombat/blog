# Format: lab

- **Purpose:** hands-on work in episodes (for example building s1d1 in 8 episodes).
- **Folder:** `apps/site/src/content/labs/<lang>/<slug>.md`
- **URL:** `/labs/<slug>/` (French), `/en/labs/<slug>/` (English)
- **Translation:** the English file has its own English slug and names the French piece in
  `translationOf` (docs/authoring.md, "Translating").
- **List:** summaries (L2), like articles.
- **Page:** same template as an article. A lab usually belongs to a dossier (`dossier` and
  `episode`), which adds the episode tree at the top and previous/next cards at the bottom.
- **Feed:** `/labs/rss.xml`, plus the global feed and the tag feeds.
- **New:** `pnpm new labs <slug>` (docs/authoring.md).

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
