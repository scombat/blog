// Open Graph cards (O1, dark): kicker, big title with optional highlight and automatic size,
// `steve@combat:~$` and stevecombat.fr at the bottom. Rendered at build with Satori + resvg.
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import satori from "satori";
import { Resvg } from "@resvg/resvg-js";
import { splitHighlight } from "./highlight";

const require = createRequire(import.meta.url);
const font = (pkg: string, file: string) =>
  readFile(require.resolve(`@fontsource/${pkg}/files/${file}`));

let fonts:
  | Promise<
      { name: string; data: Buffer; weight: 400 | 600 | 800 | 500 | 700 }[]
    >
  | undefined;
function loadFonts() {
  fonts ??= Promise.all([
    font("inter", "inter-latin-400-normal.woff").then((data) => ({
      name: "Inter",
      data,
      weight: 400 as const,
    })),
    font("inter", "inter-latin-800-normal.woff").then((data) => ({
      name: "Inter",
      data,
      weight: 800 as const,
    })),
    font("jetbrains-mono", "jetbrains-mono-latin-500-normal.woff").then(
      (data) => ({ name: "Mono", data, weight: 500 as const }),
    ),
    font("jetbrains-mono", "jetbrains-mono-latin-700-normal.woff").then(
      (data) => ({ name: "Mono", data, weight: 700 as const }),
    ),
  ]);
  return fonts;
}

const C = {
  bg: "#171717",
  text: "#F2F2F2",
  text2: "#B8B8B8",
  text3: "#8F8F8F",
  hl: "#7C3AED",
};

/** Title size from its length, so that every title fits in the card. */
export function titleSize(title: string): number {
  const n = title.length;
  if (n <= 28) return 84;
  if (n <= 48) return 76;
  if (n <= 70) return 64;
  if (n <= 95) return 54;
  return 46;
}

type Node = {
  type: string;
  props: Record<string, unknown> & { children?: unknown };
};
const el = (
  type: string,
  style: Record<string, unknown>,
  children?: unknown,
): Node => ({
  type,
  props: { style, children },
});

function titleNodes(
  title: string,
  highlight: string | undefined,
  size: number,
): Node[] {
  const parts = splitHighlight(title, highlight);
  // Words split on normal spaces only: a no-break space keeps "Pourquoi ?" together.
  // Inter has no narrow no-break space glyph (U+202F): a no-break space stands in.
  const words = (s: string) =>
    s
      .replace(/\u202f/g, "\u00a0")
      .split(/([ \t\r\n]+)/)
      .filter((w) => w.trim());
  const plain = (w: string) => el("span", { marginRight: size * 0.26 }, w);
  const marked = (w: string) =>
    el(
      "span",
      { position: "relative", display: "flex", marginRight: size * 0.26 },
      [
        el("span", {
          position: "absolute",
          left: -size * 0.14,
          right: -size * 0.14,
          top: size * 0.16,
          bottom: size * 0.06,
          background: C.hl,
          borderRadius: `${size * 0.35}px ${size * 0.15}px ${size * 0.4}px ${size * 0.12}px`,
          transform: "rotate(-2.5deg)",
        }),
        el("span", { position: "relative" }, w),
      ],
    );
  return [
    ...words(parts.before).map(plain),
    ...(parts.mark ? words(parts.mark).map(marked) : []),
    ...words(parts.after).map(plain),
  ];
}

export async function renderOg(opts: {
  kicker: string;
  title: string;
  highlight?: string | undefined;
}) {
  const size = titleSize(opts.title);
  const tree = el(
    "div",
    {
      width: 1200,
      height: 630,
      display: "flex",
      flexDirection: "column",
      padding: "72px 80px",
      background: C.bg,
      color: C.text,
      fontFamily: "Inter",
    },
    [
      el(
        "div",
        {
          fontSize: 26,
          letterSpacing: "0.08em",
          textTransform: "uppercase",
          color: C.text3,
          marginBottom: 28,
        },
        opts.kicker,
      ),
      el(
        "div",
        {
          display: "flex",
          flexWrap: "wrap",
          fontSize: size,
          lineHeight: 1.08,
          fontWeight: 800,
          letterSpacing: "-0.02em",
          maxWidth: 1040,
        },
        titleNodes(opts.title, opts.highlight, size),
      ),
      el(
        "div",
        {
          marginTop: "auto",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          fontSize: 28,
          color: C.text2,
        },
        [
          el("div", { display: "flex", fontFamily: "Mono" }, [
            el("span", { color: C.text, fontWeight: 700 }, "steve"),
            el("span", {}, "@"),
            el("span", { color: C.text, fontWeight: 700 }, "combat"),
            el("span", {}, ":~$"),
          ]),
          el("span", {}, "stevecombat.fr"),
        ],
      ),
    ],
  );
  // Satori's types expect React elements; the plain object tree is what it consumes.
  const svg = await satori(tree as unknown as Parameters<typeof satori>[0], {
    width: 1200,
    height: 630,
    fonts: await loadFonts(),
  });
  return new Resvg(svg, { fitTo: { mode: "width", value: 1200 } })
    .render()
    .asPng();
}
