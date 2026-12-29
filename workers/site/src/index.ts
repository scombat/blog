// Worker in front of the static site built by Astro (apps/site).
// It serves the assets and adds what static files cannot do alone:
// security headers, Markdown negotiation, the www and /sitemap.xml redirects
// and noindex outside the canonical host. The 404 page comes from the assets
// (`not_found_handling: "404-page"`), with its 404 status.
import { IMMUTABLE_CACHE, IMMUTABLE_PREFIX, securityHeaders } from "./headers";
import {
  MARKDOWN_TYPE,
  markdownPath,
  pageOfMarkdown,
  prefersMarkdown,
} from "./markdown";

export interface Env {
  ASSETS: Fetcher;
  CANONICAL_HOST: string;
  CF_VERSION_METADATA: WorkerVersionMetadata;
}

function finalize(source: Response, url: URL, env: Env): Response {
  // Responses from fetch() have immutable headers: copy before editing.
  const response = new Response(source.body, source);
  const headers = response.headers;
  for (const [name, value] of Object.entries(securityHeaders)) {
    headers.set(name, value);
  }
  if (url.pathname.startsWith(IMMUTABLE_PREFIX) && response.status === 200) {
    headers.set("Cache-Control", IMMUTABLE_CACHE);
  }
  if (markdownPath(url.pathname)) {
    // The same URL answers HTML or Markdown: caches must key on Accept.
    headers.set("Vary", "Accept");
  }
  const page = pageOfMarkdown(url.pathname);
  if (page && response.status === 200) {
    // The asset comes as `text/markdown` with no charset: a browser may then
    // read the accents as Latin-1.
    headers.set("Content-Type", MARKDOWN_TYPE);
    // Search engines keep the HTML page, not its Markdown file.
    const canonical = new URL(page, `https://${env.CANONICAL_HOST}`).href;
    headers.set("Link", `<${canonical}>; rel="canonical"`);
  }
  if (url.hostname !== env.CANONICAL_HOST) {
    headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  // Lets the canary checks and anyone debugging see which version answered.
  const version = env.CF_VERSION_METADATA.tag || env.CF_VERSION_METADATA.id;
  if (version) headers.set("X-Site-Version", version);
  return response;
}

async function serveMarkdown(
  request: Request,
  url: URL,
  env: Env,
): Promise<Response | null> {
  const path = markdownPath(url.pathname);
  if (!path || !prefersMarkdown(request.headers.get("Accept"))) return null;
  const markdown = await env.ASSETS.fetch(
    new Request(new URL(path, url), { method: request.method }),
  );
  if (markdown.status !== 200) return null;
  const response = new Response(markdown.body, markdown);
  response.headers.set("Content-Type", MARKDOWN_TYPE);
  return response;
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method !== "GET" && request.method !== "HEAD") {
      const refused = new Response("Method Not Allowed\n", {
        status: 405,
        headers: { Allow: "GET, HEAD", "Content-Type": "text/plain" },
      });
      return finalize(refused, url, env);
    }

    if (url.hostname === `www.${env.CANONICAL_HOST}`) {
      url.hostname = env.CANONICAL_HOST;
      const moved = new Response(null, {
        status: 301,
        headers: { Location: url.toString() },
      });
      return finalize(moved, url, env);
    }

    // The sitemap is an index (/sitemap-index.xml), but many tools only try the
    // conventional address.
    if (url.pathname === "/sitemap.xml") {
      url.pathname = "/sitemap-index.xml";
      const moved = new Response(null, {
        status: 301,
        headers: { Location: url.toString() },
      });
      return finalize(moved, url, env);
    }

    const response =
      (await serveMarkdown(request, url, env)) ??
      (await env.ASSETS.fetch(request));
    return finalize(response, url, env);
  },
} satisfies ExportedHandler<Env>;
