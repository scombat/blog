import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

const SITE = "https://stevecombat.fr";

function get(path: string, init: RequestInit = {}, base = SITE) {
  return exports.default.fetch(new Request(new URL(path, base), init));
}

describe("assets", () => {
  it("serves a page with its security headers", async () => {
    const res = await get("/articles/hello/");
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("<title>Hello</title>");
    expect(res.headers.get("Strict-Transport-Security")).toContain("max-age=");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("X-Frame-Options")).toBe("DENY");
    expect(res.headers.get("Content-Security-Policy")).toContain(
      "frame-ancestors 'none'",
    );
    expect(res.headers.get("Vary")).toContain("Accept");
    expect(res.headers.get("X-Robots-Tag")).toBeNull();
  });

  it("adds a trailing slash to page URLs", async () => {
    const res = await get("/articles/hello", { redirect: "manual" });
    expect(res.status).toBe(307);
    expect(res.headers.get("Location")).toBe("/articles/hello/");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("caches fingerprinted files forever", async () => {
    const res = await get("/_astro/site.abc123.css");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe(
      "public, max-age=31536000, immutable",
    );
  });

  it("does not mark other files immutable", async () => {
    const res = await get("/");
    expect(res.headers.get("Cache-Control") ?? "").not.toContain("immutable");
  });
});

describe("404", () => {
  it("serves the French 404 page with a 404 status", async () => {
    const res = await get("/nope/");
    expect(res.status).toBe(404);
    expect(await res.text()).toContain("Introuvable");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("serves the English 404 page under /en/", async () => {
    const res = await get("/en/nope/");
    expect(res.status).toBe(404);
    expect(await res.text()).toContain("Not found");
  });
});

describe("Markdown negotiation", () => {
  it("answers Markdown when asked for it", async () => {
    const res = await get("/articles/hello/", {
      headers: { Accept: "text/markdown" },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe(
      "text/markdown; charset=utf-8",
    );
    expect(res.headers.get("Vary")).toContain("Accept");
    expect(await res.text()).toBe("# Hello\n");
  });

  it("names the page as canonical when the Markdown file is asked directly", async () => {
    const res = await get("/articles/hello/index.md");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("# Hello\n");
    // Cloudflare serves the file without a charset (the local assets add one):
    // the Worker sets it, or a browser may read the accents as Latin-1.
    expect(res.headers.get("Content-Type")).toBe(
      "text/markdown; charset=utf-8",
    );
    expect(res.headers.get("Link")).toBe(
      '<https://stevecombat.fr/articles/hello/>; rel="canonical"',
    );
    const page = await get("/articles/hello/");
    expect(page.headers.get("Link")).toBeNull();
  });

  it("keeps HTML for browsers", async () => {
    const res = await get("/articles/hello/", {
      headers: {
        Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
      },
    });
    expect(res.headers.get("Content-Type")).toContain("text/html");
  });

  it("falls back to HTML when the page has no Markdown version", async () => {
    const res = await get("/", { headers: { Accept: "text/markdown" } });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/html");
  });
});

describe("hosts and methods", () => {
  it("redirects www to the apex, keeping path and query", async () => {
    const res = await get(
      "/articles/hello/?a=1",
      { redirect: "manual" },
      "https://www.stevecombat.fr",
    );
    expect(res.status).toBe(301);
    expect(res.headers.get("Location")).toBe(
      "https://stevecombat.fr/articles/hello/?a=1",
    );
  });

  it("redirects the conventional sitemap address to the sitemap index", async () => {
    const res = await get("/sitemap.xml", { redirect: "manual" });
    expect(res.status).toBe(301);
    expect(res.headers.get("Location")).toBe(
      "https://stevecombat.fr/sitemap-index.xml",
    );
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("marks every other host noindex", async () => {
    const res = await get("/", {}, "https://blog-pr-12.example.workers.dev");
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
  });

  it("refuses methods other than GET and HEAD", async () => {
    const res = await get("/", { method: "POST" });
    expect(res.status).toBe(405);
    expect(res.headers.get("Allow")).toBe("GET, HEAD");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("answers HEAD without a body", async () => {
    const res = await get("/articles/hello/", { method: "HEAD" });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("");
  });
});
