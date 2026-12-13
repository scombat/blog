import { describe, expect, it } from "vitest";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import remarkGfm from "remark-gfm";
import rehypeStringify from "rehype-stringify";
import { VFile } from "vfile";
import remarkCallouts, {
  parseCalloutMarker,
} from "../../src/markdown/remark-callouts.mjs";
import remarkTimeline, {
  displayUrl,
  parseHead,
  splitLines,
} from "../../src/markdown/remark-timeline.mjs";
import rehypeCode, {
  blockKind,
  localeOf,
  parseLineRanges,
  parseMeta,
  splitDiff,
  splitTerminal,
} from "../../src/markdown/rehype-code.mjs";
import rehypeFigures from "../../src/markdown/rehype-figures.mjs";
import rehypeHeadingAnchors from "../../src/markdown/rehype-heading-anchors.mjs";
import rehypeExternalLinks, {
  isExternal,
} from "../../src/markdown/rehype-external-links.mjs";
import rehypeFrenchSpacing, {
  NBSP,
  NNBSP,
  frenchSpacing,
} from "../../src/markdown/rehype-french-spacing.mjs";
import { themeSvgText } from "../../src/markdown/mermaid.mjs";
import { checkMarkdown } from "../../scripts/content/check.mjs";

async function md(source: string, path = "src/content/articles/fr/x.md") {
  const file = new VFile({ value: source, path });
  const out = await unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkTimeline)
    .use(remarkCallouts)
    .use(remarkRehype)
    .use(rehypeCode)
    .use(rehypeFigures)
    .use(rehypeHeadingAnchors)
    .use(rehypeExternalLinks)
    .use(rehypeStringify)
    .process(file);
  return String(out);
}

describe("callouts", () => {
  it("parses markers and aliases", () => {
    expect(parseCalloutMarker("[!TIP] Mon titre")).toEqual({
      type: "tip",
      title: "Mon titre",
    });
    expect(parseCalloutMarker("[!caution]")).toEqual({
      type: "warning",
      title: undefined,
    });
    expect(parseCalloutMarker("pas un marqueur")).toBeUndefined();
    expect(() => parseCalloutMarker("[!inconnu]")).toThrow(/Unknown callout/);
  });
  it("renders an aside with icon and localized label", async () => {
    const fr = await md("> [!warning]\n> Attention au cache.");
    expect(fr).toContain(
      '<aside class="co warning" role="note" aria-label="Attention">',
    );
    expect(fr).toContain('<span class="lbl">Attention</span>');
    expect(fr).toContain("<p>Attention au cache.</p>");
    const en = await md(
      "> [!warning]\n> Mind the cache.",
      "src/content/articles/en/x.md",
    );
    expect(en).toContain('<span class="lbl">Warning</span>');
  });
  it("leaves plain quotes alone", async () => {
    expect(await md("> Une citation.")).toContain("<blockquote>");
  });
});

describe("timeline", () => {
  const source = [
    "> [!timeline] git log --reverse vllm",
    "> - juin 2023 · Naissance de vLLM (UC Berkeley)",
    ">   Lancement public par le *Sky Computing Lab*.",
    ">   [blog](https://vllm.ai/blog/vllm) [article](https://arxiv.org/abs/2309.06180)",
    "> - `o` juil. 2024 · Linux Foundation",
    ">   Le projet rejoint la fondation.",
  ].join("\n");

  it("parses the first line of a milestone", () => {
    expect(parseHead("juin 2023 · Naissance de vLLM (UC Berkeley)")).toEqual({
      date: "juin 2023",
      title: "Naissance de vLLM",
      ref: "(UC Berkeley)",
    });
    expect(parseHead("mai 2025 · PyTorch Foundation")).toEqual({
      date: "mai 2025",
      title: "PyTorch Foundation",
      ref: undefined,
    });
    expect(() => parseHead("juin 2023 Naissance")).toThrow(/date · title/);
  });
  it("splits lines and shortens URLs", () => {
    const lines = splitLines([
      { type: "text", value: "a\nb" },
      { type: "break" },
      { type: "text", value: "c" },
    ]);
    expect(lines.map((l) => l.map((n) => n.value).join(""))).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(displayUrl("https://www.vllm.ai/blog/")).toBe("vllm.ai/blog");
  });
  it("renders the git log timeline", async () => {
    const html = await md(source);
    expect(html).toContain(
      '<figure class="tl" role="group" aria-label="git log --reverse vllm">',
    );
    expect(html).toContain("<code>git log --reverse vllm</code>");
    expect(html).toContain('<span class="tl-date">juin 2023</span>');
    expect(html).toContain('<span class="tl-g" aria-hidden="true">*</span>');
    expect(html).toContain(
      '<p class="tl-title">Naissance de vLLM <span class="tl-ref">(UC Berkeley)</span></p>',
    );
    expect(html).toContain(
      '<p class="tl-text">Lancement public par le <em>Sky Computing Lab</em>.</p>',
    );
    expect(html).toContain(
      '<a href="https://arxiv.org/abs/2309.06180" class="tl-link" target="_blank" rel="noopener"><span class="tl-chip">article</span><span class="tl-url">arxiv.org/abs/2309.06180</span><span class="visually-hidden"> (nouvel onglet)</span></a>',
    );
    expect(html).toContain('<li class="tl-item minor">');
    expect(html).toContain('<span class="tl-g" aria-hidden="true">o</span>');
    expect(html).not.toContain("blockquote");
  });
  it("labels a timeline without a command by locale", async () => {
    const body = "> [!timeline]\n> - 2023 · Un jalon";
    expect(await md(body)).toContain('aria-label="Frise chronologique"');
    expect(await md(body, "src/content/articles/en/x.md")).toContain(
      'aria-label="Timeline"',
    );
  });
  it("rejects malformed timelines", async () => {
    await expect(md("> [!timeline]\n> Pas de liste.")).rejects.toThrow(
      /needs a list/,
    );
    await expect(md("> [!timeline]\n> - `x` 2023 · Jalon")).rejects.toThrow(
      /Unknown timeline marker/,
    );
  });
});

describe("code blocks", () => {
  it("parses fence meta", () => {
    const m = parseMeta('title="infra/main.tf" {1,3-4} lang=yaml nonum');
    expect(m.title).toBe("infra/main.tf");
    expect(m.lang).toBe("yaml");
    expect([...m.highlight]).toEqual([1, 3, 4]);
    expect(m.flags.has("nonum")).toBe(true);
    expect([...parseLineRanges("2, 5-6")]).toEqual([2, 5, 6]);
  });
  it("treats untitled shell and console blocks as terminals", () => {
    expect(blockKind("bash", parseMeta(""))).toBe("term");
    expect(blockKind("bash", parseMeta('title="deploy.sh"'))).toBe("file");
    expect(blockKind("console", parseMeta('title="x"'))).toBe("term");
    expect(blockKind("rust", parseMeta(""))).toBe("file");
  });
  it("splits terminal commands from output", () => {
    expect(splitTerminal("$ ls\na.txt\n$ pwd")).toEqual([
      { text: "ls", cmd: true },
      { text: "a.txt", cmd: false },
      { text: "pwd", cmd: true },
    ]);
    expect(splitTerminal("pnpm ci")).toEqual([{ text: "pnpm ci", cmd: true }]);
  });
  it("splits diff markers", () => {
    expect(
      splitDiff("+a\n-b\n c").map((l: { kind: string }) => l.kind),
    ).toEqual(["ins", "del", "ctx"]);
  });
  it("renders a file block with title, numbers and highlighted lines", async () => {
    const html = await md('```hcl title="main.tf" {2}\na = 1\nb = 2\n```');
    expect(html).toContain('class="cb file num"');
    expect(html).toContain('<span class="tt">main.tf</span>');
    expect(html).toContain('class="ln hlt" data-n="2"');
    expect(html).toContain("Copier</span>");
  });
  it("renders a diff with separate markers and no copy of deleted lines", async () => {
    const html = await md(
      '```diff lang=yaml title="ci.yml"\n-a: 1\n+a: 2\n```',
    );
    expect(html).toContain('class="cb file diff num"');
    expect(html).toContain('class="ln del"');
    expect(html).toContain('class="ln ins"');
  });
  it("renders terminals with dots, label and prompt lines", async () => {
    const html = await md(
      "```console\n$ ls\nout\n```",
      "src/content/articles/en/x.md",
    );
    expect(html).toContain('class="cb term"');
    expect(html).toContain('<span class="tt">Terminal</span>');
    expect(html).toContain('class="ln cmdl"');
    expect(html).toContain('class="ln o"');
    expect(html).toContain("Copy</span>");
  });
  it("fails the build on an unknown language", async () => {
    await expect(md("```nolang\nx\n```")).rejects.toThrow(
      /Unknown code language/,
    );
  });
  it("detects the page language from its path", () => {
    expect(localeOf("/x/src/content/notes/en/a.md")).toBe("en");
    expect(localeOf("/x/src/content/notes/fr/a.md")).toBe("fr");
  });
});

describe("headings, figures and quotes", () => {
  it("adds an ASCII id and a copy-link anchor to h2", async () => {
    const html = await md("## Épingler par empreinte");
    expect(html).toContain('<h2 id="epingler-par-empreinte" class="anc">');
    expect(html).toContain('href="#epingler-par-empreinte"');
    expect(html).toContain('data-copied="Lien copié"');
  });
  it("turns an image title into a caption", async () => {
    const html = await md('![Schéma](./a.png "Le pipeline.")');
    expect(html).toContain(
      '<figure class="fig"><img src="./a.png" alt="Schéma"><figcaption>Le pipeline.</figcaption></figure>',
    );
  });
  it("wraps tables for horizontal scrolling", async () => {
    expect(await md("| a |\n| - |\n| 1 |")).toContain(
      '<div class="tw" tabindex="0"><table>',
    );
  });
  it("moves a quote attribution into a footer", async () => {
    const html = await md("> Une phrase.\n>\n> — Quelqu'un");
    expect(html).toContain("<footer>Quelqu'un</footer>");
  });
});

describe("external links", () => {
  it("tells external links from the site's own", () => {
    expect(isExternal("https://vllm.ai/blog")).toBe(true);
    expect(isExternal("http://example.com")).toBe(true);
    expect(isExternal("https://stevecombat.fr/labs/x/")).toBe(false);
    expect(isExternal("https://www.stevecombat.fr/")).toBe(false);
    expect(isExternal("/labs/x/")).toBe(false);
    expect(isExternal("#fn-1")).toBe(false);
    expect(isExternal("mailto:a@b.c")).toBe(false);
  });
  it("opens an external link in a new tab with an arrow and a hidden label", async () => {
    const html = await md("Voir [vLLM](https://vllm.ai).");
    expect(html).toContain(
      '<a href="https://vllm.ai" target="_blank" rel="noopener">',
    );
    expect(html).toContain(
      '<span class="ext-arrow" aria-hidden="true">↗</span>',
    );
    expect(html).toContain(
      '<span class="visually-hidden"> (nouvel onglet)</span>',
    );
  });
  it("says new tab in English pages", async () => {
    const html = await md(
      "[vLLM](https://vllm.ai)",
      "src/content/articles/en/x.md",
    );
    expect(html).toContain("(new tab)");
  });
  it("leaves internal links, anchors and footnotes in the same tab", async () => {
    const html = await md(
      "## Titre\n\n[Lab](/labs/x/) et une note[^1].\n\n[^1]: Texte.",
    );
    expect(html).not.toContain("_blank");
    expect(html).not.toContain("ext-arrow");
  });
  it("gives timeline chips a new tab but no arrow", async () => {
    const html = await md(
      "> [!timeline] git log\n>\n> - juin 2023 · Naissance\n>   [blog](https://vllm.ai/blog)",
    );
    expect(html).toContain('target="_blank"');
    expect(html).not.toContain("ext-arrow");
  });
});

describe("mermaid theming", () => {
  it("replaces sentinel colours by CSS variables", () => {
    expect(themeSvgText("fill:#020202;stroke:#030303")).toBe(
      "fill:var(--mm-node);stroke:var(--mm-border)",
    );
  });
});

describe("content checks", () => {
  it("reports images without alt and fences without language", () => {
    const problems = checkMarkdown(
      "---\ntitle: x\n---\n![](a.png)\n```\ncode\n```\n<img src=a>",
    );
    expect(problems).toHaveLength(3);
  });
  it("requires an accessible title on Mermaid diagrams", () => {
    expect(
      checkMarkdown("```mermaid\nflowchart LR\n  A --> B\n```"),
    ).toHaveLength(1);
    expect(
      checkMarkdown(
        "```mermaid\nflowchart LR\n  accTitle: Flux\n  A --> B\n```",
      ),
    ).toEqual([]);
  });
  it("accepts correct content", () => {
    expect(checkMarkdown("![alt](a.png)\n```text\nok\n```")).toEqual([]);
  });
});

describe("French spacing", () => {
  async function spaced(source: string, path = "src/content/articles/fr/x.md") {
    const file = new VFile({ value: source, path });
    const out = await unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkRehype)
      .use(rehypeFrenchSpacing)
      .use(rehypeStringify)
      .process(file);
    return String(out);
  }

  it("sets no-break spaces before ; : ! ? and inside « »", () => {
    expect(frenchSpacing("Pourquoi ? Attention : oui ; non ! « mot »")).toBe(
      `Pourquoi${NNBSP}? Attention${NBSP}: oui${NNBSP}; non${NNBSP}! «${NBSP}mot${NBSP}»`,
    );
    expect(frenchSpacing("«mot»")).toBe(`«${NBSP}mot${NBSP}»`);
  });
  it("leaves alone what has no space: URLs, times, glued punctuation", () => {
    expect(frenchSpacing("https://example.com/a?b=c à 10:30, Attention:")).toBe(
      "https://example.com/a?b=c à 10:30, Attention:",
    );
  });
  it("is idempotent", () => {
    const once = frenchSpacing("Vraiment ? « oui » : non");
    expect(frenchSpacing(once)).toBe(once);
  });
  it("applies to French prose only, never to code", async () => {
    const html = await spaced(
      "Pourquoi **ça** ? Voir `a ? b : c` :\n\n```js\nx ? y : z;\n```",
    );
    expect(html).toContain(`<strong>ça</strong>${NNBSP}?`);
    expect(html).toContain("<code>a ? b : c</code>" + NBSP + ":");
    expect(html).toContain("x ? y : z;");
    const en = await spaced(
      "Why ? Because : yes",
      "src/content/articles/en/x.md",
    );
    expect(en).toContain("Why ? Because : yes");
  });
});
