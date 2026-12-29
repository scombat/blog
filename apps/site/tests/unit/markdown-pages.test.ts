// The Markdown version of the pages (src/lib/markdown-pages.ts), served to a client
// that asks for `Accept: text/markdown`.
import { expect, test } from "vitest";
import {
  imagesToText,
  listMarkdown,
  llmsTxt,
  pieceMarkdown,
} from "../../src/lib/markdown-pages";

test("an image becomes its alternative text and its caption", () => {
  expect(
    imagesToText(
      '![Schéma du pipeline](./pipeline.svg "Du commit au déploiement.")',
      "fr",
    ),
  ).toBe("**Figure\u00a0: Du commit au déploiement.** Schéma du pipeline");
  expect(imagesToText('![A chart](./chart.svg "Latency by tier")', "en")).toBe(
    "**Figure: Latency by tier.** A chart",
  );
  expect(imagesToText("Before ![A chart](./chart.svg) after", "en")).toBe(
    "Before **Figure:** A chart after",
  );
});

test("an image written in a code block is left as it is", () => {
  const body = [
    "```md",
    "![Alt text](./image.png)",
    "```",
    "",
    "````md",
    "```mermaid",
    "![Alt text](./image.png)",
    "```",
    "````",
    "![Alt text](./image.png)",
  ].join("\n");
  expect(imagesToText(body, "en").split("\n")).toEqual([
    "```md",
    "![Alt text](./image.png)",
    "```",
    "",
    "````md",
    "```mermaid",
    "![Alt text](./image.png)",
    "```",
    "````",
    "**Figure:** Alt text",
  ]);
});

const piece = {
  locale: "fr" as const,
  title: "Durcir un pipeline",
  description: "Épingler les actions par empreinte.",
  path: "/articles/durcir-un-pipeline/",
  format: "Article",
  published: new Date("2026-12-12T00:00:00Z"),
  tags: ["securite", "ci-cd"],
  body: "\nPremier paragraphe.\n\n## Une section\n\n![Schéma](./s.svg)\n",
};

test("a piece gives what is needed to cite it, then its text as written", () => {
  expect(
    pieceMarkdown({
      ...piece,
      updated: new Date("2027-01-03T00:00:00Z"),
      dossier: {
        title: "Supply chain [logicielle]",
        path: "/dossiers/supply-chain/",
        episode: 3,
      },
      translationPath: "/en/articles/hardening-a-pipeline/",
    }),
  ).toBe(
    [
      "# Durcir un pipeline",
      "",
      "Épingler les actions par empreinte.",
      "",
      "- Auteur\u00a0: Steve Combat",
      "- Publié le\u00a0: 2026-12-12",
      "- Mis à jour le\u00a0: 2027-01-03",
      "- Format\u00a0: Article",
      "- Dossier\u00a0: [Supply chain \\[logicielle\\]](https://stevecombat.fr/dossiers/supply-chain/), épisode 3",
      "- Tags\u00a0: securite, ci-cd",
      "- Page\u00a0: https://stevecombat.fr/articles/durcir-un-pipeline/",
      "- Version anglaise\u00a0: https://stevecombat.fr/en/articles/hardening-a-pipeline/",
      "",
      "---",
      "",
      "Premier paragraphe.",
      "",
      "## Une section",
      "",
      "**Figure\u00a0:** Schéma",
      "",
    ].join("\n"),
  );
});

test("a piece leaves out what it does not have", () => {
  const markdown = pieceMarkdown({ ...piece, tags: [] });
  expect(markdown).not.toMatch(/Mis à jour|Dossier|Tags|Version anglaise/);
  expect(markdown).toContain("- Publié le\u00a0: 2026-12-12\n- Format");
});

test("a list page links its items and leaves out an empty list", () => {
  expect(
    listMarkdown({
      locale: "en",
      title: "Software supply chain",
      description: "From the code to production.",
      path: "/en/series/software-supply-chain/",
      translationPath: "/dossiers/supply-chain-logicielle/",
      body: "\nAn introduction.\n",
      sections: [
        { heading: "Featured", items: [] },
        {
          heading: "Episodes in this series",
          items: [
            {
              title: "Mapping dependencies",
              path: "/en/articles/mapping-dependencies/",
              facts: ["Episode 1", undefined, "2026-11-04"],
              description: "Know what the chain is made of.",
            },
            { title: "Signing artifacts", facts: ["Episode 2", "planned"] },
          ],
        },
      ],
    }),
  ).toBe(
    [
      "# Software supply chain",
      "",
      "From the code to production.",
      "",
      "- Page: https://stevecombat.fr/en/series/software-supply-chain/",
      "- French version: https://stevecombat.fr/dossiers/supply-chain-logicielle/",
      "",
      "An introduction.",
      "",
      "## Episodes in this series",
      "",
      "- [Mapping dependencies](https://stevecombat.fr/en/articles/mapping-dependencies/) (Episode 1, 2026-11-04). Know what the chain is made of.",
      "- Signing artifacts (Episode 2, planned)",
      "",
    ].join("\n"),
  );
});

test("llms.txt names the site, sums it up and lists its links by section", () => {
  expect(
    llmsTxt({
      locale: "fr",
      description: "Blog technique de Steve Combat.",
      path: "/",
      translationPath: "/en/llms.txt",
      sections: [
        { heading: "Dossiers", links: [] },
        {
          heading: "Articles",
          links: [
            {
              title: "Durcir un [pipeline]",
              path: "/articles/durcir-un-pipeline/index.md",
              description: "Épingler les actions par empreinte.",
            },
          ],
        },
        {
          heading: "Optional",
          links: [{ title: "Flux RSS", path: "/rss.xml" }],
        },
      ],
    }),
  ).toBe(
    [
      "# Steve Combat",
      "",
      "> Blog technique de Steve Combat.",
      "",
      "- Page\u00a0: https://stevecombat.fr/",
      "- Version anglaise\u00a0: https://stevecombat.fr/en/llms.txt",
      "",
      "## Articles",
      "",
      "- [Durcir un \\[pipeline\\]](https://stevecombat.fr/articles/durcir-un-pipeline/index.md): Épingler les actions par empreinte.",
      "",
      "## Optional",
      "",
      "- [Flux RSS](https://stevecombat.fr/rss.xml)",
      "",
    ].join("\n"),
  );
});
