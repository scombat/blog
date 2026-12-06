// One Open Graph image per piece of content and per dossier, plus a default card.
import type { APIContext, GetStaticPaths } from "astro";
import { LOCALES, ui } from "../../i18n";
import { allPieces, dossiers } from "../../lib/content";
import { renderOg } from "../../lib/og";
import { HOME } from "../../config";

type Card = { kicker: string; title: string; highlight?: string | undefined };

export const getStaticPaths = (async () => {
  const cards: { params: { path: string }; props: Card }[] = [];
  for (const p of await allPieces()) {
    const t = ui[p.locale];
    const d = p.data.dossier
      ? (await dossiers(p.locale)).find((x) => x.slug === p.data.dossier)
      : undefined;
    cards.push({
      params: { path: p.path.replace(/^\/|\/$/g, "") },
      props: {
        kicker: d
          ? `${t.format[p.format]} · ${d.data.title}`
          : t.format[p.format],
        title: p.data.title,
        highlight: p.data.highlight,
      },
    });
  }
  for (const locale of LOCALES) {
    for (const d of await dossiers(locale)) {
      cards.push({
        params: { path: d.path.replace(/^\/|\/$/g, "") },
        props: {
          kicker: ui[locale].format.dossiers,
          title: d.data.title,
          highlight: d.data.highlight,
        },
      });
    }
  }
  cards.push({
    params: { path: "default" },
    props: {
      kicker: "Steve Combat",
      title: HOME.fr.title,
      highlight: HOME.fr.highlight,
    },
  });
  return cards;
}) satisfies GetStaticPaths;

export async function GET({ props }: APIContext) {
  const png = await renderOg(props as Card);
  return new Response(new Uint8Array(png), {
    headers: { "Content-Type": "image/png" },
  });
}
