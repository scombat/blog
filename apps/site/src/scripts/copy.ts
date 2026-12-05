// Copy buttons of code blocks, and heading anchors (copy the section link).
async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    /* clipboard unavailable (insecure context): the visual feedback still shows */
  }
}

/** Text copied from a code block: commands and code, never terminal output or deleted lines. */
export function codeToCopy(
  lines: { text: string; classes: string[] }[],
): string {
  return lines
    .filter((l) => !l.classes.includes("o") && !l.classes.includes("del"))
    .map((l) => l.text)
    .join("\n");
}

export function initCopy() {
  document.addEventListener("click", (e) => {
    const target = e.target as Element | null;
    const btn = target?.closest<HTMLButtonElement>(".cp");
    if (btn) {
      const fig = btn.closest("figure");
      if (!fig) return;
      const lines = [...fig.querySelectorAll<HTMLElement>(".ln")].map((l) => ({
        text: l.textContent ?? "",
        classes: [...l.classList],
      }));
      void copyText(codeToCopy(lines));
      const label = btn.querySelector("span");
      btn.classList.add("done");
      if (label) label.textContent = btn.dataset["copied"] ?? "";
      setTimeout(() => {
        btn.classList.remove("done");
        if (label) label.textContent = btn.dataset["copy"] ?? "";
      }, 1500);
      return;
    }
    const anchor = target?.closest<HTMLAnchorElement>("a.al");
    if (anchor) {
      e.preventDefault();
      const url = new URL(anchor.getAttribute("href") ?? "", location.href);
      history.replaceState(null, "", url.hash);
      anchor.closest(".anc")?.scrollIntoView();
      void copyText(url.href);
      anchor.classList.add("ok");
      setTimeout(() => anchor.classList.remove("ok"), 1400);
    }
  });
}
