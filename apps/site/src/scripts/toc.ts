// Scroll spy for the `grep '^## '` table of contents.
// The active section is the last heading above 40 % of the viewport; at the bottom of the
// page, the last heading visible on screen wins (validated behaviour).
export function activeIndex(
  tops: number[],
  viewport: number,
  atEnd: boolean,
): number {
  const limit = viewport * 0.4;
  let k = 0;
  tops.forEach((top, i) => {
    if (top <= limit) k = i;
  });
  if (atEnd) {
    tops.forEach((top, i) => {
      if (top < viewport) k = i;
    });
  }
  return k;
}

export function initToc() {
  const toc = document.querySelector<HTMLElement>("[data-toc]");
  if (!toc) return;
  const items = [...toc.querySelectorAll<HTMLLIElement>("li[data-id]")];
  const heads = items
    .map((li) => document.getElementById(li.dataset["id"] ?? ""))
    .filter((h): h is HTMLElement => h !== null);
  if (heads.length !== items.length || heads.length === 0) return;
  let queued = false;
  const spy = () => {
    queued = false;
    const atEnd =
      innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
    const k = activeIndex(
      heads.map((h) => h.getBoundingClientRect().top),
      innerHeight,
      atEnd,
    );
    items.forEach((li, i) => {
      li.classList.toggle("on", i === k);
      const a = li.querySelector("a");
      if (i === k) a?.setAttribute("aria-current", "location");
      else a?.removeAttribute("aria-current");
    });
  };
  const queue = () => {
    if (!queued) {
      queued = true;
      requestAnimationFrame(spy);
    }
  };
  addEventListener("scroll", queue, { passive: true });
  addEventListener("resize", queue);
  spy();
}
