// Keyword search over the static index (also used by the 404 page for nearby content).
export type SearchDoc = {
  /** Title */ t: string;
  /** Description */ d: string;
  /** Format label */ f: string;
  /** URL */ u: string;
  /** Tags */ g: string[];
};

/** Lower case, no accents, single spaces. */
export function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function tokens(s: string): string[] {
  return normalize(s)
    .split(" ")
    .filter((w) => w.length > 1);
}

/** Every query word must match (prefix match); title hits weigh more than tags and summary. */
export function searchDocs(
  docs: SearchDoc[],
  query: string,
  limit = 8,
): SearchDoc[] {
  const words = tokens(query);
  if (words.length === 0) return [];
  const scored: { doc: SearchDoc; score: number }[] = [];
  for (const doc of docs) {
    const fields = [
      { w: 3, toks: tokens(doc.t) },
      { w: 2, toks: doc.g.flatMap((g) => tokens(g)) },
      { w: 1, toks: tokens(doc.d) },
    ];
    let score = 0;
    let all = true;
    for (const q of words) {
      let best = 0;
      for (const f of fields) {
        if (f.toks.some((t) => t === q)) best = Math.max(best, f.w * 2);
        else if (f.toks.some((t) => t.startsWith(q)))
          best = Math.max(best, f.w);
      }
      if (best === 0) {
        all = false;
        break;
      }
      score += best;
    }
    if (all) scored.push({ doc, score });
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => s.doc);
}

/** Nearby content for a missing URL: words of the path matched against titles, tags and slugs. */
export function nearby(
  docs: SearchDoc[],
  path: string,
  limit = 5,
): SearchDoc[] {
  const words = tokens(decodeURIComponent(path).replace(/[/_-]+/g, " ")).filter(
    (w) =>
      ![
        "en",
        "articles",
        "notes",
        "labs",
        "dossiers",
        "series",
        "tags",
      ].includes(w),
  );
  if (words.length === 0) return [];
  return docs
    .map((doc) => {
      const hay = new Set([
        ...tokens(doc.t),
        ...tokens(doc.u),
        ...doc.g.flatMap((g) => tokens(g)),
      ]);
      const score = words.filter((w) =>
        [...hay].some((h) => h.startsWith(w) || w.startsWith(h)),
      ).length;
      return { doc, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.doc);
}
