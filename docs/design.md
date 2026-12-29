# Design decisions

Visual decisions validated by Steve on 2026-12-05, each one on an HTML test page.
This file is the reference: a change to the design starts here, in a PR approved by Steve.

## Foundations

| Token                | Light     | Dark      | Notes                                   |
| -------------------- | --------- | --------- | --------------------------------------- |
| Background           | `#FAFAF9` | `#171717` |                                         |
| Text                 | `#161616` | `#F2F2F2` |                                         |
| Accent (text, icons) | `#7C3AED` | `#A78BFA` | Violet                                  |
| Highlight            | `#A78BFA` | `#7C3AED` | Paler in light, deeper in dark          |
| Code background      | `#F1F1EF` | `#1B1B1B` |                                         |
| Tag chips            | hairline  | hairline  | `0.25px` border, accent border on hover |

- System fonts (sans and mono), `-webkit-font-smoothing: antialiased`.
- Single 720px column. Long code scrolls horizontally.
- Theme toggle with 3 states: system, light, dark (saved in `localStorage`).
- One focus style everywhere: a thin accent outline on all four sides.
- Never a one-sided coloured border on a rounded block.
- Links are prefetched on hover.
- Every animation stops with `prefers-reduced-motion`.

Colours live in `apps/site/src/styles/base.css` and use `light-dark()`: the theme toggle only
switches `color-scheme`.

## Highlight ("stabilo")

- Irregular rounded shape: `border-radius: .35em .15em .4em .12em / .25em .4em .15em .45em`.
- Top `.08em`, bottom `0`, horizontal padding `.14em`, rotation `-2.5deg`.
- Only on big titles, never on small labels.
- Chosen per content with the optional `highlight` frontmatter field (words of the title).
  No field, no highlight. Used by the page and by the Open Graph card.

## Code (C1)

- Light theme: GitHub Light Default, chosen by Steve for contrast. Every token meets WCAG AA
  (4.5:1), which the accessibility tests check. On our code background, three GitHub colours
  were just below it and are darkened slightly: comments `#5A616A`, functions `#733ADB`,
  keywords `#BD1F2A`. Highlighted and diff lines use lighter tints in light mode (10 / 12 / 10 %
  instead of 14 / 16 / 14 %).
- Dark theme: Catppuccin Mocha, adjusted: functions in violet (`#A78BFA`), HCL attribute
  names in lavender (`#B4BEFE`), GLSL directives in mauve and globals in flamingo
  (grammar injections).
- Source: `apps/site/src/markdown/code-theme.mjs`.
- Title bar with the file name and a "Copier" button ("Copié" feedback).
- Terminal blocks: 3 dots, "Terminal" label, `$` prompt, dimmed output, output never copied.
- Line numbers on file blocks; highlighted lines get a tinted background.
- Diff: green/red background, line numbers and `+`/`−` markers in separate columns.
- Rendered by our own Shiki plugin (`rehype-code.mjs`) rather than Expressive Code, to match
  the validated design exactly.

## Header and footer

- Header: `steve@combat:~$ _` in mono (`@` and `:~$` grey, violet blinking caret), the role
  typed in a loop underneath. Sticky. Language link `FR · EN` (current language in bold).
- Mobile: ☰ icon opening a panel with big section links.
- Reading progress: thin 3px violet bar at the very top of articles, notes and labs.
- Favicon (validated by Steve on 2026-12-29): a light prompt chevron and a violet underscore
  on a dark rounded square, `apps/site/public/favicon.svg`. It is the one source:
  `/favicon.ico` (16, 32 and 48 px) and `/apple-touch-icon.png` (180 px, the same drawing on
  a full square, since iOS cuts its own corners) are drawn from it at build
  (`apps/site/src/lib/icons.ts`).
- Footer (F2): `steve@combat` highlighted, colophon, `© 2026 Steve Combat · Mentions légales`
  on the left; LinkedIn, Malt, GitHub and RSS icons on the right, violet on hover.
- Footer, Google preferred source (chosen by Steve on 2026-12-16, variant B): a thin pill under
  the copyright line, same hairline as tags, violet star, label "Ajouter comme source préférée
  sur Google" / "Add as a preferred source on Google"; border violet on hover. A plain link to
  `google.com/preferences/favorites?q=stevecombat.fr`, never Google's button script (no
  third-party script, see the legal notice).

## Pages

- **Home (B2):** big highlighted title, intro, "À la une" card (latest piece of any format, or
  the latest one with `featured: true`), chronological list (format, date, ↳ dossier),
  discreet "Dossiers en cours" line at the bottom. Dossiers are never featured permanently.
- **Lists:** articles and labs with summaries (date, reading time, dossier, title, summary,
  tags); notes as a compact list by year.
- **Dossier:** highlighted title, intro, progress bar, `tree dossiers/…`. Planned episodes are
  hidden by default (`showPlanned: true` shows them dimmed with a violet `# TODO`).
  The last visible line always uses `└──`.
- **Episodes (E2):** collapsible tree at the top with "← ici", previous/next cards at the
  bottom: equal height, title clamped to 2 lines, at most a third of the width each, at the
  edges; on hover a thicker violet border (inset shadow, no layout shift), the arrow slides
  and turns violet with the "Épisode N" label, nothing underlined.
- **Table of contents (T5):** `grep '^## '` tree, sticky in the right margin from 1180px, at
  the top of the article below that. Long titles cut with "…", "← ici" in violet. Scroll spy:
  last heading above 40 % of the viewport; at the bottom of the page the last visible heading
  wins. No table of contents under 3 sections.
- **Search (S1):** modal over a blurred background, ⌘K or the magnifier, keyboard navigation,
  "Mots-clés" / "Question (IA)" chips, compact results. Selection: tinted background, thin
  violet outline on all four sides, violet ↵.
- **Tags (G3):** `ls tags/ | sort` by frequency. Tag page: highlighted title, count, tag RSS
  feed, summarized list of every format.
- **404 (N2):** terminal error `cd <url>: No such file or directory`, nearby content, search
  button, `cd ~ (accueil)`. No vouvoiement in the interface.
- **Open Graph (O1, dark):** kicker, big highlighted title with automatic size,
  `steve@combat:~$` and `stevecombat.fr`. Inter and JetBrains Mono, embedded at build.

## Article components

- **Callouts (A1):** tinted background, icon and label, one colour per type: note violet,
  tip green, warning amber, danger red. Inline code inside uses a tint of the callout colour.
  Light label colours were darkened by 2 to 7 % to reach the 4.5:1 contrast ratio.
- **Images:** frameless, sober caption. **Tables:** zebra, optional grid per table.
  **Quotes:** large, violet « » quotation marks, no border.
- **Timeline ("git log"):** a terminal block (3 dots, "Terminal" label) holding a
  `$ git log …` command, then one milestone per row: a readable date on the right of its column
  ("juin 2023"), the graph glyph, then the title in mono with an optional accent reference
  (`(tag: v1)`, `(HEAD)`), a sentence in sans and a line of links (hairline chip with the link
  label, URL in accent without its scheme), both aligned with the title. A violet `*` marks a
  main milestone, a grey `o` a secondary one; a thin accent line joins them like the graph of
  `git log`. Under 560px the date goes above the title. Chosen by Steve on 2026-12-11 over
  Mermaid's timeline, unreadable with our theme.
- **Diagrams:** Mermaid rendered to SVG at build, violet accent on key steps (`A:::key`),
  following the theme toggle. **Formulas:** KaTeX, centred equations numbered.
- **Meta:** "mis à jour le" in the date line and a "Ce qui a changé" disclosure.
- **End of article:** `grep -rl` lists the backlinks ("Cité dans"), `ls voir-aussi/` the
  related content (explicit `related` first, then shared tags).
- **Heading anchors:** link icon in the left margin, always visible, "Lien copié" bubble.
- **Footnotes:** at the bottom only.
- **External links:** links to another site open in a new tab (`target="_blank"`,
  `rel="noopener"`, the referrer is kept so linked sites see where readers come from), with a
  small `↗` after the text and a hidden « (nouvel onglet) » for screen readers. Links inside the
  site, heading anchors and footnote links stay in the same tab. Chosen by Steve on 2026-12-13
  so readers do not lose the blog.
- **Print:** no navigation, table of contents or progress bar; the highlight becomes a black
  underline; external links show their URL; code on white with a border.

## Still to write with Steve

- The roles typed under the prompt (`ROLES` in `apps/site/src/config.ts`).
- The home page title and intro (`HOME` in the same file).
- The legal notice (`apps/site/src/pages/mentions-legales.astro`), required by the LCEN.
- LinkedIn and Malt URLs (`SOCIALS`).
