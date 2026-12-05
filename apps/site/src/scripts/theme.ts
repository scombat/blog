// 3-state theme toggle: system → light → dark → system. Saved in localStorage.
export type ThemePref = "system" | "light" | "dark";
const ORDER: ThemePref[] = ["system", "light", "dark"];

export function nextPref(p: ThemePref): ThemePref {
  return ORDER[(ORDER.indexOf(p) + 1) % ORDER.length] as ThemePref;
}

function apply(p: ThemePref) {
  const d = document.documentElement;
  d.dataset["themePref"] = p;
  if (p === "system") delete d.dataset["theme"];
  else d.dataset["theme"] = p;
  try {
    localStorage.setItem("theme", p);
  } catch {
    /* private mode: the choice lasts for this page only */
  }
  document.querySelectorAll<HTMLElement>("[data-theme-toggle]").forEach((b) => {
    const labels = JSON.parse(b.dataset["labels"] ?? "{}") as Record<
      string,
      string
    >;
    b.setAttribute("aria-label", `${labels["label"]} : ${labels[p]}`);
  });
}

export function initTheme() {
  const current =
    (document.documentElement.dataset["themePref"] as ThemePref) || "system";
  apply(current);
  document.querySelectorAll("[data-theme-toggle]").forEach((b) =>
    b.addEventListener("click", () => {
      const p =
        (document.documentElement.dataset["themePref"] as ThemePref) ||
        "system";
      apply(nextPref(p));
    }),
  );
}
