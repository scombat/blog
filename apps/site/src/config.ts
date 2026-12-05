// Site-wide settings. Wording marked TODO(steve) is a placeholder that Steve writes.
import type { Locale } from "./i18n";

export const SITE = {
  url: "https://stevecombat.fr",
  author: "Steve Combat",
  /** First year of the site, for the footer copyright. */
  since: 2026,
  repo: "https://github.com/scombat/blog",
};

/**
 * Roles typed in a loop under `steve@combat:~$`.
 * TODO(steve): final wording to write together (placeholder from the validated mock-up).
 */
export const ROLES: Record<Locale, readonly string[]> = {
  fr: ["architecte DevSecOps", "cloud", "sécurité", "IA"],
  en: ["DevSecOps architect", "cloud", "security", "AI"],
};

/**
 * Home page title and intro.
 * TODO(steve): final wording to write together (placeholder from the validated mock-up).
 */
export const HOME: Record<
  Locale,
  { title: string; highlight: string; intro: string }
> = {
  fr: {
    title: "Infrastructure, sécurité, IA.",
    highlight: "IA",
    intro:
      "Notes de terrain d'un architecte DevSecOps : infrastructure, sécurité, IA, et tout ce qui se casse entre les trois. Code et infrastructure du site en accès libre.",
  },
  en: {
    title: "Infrastructure, security, AI.",
    highlight: "AI",
    intro:
      "Field notes from a DevSecOps architect: infrastructure, security, AI, and everything that breaks in between. The site's code and infrastructure are open.",
  },
};

/** Footer links. An empty href hides the icon. TODO(steve): LinkedIn and Malt URLs. */
export const SOCIALS = {
  linkedin: "",
  malt: "",
  github: "https://github.com/scombat",
};
