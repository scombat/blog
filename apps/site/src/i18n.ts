// Interface strings and localized paths. French is the source language.
// No vouvoiement in the interface (validated on the 404 page).

export const LOCALES = ["fr", "en"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "fr";

export const FORMATS = ["articles", "labs", "notes"] as const;
export type Format = (typeof FORMATS)[number];

/** URL segment of each section, per language. */
export const SEGMENTS = {
  articles: { fr: "articles", en: "articles" },
  labs: { fr: "labs", en: "labs" },
  notes: { fr: "notes", en: "notes" },
  dossiers: { fr: "dossiers", en: "series" },
  tags: { fr: "tags", en: "tags" },
  legal: { fr: "mentions-legales", en: "legal-notice" },
} as const;
export type Section = keyof typeof SEGMENTS;

export const prefix = (locale: Locale) => (locale === "fr" ? "" : "/en");

/** Absolute path of a section index or of an entry in it. Always ends with a slash. */
export function sectionPath(
  section: Section,
  locale: Locale,
  slug?: string,
): string {
  const base = `${prefix(locale)}/${SEGMENTS[section][locale]}/`;
  return slug ? `${base}${slug}/` : base;
}

export const homePath = (locale: Locale) => `${prefix(locale)}/`;

/**
 * Path of the same page in the other language, for pages whose path does not hold
 * a slug (home, section indexes, legal notice). Pieces and dossiers have their own
 * English slug: see translationPath in lib/content.ts.
 */
export function switchLocalePath(path: string, to: Locale): string {
  const from: Locale = path === "/en" || path.startsWith("/en/") ? "en" : "fr";
  if (from === to) return path;
  const rest = from === "en" ? path.slice(3) || "/" : path;
  const parts = rest.split("/").filter(Boolean);
  if (parts.length > 0) {
    const section = (Object.keys(SEGMENTS) as Section[]).find(
      (s) => SEGMENTS[s][from] === parts[0],
    );
    if (section) parts[0] = SEGMENTS[section][to];
  }
  const joined = parts.length ? `/${parts.join("/")}/` : "/";
  return to === "en" ? `/en${joined === "/" ? "/" : joined}` : joined;
}

export const ui = {
  fr: {
    htmlLang: "fr",
    ogLocale: "fr_FR",
    siteDescription:
      "Blog technique de Steve Combat : DevSecOps, cloud, sécurité et IA, en articles, notes et labs.",
    nav: {
      articles: "Articles",
      labs: "Labs",
      notes: "Notes",
      dossiers: "Dossiers",
    },
    format: {
      articles: "Article",
      labs: "Lab",
      notes: "Note",
      dossiers: "Dossier",
    },
    formatPlural: {
      articles: "Articles",
      labs: "Labs",
      notes: "Notes",
      dossiers: "Dossiers",
    },
    menu: "Menu",
    closeMenu: "Fermer le menu",
    search: "Rechercher",
    theme: {
      label: "Thème",
      system: "Système",
      light: "Clair",
      dark: "Sombre",
    },
    skip: "Aller au contenu",
    featured: "À la une",
    latest: "Derniers contenus",
    ongoingDossiers: "Dossiers en cours",
    inDossier: "dossier",
    episode: "Épisode",
    readingTime: (min: number) => `${min} min de lecture`,
    updatedOn: "mis à jour le",
    whatChanged: "Ce qui a changé",
    citedIn: "Cité dans",
    seeAlso: "Voir aussi",
    here: "← ici",
    episodes: "Épisodes du dossier",
    previous: "Épisode précédent",
    next: "Épisode suivant",
    progress: (done: number, total: number) =>
      `${done} épisode${done > 1 ? "s" : ""} sur ${total}`,
    status: { ongoing: "en cours", done: "terminé" },
    tagsTitle: "Tags",
    tagCount: (n: number) => `${n} contenu${n > 1 ? "s" : ""}`,
    tagFeed: "Flux RSS de ce tag",
    allFeeds: "Flux RSS",
    empty: "Rien de publié pour l'instant.",
    legal: "Mentions légales",
    googleSource: "Ajouter comme source préférée sur Google",
    colophon:
      "Astro · Cloudflare · Terraform · IA. Code et infrastructure en accès libre sur",
    copyright: (y: number) => `© ${y} Steve Combat`,
    notFound: {
      title: "Page introuvable",
      error: (path: string) => `cd ${path}: No such file or directory`,
      nearby: "Contenus proches",
      none: "Aucun contenu proche trouvé.",
      searchCta: "Chercher sur le site",
      home: "cd ~ (accueil)",
    },
    searchUi: {
      placeholder: "Rechercher un article, une note, un lab…",
      keywords: "Mots-clés",
      question: "Question (IA)",
      questionSoon:
        "La recherche par question arrive avec Cloudflare AI Search.",
      noResult: "Aucun résultat.",
      hint: "↑↓ pour naviguer · ↵ pour ouvrir · Échap pour fermer",
      esc: "Échap",
      close: "Échap : fermer la recherche",
    },
    toc: "Sur cette page",
    readProgress: "Progression de lecture",
    /** Labels of the Markdown version of a page (lib/markdown-pages.ts). */
    markdown: {
      figure: "Figure",
      author: "Auteur",
      published: "Publié le",
      updated: "Mis à jour le",
      format: "Format",
      page: "Page",
      translation: "Version anglaise",
      planned: "à venir",
    },
    feedTitle: "Steve Combat",
  },
  en: {
    htmlLang: "en",
    ogLocale: "en_US",
    siteDescription:
      "Steve Combat's technical blog: DevSecOps, cloud, security and AI, in articles, notes and labs.",
    nav: {
      articles: "Articles",
      labs: "Labs",
      notes: "Notes",
      dossiers: "Series",
    },
    format: {
      articles: "Article",
      labs: "Lab",
      notes: "Note",
      dossiers: "Series",
    },
    formatPlural: {
      articles: "Articles",
      labs: "Labs",
      notes: "Notes",
      dossiers: "Series",
    },
    menu: "Menu",
    closeMenu: "Close the menu",
    search: "Search",
    theme: { label: "Theme", system: "System", light: "Light", dark: "Dark" },
    skip: "Skip to content",
    featured: "Featured",
    latest: "Latest",
    ongoingDossiers: "Ongoing series",
    inDossier: "series",
    episode: "Episode",
    readingTime: (min: number) => `${min} min read`,
    updatedOn: "updated on",
    whatChanged: "What changed",
    citedIn: "Cited in",
    seeAlso: "See also",
    here: "← here",
    episodes: "Episodes in this series",
    previous: "Previous episode",
    next: "Next episode",
    progress: (done: number, total: number) =>
      `${done} episode${done > 1 ? "s" : ""} of ${total}`,
    status: { ongoing: "ongoing", done: "done" },
    tagsTitle: "Tags",
    tagCount: (n: number) => `${n} item${n > 1 ? "s" : ""}`,
    tagFeed: "RSS feed for this tag",
    allFeeds: "RSS feeds",
    empty: "Nothing published yet.",
    legal: "Legal notice",
    googleSource: "Add as a preferred source on Google",
    colophon:
      "Astro · Cloudflare · Terraform · AI. Code and infrastructure openly available on",
    copyright: (y: number) => `© ${y} Steve Combat`,
    notFound: {
      title: "Page not found",
      error: (path: string) => `cd ${path}: No such file or directory`,
      nearby: "Nearby content",
      none: "No nearby content found.",
      searchCta: "Search the site",
      home: "cd ~ (home)",
    },
    searchUi: {
      placeholder: "Search an article, a note, a lab…",
      keywords: "Keywords",
      question: "Question (AI)",
      questionSoon: "Question search arrives with Cloudflare AI Search.",
      noResult: "No result.",
      hint: "↑↓ to navigate · ↵ to open · Esc to close",
      esc: "Esc",
      close: "Esc: close search",
    },
    toc: "On this page",
    readProgress: "Reading progress",
    markdown: {
      figure: "Figure",
      author: "Author",
      published: "Published",
      updated: "Updated",
      format: "Format",
      page: "Page",
      translation: "French version",
      planned: "planned",
    },
    feedTitle: "Steve Combat",
  },
} as const;

export type UI = (typeof ui)[Locale];

export function formatDate(
  date: Date,
  locale: Locale,
  style: "long" | "short" = "long",
) {
  return new Intl.DateTimeFormat(locale === "fr" ? "fr-FR" : "en-GB", {
    day: "numeric",
    month: style === "long" ? "long" : "short",
    year: "numeric",
    timeZone: "Europe/Paris",
  }).format(date);
}
