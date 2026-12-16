import { expect, test } from "@playwright/test";

test("theme toggle cycles system → light → dark and persists", async ({
  page,
}) => {
  await page.goto("/");
  const html = page.locator("html");
  const toggle = page.locator(".site-nav [data-theme-toggle]");
  await expect(html).toHaveAttribute("data-theme-pref", "system");
  await toggle.click();
  await expect(html).toHaveAttribute("data-theme", "light");
  await toggle.click();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await toggle.click();
  await expect(html).not.toHaveAttribute("data-theme", /.+/);
  await expect(html).toHaveAttribute("data-theme-pref", "system");
});

test("search: ⌘K opens, arrows select, Enter opens, Escape closes", async ({
  page,
}) => {
  await page.goto("/");
  await page.keyboard.press("ControlOrMeta+k");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await page.keyboard.type("approvisionnement");
  const options = page.locator(".results [role=option]");
  await expect(options.first()).toHaveAttribute("aria-selected", "true");
  const count = await options.count();
  expect(count).toBeGreaterThan(1);
  await page.keyboard.press("ArrowDown");
  await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.locator(".site-nav [data-search-open]").click();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/(articles|notes)\//);
});

test("search: question mode explains that it is not wired yet", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator(".site-nav [data-search-open]").click();
  await page.getByRole("button", { name: "Question (IA)" }).click();
  await expect(page.locator("[data-ai-soon]")).toBeVisible();
});

test("table of contents follows the scroll, last heading wins at the bottom", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto("/articles/durcir-un-pipeline-github-actions/");
  const toc = page.locator(".toc");
  await expect(toc).toBeVisible();
  await expect(toc.locator("li.on")).toHaveAttribute(
    "data-id",
    "pourquoi-les-tags-ne-suffisent-pas",
  );
  await page.locator("#isoler-les-pr-de-forks").scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 200);
  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  await expect(toc.locator("li.on")).toHaveAttribute("data-id", "bilan");
  await page.setViewportSize({ width: 1400, height: 1600 });
  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  await expect(toc.locator("li.on")).toHaveAttribute("data-id", "bilan");
});

test("copy buttons and heading anchors give feedback", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/articles/durcir-un-pipeline-github-actions/");
  const term = page.locator(".cb.term").first();
  await term.locator(".cp").click();
  await expect(term.locator(".cp")).toContainText("Copié");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "pnpm install --frozen-lockfile\npnpm ci",
  );
  const anchor = page.locator("#bilan .al");
  await anchor.click();
  await expect(anchor).toHaveClass(/ok/);
  await expect(page).toHaveURL(/#bilan$/);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(
    /#bilan$/,
  );
});

test("reading progress bar grows with the scroll", async ({ page }) => {
  await page.goto("/articles/durcir-un-pipeline-github-actions/");
  const bar = page.locator("[data-progress]");
  await expect(bar).toHaveAttribute("aria-valuenow", "0");
  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  await expect(bar).toHaveAttribute("aria-valuenow", "100");
});

test("404 page shows the path and nearby content", async ({ page }) => {
  const res = await page.goto("/articles/durcir-pipeline/");
  expect(res?.status()).toBe(404);
  await expect(page.locator(".term404")).toContainText(
    "/articles/durcir-pipeline/",
  );
  await expect(page.locator("[data-404-nearby] a").first()).toHaveText(
    "Durcir un pipeline GitHub Actions",
  );
});

test("mobile menu opens and closes @mobile @mobile-only", async ({ page }) => {
  await page.goto("/");
  const btn = page.locator("[data-menu]");
  await expect(btn).toBeVisible();
  await expect(page.locator(".site-nav")).toBeHidden();
  await btn.click();
  await expect(btn).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(".panel a").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(btn).toHaveAttribute("aria-expanded", "false");
});

test("episode cards take at most a third of the width (half on phones) @mobile", async ({
  page,
}) => {
  await page.goto("/articles/durcir-un-pipeline-github-actions/");
  const card = page.locator(".pn a").first();
  const box = await card.boundingBox();
  const width = page.viewportSize()?.width ?? 0;
  expect(box).not.toBeNull();
  expect((box?.width ?? 0) / width).toBeLessThanOrEqual(
    width < 640 ? 0.5 : 0.34,
  );
});

test("footer links to Google preferred sources in both languages", async ({
  page,
}) => {
  const href = "https://www.google.com/preferences/favorites?q=stevecombat.fr";
  for (const [path, label] of [
    ["/", "Ajouter comme source préférée sur Google"],
    ["/en/", "Add as a preferred source on Google"],
  ] as const) {
    await page.goto(path);
    const link = page.locator(".site-footer .source-pill");
    await expect(link).toHaveAttribute("href", href);
    await expect(link).toHaveText(label);
  }
});

test("footer social links share one vertical centre", async ({ page }) => {
  await page.goto("/");
  const boxes = await page.locator(".socials a").evaluateAll((links) =>
    links
      .map((a) => a.getBoundingClientRect())
      .map((r) => ({
        height: r.height,
        centre: r.top + r.height / 2,
      })),
  );
  expect(boxes.length).toBeGreaterThan(1);
  for (const box of boxes) {
    expect(box.height).toBe(18);
    expect(Math.abs(box.centre - boxes[0]!.centre)).toBeLessThanOrEqual(0.5);
  }
});
