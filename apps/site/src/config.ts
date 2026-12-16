// Site-wide settings. Wording marked TODO(steve) is a placeholder that Steve writes.
import type { Locale } from "./i18n";

export const SITE = {
  url: "https://stevecombat.fr",
  author: "Steve Combat",
  /** First year of the site, for the footer copyright. */
  since: 2026,
  repo: "https://github.com/scombat/blog",
  /**
   * Google "preferred sources" (now "favorites") deep link for this domain.
   * A plain link on purpose: Google's button script would be a third-party script.
   */
  googlePreferredSource:
    "https://www.google.com/preferences/favorites?q=stevecombat.fr",
};

/** Roles typed in a loop under `steve@combat:~$` (chosen by Steve on 2026-12-06). */
export const ROLES: Record<Locale, readonly string[]> = {
  fr: ["architecte DevSecOps", "cloud & sécurité", "IA appliquée"],
  en: ["DevSecOps architect", "cloud & security", "applied AI"],
};

/** Home page title and intro (written by Steve on 2026-12-06). */
export const HOME: Record<
  Locale,
  { title: string; highlight: string; intro: string }
> = {
  fr: {
    title: "Infrastructure, sécurité, IA.",
    highlight: "IA",
    intro:
      "Des articles, mes notes et des labs sur le cloud, la sécurité et l'IA.",
  },
  en: {
    title: "Infrastructure, security, AI.",
    highlight: "AI",
    intro: "Articles, my notes and labs on cloud, security and AI.",
  },
};

/** Footer links. An empty href hides the icon. */
export const SOCIALS = {
  linkedin: "https://www.linkedin.com/in/stevecombat/",
  malt: "https://www.malt.fr/profile/stevecombat",
  github: "https://github.com/scombat",
};
