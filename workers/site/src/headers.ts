// Response headers added to every response served by the site.

/**
 * Security headers. The page CSP (scripts, styles) belongs to the HTML;
 * this header only adds the directives a <meta> CSP cannot carry.
 */
export const securityHeaders: Readonly<Record<string, string>> = {
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
  "Content-Security-Policy":
    "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy":
    "accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=(), browsing-topics=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
};

/** Astro fingerprints everything under /_astro/: the content never changes. */
export const IMMUTABLE_PREFIX = "/_astro/";
export const IMMUTABLE_CACHE = "public, max-age=31536000, immutable";

/**
 * The content type of a text file, with its charset. Every file of the site is
 * UTF-8, but Cloudflare serves `.txt` and `.md` assets with no charset: a browser
 * may then read the accents as Latin-1. Returns null when there is nothing to change.
 */
export function withUtf8(contentType: string | null): string | null {
  if (!contentType || /charset=/i.test(contentType)) return null;
  return /^text\/(plain|markdown)\s*(;|$)/i.test(contentType)
    ? `${contentType}; charset=utf-8`
    : null;
}
