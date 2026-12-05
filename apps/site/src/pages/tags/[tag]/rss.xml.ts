import type { APIContext, GetStaticPaths } from "astro";
import { feed } from "../../../lib/feeds";
import { tagIndex } from "../../../lib/content";

export const getStaticPaths = (async () =>
  (await tagIndex("fr")).map(({ tag }) => ({
    params: { tag },
  }))) satisfies GetStaticPaths;

export const GET = ({ params }: APIContext) =>
  feed("fr", undefined, params["tag"]);
