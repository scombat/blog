import { SITE } from "../config";
import { robotsTxt } from "../lib/seo";

export const GET = () =>
  new Response(robotsTxt(SITE.url), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
