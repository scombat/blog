// Internal links between pieces of content: backlinks ("Cité dans") and related
// content ("Voir aussi"), both computed at build time.

export type LinkNode = {
  /** Unique key, e.g. "articles/fr/my-slug". */
  key: string;
  /** Public path, e.g. "/articles/my-slug/". */
  path: string;
  locale: string;
  slug: string;
  tags: readonly string[];
  related: readonly string[];
  date: Date;
  body: string;
};

/** Paths of internal links found in Markdown/MDX source (`](/…/)` and `href="/…/"`). */
export function extractInternalPaths(body: string): Set<string> {
  const out = new Set<string>();
  const re = /\]\((\/[^)\s#?]*)[^)]*\)|href=["'](\/[^"'#?]*)[^"']*["']/g;
  for (const m of body.matchAll(re)) {
    let p = (m[1] ?? m[2]) as string;
    if (!p.endsWith("/")) p += "/";
    out.add(p);
  }
  return out;
}

/** For each node path, the nodes (same language) that link to it, newest first. */
export function computeBacklinks<T extends LinkNode>(
  nodes: readonly T[],
): Map<string, T[]> {
  const byPath = new Map<string, T[]>();
  for (const n of nodes) byPath.set(n.path, []);
  for (const from of nodes) {
    for (const p of extractInternalPaths(from.body)) {
      if (p === from.path) continue;
      const list = byPath.get(p);
      if (list && !list.includes(from)) list.push(from);
    }
  }
  for (const list of byPath.values()) list.sort((a, b) => +b.date - +a.date);
  return byPath;
}

/**
 * "Voir aussi": the explicit `related` slugs first, then pieces sharing the most tags
 * (ties broken by date, newest first). Same language only.
 */
export function computeRelated<T extends LinkNode>(
  node: T,
  all: readonly T[],
  limit = 3,
): T[] {
  const pool = all.filter(
    (n) => n.locale === node.locale && n.key !== node.key,
  );
  const explicit = node.related
    .map((slug) => pool.find((n) => n.slug === slug))
    .filter((n): n is T => Boolean(n));
  if (explicit.length >= limit) return explicit.slice(0, limit);
  const scored = pool
    .filter((n) => !explicit.includes(n))
    .map((n) => ({
      n,
      score: n.tags.filter((t) => node.tags.includes(t)).length,
    }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || +b.n.date - +a.n.date)
    .map((x) => x.n);
  return [...explicit, ...scored].slice(0, limit);
}
