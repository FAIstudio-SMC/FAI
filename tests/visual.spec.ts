import { mkdirSync } from "node:fs";
import path from "node:path";

import { test, type Browser, type Page } from "@playwright/test";

/*
 * Visual evidence for design review (not assertions). Writes to docs/evidence/v2/.
 * Static layout captures use reduced motion so the page is fully composed;
 * intro, cursor and footer captures use full motion.
 * Full-page captures use deviceScaleFactor 1: Chrome cannot render screenshots
 * taller than 16,384 device pixels, which would otherwise wrap the page.
 */
// V1 evidence is preserved in docs/evidence/v1 (git tag v1-baseline).
const OUT = path.join(process.cwd(), "docs", "evidence", "v2");
mkdirSync(OUT, { recursive: true });
const file = (name: string) => path.join(OUT, name);

test.describe.configure({ mode: "serial" });

async function staticPage(browser: Browser, width: number, height: number, dpr = 1) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: dpr,
    reducedMotion: "reduce",
    isMobile: width < 800,
    hasTouch: width < 800,
  });
  const page = await context.newPage();
  await page.goto("/", { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  return { context, page };
}

async function loadAllImages(page: Page) {
  await page.evaluate(async () => {
    document.querySelectorAll<HTMLImageElement>("img[loading=lazy]").forEach((img) => (img.loading = "eager"));
    await Promise.all([...document.images].map((img) => (img.complete ? null : img.decode().catch(() => null))));
  });
  await page.waitForLoadState("networkidle");
}

const VIEWPORTS = [
  { name: "desktop-1440x900", w: 1440, h: 900 },
  { name: "reference-1376x648", w: 1376, h: 648 },
  { name: "tablet-768x1024", w: 768, h: 1024 },
  { name: "mobile-390x844", w: 390, h: 844 },
  { name: "mobile-320x568", w: 320, h: 568 },
];

for (const vp of VIEWPORTS) {
  test(`first viewport ${vp.name}`, async ({ browser }) => {
    const { context, page } = await staticPage(browser, vp.w, vp.h, vp.w < 800 ? 2 : 1);
    await page.screenshot({ path: file(`first-${vp.name}.png`) });
    await context.close();
  });
}

for (const vp of [VIEWPORTS[0], VIEWPORTS[2], VIEWPORTS[3]]) {
  test(`full page ${vp.name}`, async ({ browser }) => {
    const { context, page } = await staticPage(browser, vp.w, vp.h, 1);
    await loadAllImages(page);
    await page.screenshot({ path: file(`full-${vp.name}.jpg`), fullPage: true, type: "jpeg", quality: 82 });
    await context.close();
  });
}

test("sections desktop-1440x900", async ({ browser }) => {
  const { context, page } = await staticPage(browser, 1440, 900, 1);
  for (const id of ["studio", "architecture", "interiors", "furniture", "consultation", "contact"]) {
    await page.evaluate((target) => document.getElementById(target)?.scrollIntoView({ block: "start" }), id);
    await page.waitForTimeout(500);
    await loadAllImages(page);
    await page.screenshot({ path: file(`section-${id}-1440x900.png`) });
  }
  await page.evaluate(() =>
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" as ScrollBehavior }),
  );
  await page.waitForTimeout(400);
  await page.screenshot({ path: file("section-footer-end-1440x900.png") });
  await context.close();
});

test("opening sequence checkpoints (timings approximate)", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto("/", { waitUntil: "commit" });
  await page.waitForFunction(() => document.querySelector("[data-intro-cover]"));
  await page.waitForTimeout(450);
  await page.screenshot({ path: file("intro-1-logo.png") });
  await page.waitForFunction(() => document.documentElement.dataset.intro === "running");
  // Wait until the cover is roughly half-way up, then capture.
  await page.waitForFunction(() => {
    const cover = document.querySelector<HTMLElement>("[data-intro-cover]");
    return cover ? cover.getBoundingClientRect().bottom < window.innerHeight * 0.6 : true;
  });
  await page.screenshot({ path: file("intro-2-cover-lifting.png") });
  await page.waitForFunction(() => document.documentElement.dataset.intro === "done", null, { timeout: 6000 });
  await page.screenshot({ path: file("intro-3-settled.png") });
  await context.close();
});

test("footer wordmark interaction", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto("/#contact");
  await page.evaluate(() =>
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" as ScrollBehavior }),
  );
  await page.waitForTimeout(800);
  const box = (await page.locator('footer svg[role="img"]').boundingBox())!;
  const clip = { x: 0, y: Math.max(0, box.y - 40), width: 1440, height: Math.min(900 - (box.y - 40), box.height + 80) };
  await page.screenshot({ path: file("footer-1-rest.png"), clip });
  const y = box.y + box.height * 0.55;
  for (let x = box.x; x < box.x + box.width * 0.62; x += 12) {
    await page.mouse.move(x, y + Math.sin(x / 70) * box.height * 0.18);
    await page.waitForTimeout(16);
  }
  await page.screenshot({ path: file("footer-2-moving.png"), clip });
  await page.waitForTimeout(700);
  await page.screenshot({ path: file("footer-3-resting.png"), clip });
  await page.mouse.move(box.x + box.width * 0.62, box.y - 200, { steps: 5 });
  await page.waitForTimeout(1100);
  await page.screenshot({ path: file("footer-4-after-exit.png"), clip });
  await context.close();
});

test("custom cursor on light, link and dark", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  await page.goto("/");
  await page.waitForFunction(() => document.documentElement.dataset.intro === "done", null, { timeout: 6000 });
  const sweep = async (x0: number, y0: number, x1: number, y1: number) => {
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      await page.mouse.move(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t + Math.sin(t * Math.PI * 2) * 36);
      await page.waitForTimeout(12);
    }
  };
  await sweep(260, 660, 620, 680);
  await page.screenshot({ path: file("cursor-1-light.png"), clip: { x: 420, y: 560, width: 260, height: 180 } });
  const nav = (await page.locator("header nav a").nth(1).boundingBox())!;
  await sweep(nav.x - 140, nav.y + 70, nav.x + nav.width / 2, nav.y + nav.height / 2);
  await page.waitForTimeout(250);
  await page.screenshot({ path: file("cursor-2-link.png"), clip: { x: nav.x - 60, y: 0, width: 260, height: 110 } });
  await page.evaluate(() => document.getElementById("architecture")?.scrollIntoView({ behavior: "instant" }));
  await page.waitForTimeout(900);
  await sweep(520, 300, 860, 320);
  await page.screenshot({ path: file("cursor-3-dark.png"), clip: { x: 680, y: 200, width: 260, height: 180 } });
  await context.close();
});
