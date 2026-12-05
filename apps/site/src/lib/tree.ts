// Terminal-style trees (`tree dossiers/…`, `grep '^## '`).
// Connectors are computed AFTER filtering, so the last visible item always gets `└──`,
// even when planned episodes are hidden (rule validated by Steve).

export type TreeLine<T> = {
  item: T;
  connector: "├── " | "└── ";
  last: boolean;
};

export function treeLines<T>(
  items: readonly T[],
  visible: (item: T) => boolean = () => true,
) {
  const shown = items.filter(visible);
  return shown.map<TreeLine<T>>((item, i) => {
    const last = i === shown.length - 1;
    return { item, connector: last ? "└── " : "├── ", last };
  });
}
