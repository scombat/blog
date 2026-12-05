// Thin reading progress bar at the top of articles, notes and labs.
export function readRatio(
  scrollY: number,
  viewport: number,
  total: number,
): number {
  const max = total - viewport;
  if (max <= 0) return 1;
  return Math.min(1, Math.max(0, scrollY / max));
}

export function initProgress() {
  const bar = document.querySelector<HTMLElement>("[data-progress]");
  if (!bar) return;
  let queued = false;
  const update = () => {
    queued = false;
    const r = readRatio(
      scrollY,
      innerHeight,
      document.documentElement.scrollHeight,
    );
    bar.style.setProperty("--read", String(r));
    bar.setAttribute("aria-valuenow", String(Math.round(r * 100)));
  };
  const onScroll = () => {
    if (!queued) {
      queued = true;
      requestAnimationFrame(update);
    }
  };
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", onScroll);
  update();
}
