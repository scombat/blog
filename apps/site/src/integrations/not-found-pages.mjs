// Cloudflare static assets serve the nearest `404.html` for a missing URL. Astro emits the
// English 404 page as `en/404/index.html`: move it to `en/404.html` after the build.
import { rename, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";

export default function notFoundPages() {
  return {
    name: "not-found-pages",
    hooks: {
      "astro:build:done": async ({ dir }) => {
        const out = fileURLToPath(dir);
        await rename(`${out}en/404/index.html`, `${out}en/404.html`);
        await rm(`${out}en/404`, { recursive: true });
      },
    },
  };
}
