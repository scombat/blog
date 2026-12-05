import type { APIContext, GetStaticPaths } from "astro";
import { feed } from "../../../../lib/feeds";
import { tagIndex } from "../../../../lib/content";

export const getStaticPaths = (async () =>
  (await tagIndex("en")).map(({ tag }) => ({
    params: { tag },
  }))) satisfies GetStaticPaths;

export const GET = ({ params }: APIContext) =>
  feed("en", undefined, params["tag"]);
