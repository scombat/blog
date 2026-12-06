# Format: dossier

- **Purpose:** groups pieces of any format into a numbered series.
- **Folder:** `apps/site/src/content/dossiers/<lang>/<slug>.md`
- **URL:** `/dossiers/<slug>/` (French), `/en/series/<slug>/` (English)
- **Translation:** the English file has its own English slug and names the French piece in
  `translationOf` (docs/authoring.md, "Translating").
- **Page:** highlighted title, intro, progress bar, `tree dossiers/<slug>/` of its episodes.
- **Episodes:** any article, note or lab with `dossier: <slug>` and `episode: <n>`.
- **Planned episodes:** `planned` lists their titles; `showPlanned: true` shows them dimmed
  with a violet `# TODO` (off by default).
- **Status:** `ongoing` (listed in "Dossiers en cours" on the home page) or `done`.
- **New:** `pnpm new dossiers <slug>` (docs/authoring.md).

## Fields

Frontmatter of `apps/site/src/schema.ts` (`dossier`).
The site unit tests (`pnpm --filter @blog/site test`) check this table against the
schema.

| Field           | Required | Default   | Meaning                                                                       |
| --------------- | -------- | --------- | ----------------------------------------------------------------------------- |
| `title`         | yes      |           | Title of the dossier page.                                                    |
| `description`   | yes      |           | Intro shown in lists, feeds and link previews.                                |
| `date`          | yes      |           | Start date (YYYY-MM-DD).                                                      |
| `highlight`     | no       |           | Words of the title to highlight; no field, no highlight.                      |
| `status`        | no       | `ongoing` | `ongoing` or `done`.                                                          |
| `showPlanned`   | no       | `false`   | Shows the planned episodes, dimmed with a `# TODO`.                           |
| `planned`       | no       | `[]`      | Titles of the planned episodes.                                               |
| `tags`          | no       | `[]`      | Tags.                                                                         |
| `translationOf` | no       |           | English only: slug of the French piece it translates.                         |
| `sourceHash`    | no       |           | English only: hash of the translated French version (`pnpm translate:stamp`). |
| `draft`         | no       | `true`    | Hidden from the site while true. Never set to false automatically.            |
