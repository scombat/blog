// Search modal: ⌘K / Ctrl+K or the magnifier opens it; ↑↓ select, ↵ opens, Esc closes.
import { searchDocs, tokens, type SearchDoc } from "../lib/search";

let docs: Promise<SearchDoc[]> | undefined;
export function loadIndex(url: string): Promise<SearchDoc[]> {
  docs ??= fetch(url)
    .then((r) => (r.ok ? (r.json() as Promise<SearchDoc[]>) : []))
    .catch(() => []);
  return docs;
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** Wraps the query words found in `text` in <mark>. */
export function markWords(text: string, query: string): string {
  const words = tokens(query);
  let html = escapeHtml(text);
  for (const w of words) {
    html = html.replace(
      new RegExp(
        `(^|[^\\p{L}])(${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`,
        "giu",
      ),
      "$1<mark>$2</mark>",
    );
  }
  return html;
}

export function initSearch() {
  const ov = document.querySelector<HTMLElement>("[data-search]");
  if (!ov) return;
  const input = ov.querySelector<HTMLInputElement>("[data-search-input]");
  const list = ov.querySelector<HTMLUListElement>("[data-search-results]");
  const soon = ov.querySelector<HTMLElement>("[data-ai-soon]");
  if (!input || !list) return;
  let selected = 0;
  let lastFocus: Element | null = null;

  const items = () => [
    ...list.querySelectorAll<HTMLAnchorElement>("a[role=option]"),
  ];
  const select = (i: number) => {
    const all = items();
    if (all.length === 0) return;
    selected = (i + all.length) % all.length;
    all.forEach((li, k) =>
      li.setAttribute("aria-selected", String(k === selected)),
    );
    const cur = all[selected];
    if (cur) {
      input.setAttribute("aria-activedescendant", cur.id);
      cur.scrollIntoView({ block: "nearest" });
    }
  };

  const render = async () => {
    const q = input.value;
    const res = searchDocs(
      await loadIndex(ov.dataset["index"] ?? "/search-index.json"),
      q,
    );
    if (!q.trim()) {
      list.innerHTML = "";
      return;
    }
    list.innerHTML = res.length
      ? res
          .map(
            (d, i) =>
              `<li role="presentation"><a role="option" id="sr-${i}" aria-selected="${i === 0}" href="${escapeHtml(d.u)}" tabindex="-1"><span class="rt">${escapeHtml(d.f)}</span><span class="rti">${markWords(d.t, q)}</span><span class="rs">${markWords(d.d, q)}</span></a></li>`,
          )
          .join("")
      : `<li class="none" role="presentation">${escapeHtml(list.dataset["none"] ?? "")}</li>`;
    selected = 0;
    if (res.length) input.setAttribute("aria-activedescendant", "sr-0");
    else input.removeAttribute("aria-activedescendant");
  };

  const open = () => {
    lastFocus = document.activeElement;
    ov.hidden = false;
    document.body.style.overflow = "hidden";
    input.focus();
    input.select();
  };
  const close = () => {
    ov.hidden = true;
    document.body.style.overflow = "";
    if (lastFocus instanceof HTMLElement) lastFocus.focus();
  };

  document
    .querySelectorAll("[data-search-open]")
    .forEach((b) => b.addEventListener("click", open));
  ov.querySelector("[data-search-close]")?.addEventListener("click", close);
  ov.addEventListener("click", (e) => {
    if (e.target === ov) close();
  });
  input.addEventListener("input", () => void render());
  ov.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((b) =>
    b.addEventListener("click", () => {
      ov.querySelectorAll("[data-mode]").forEach((x) =>
        x.setAttribute("aria-pressed", String(x === b)),
      );
      if (soon) soon.hidden = b.dataset["mode"] !== "question";
      input.focus();
    }),
  );
  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (ov.hidden) open();
      else close();
      return;
    }
    if (ov.hidden) return;
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      select(selected + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      select(selected - 1);
    } else if (e.key === "Enter") {
      const a = items()[selected];
      if (a) {
        e.preventDefault();
        location.href = a.href;
      }
    } else if (e.key === "Tab") {
      // Keep focus inside the dialog.
      const focusables = [...ov.querySelectorAll<HTMLElement>("input, button")];
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    }
  });
}
