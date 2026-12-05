# Format: dossier

- **Purpose:** groups pieces of any format into a numbered series.
- **Folder:** `apps/site/src/content/dossiers/<lang>/<slug>.md`
- **URL:** `/dossiers/<slug>/` (French), `/en/series/<slug>/` (English)
- **Page:** highlighted title, intro, progress bar, `tree dossiers/<slug>/` of its episodes.
- **Episodes:** any article, note or lab with `dossier: <slug>` and `episode: <n>`.
- **Planned episodes:** `planned` lists their titles; `showPlanned: true` shows them dimmed
  with a violet `# TODO` (off by default).
- **Status:** `ongoing` (listed in "Dossiers en cours" on the home page) or `done`.
- **Fields:** `dossiers` in `apps/site/src/content.config.ts`.
