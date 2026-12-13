/**
 * Before/after evidence capture (stills + real interaction videos).
 *
 *   node scripts/capture-evidence.mjs <outDir> [--base=http://localhost:3100] [--only=stills,opening,...]
 *
 * Scenarios
 *   stills    hero at 1440x900, 1376x648, 768x1024, 390x844, 320x568 (reduced motion = fully composed)
 *             + two gallery scroll positions at 1440x900
 *   opening   video of a fresh first visit (image cache warmed first, as a CDN would)
 *   gallery   video of wheel scrolling from the cover through the collage into the statement
 *   cursor    video of the custom cursor: curves, fast flicks, links, dark chapter, scroll, exit/re-entry
 *   footer    video of the footer wordmark: slow sweep, rest, reverse, vertical pass, exit, re-entry
 *
 * (The V2 masthead comparison stills, docs/evidence/v2/masthead-*.png, were
 * captured from a development-only switch that was removed once A was chosen.)
 *
 * Uses the locally installed Google Chrome (set PW_CHANNEL="" for bundled Chromium).
 */
import { mkdirSync, renameSync, rmSync } from "node:fs";
import path from "node:path";

import { chromium } from "@playwright/test";

const args = process.argv.slice(2);
const outDir = path.resolve(args.find((a) => !a.startsWith("--")) ?? "docs/evidence/capture");
const base = (args.find((a) => a.startsWith("--base="))?.slice(7) ?? "http://localhost:3100").replace(/\/$/, "");
const only = args.find((a) => a.startsWith("--only="))?.slice(7).split(",");
const channel = process.env.PW_CHANNEL ?? "chrome";
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch(channel ? { channel } : {});
const file = (name) => path.join(outDir, name);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function videoContext(name, viewport, extra = {}) {
  const dir = path.join(outDir, `.video-${name}`);
  const context = await browser.newContext({ viewport, recordVideo: { dir, size: viewport }, ...extra });
  const page = await context.newPage();
  return {
    context,
    page,
    async save() {
      const video = page.video();
      await context.close();
      const src = await video.path();
      renameSync(src, file(`${name}.webm`));
      rmSync(dir, { recursive: true, force: true });
      console.log(`  video ${name}.webm`);
    },
  };
}

async function settled(page) {
  await page
    .waitForFunction(() => !/pending|running/.test(document.documentElement.dataset.intro ?? ""), null, { timeout: 8000 })
    .catch(() => {});
}

async function glide(page, from, to, steps, curve = 0) {
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = from[0] + (to[0] - from[0]) * t;
    const y = from[1] + (to[1] - from[1]) * t + Math.sin(t * Math.PI) * curve;
    await page.mouse.move(x, y);
    await wait(16);
  }
}

const scenarios = {
  async stills() {
    const shots = [
      { name: "hero-desktop-1440x900", w: 1440, h: 900, dpr: 1 },
      { name: "hero-reference-1376x648", w: 1376, h: 648, dpr: 1 },
      { name: "hero-tablet-768x1024", w: 768, h: 1024, dpr: 1 },
      { name: "hero-mobile-390x844", w: 390, h: 844, dpr: 2 },
      { name: "hero-mobile-320x568", w: 320, h: 568, dpr: 2 },
    ];
    for (const s of shots) {
      const context = await browser.newContext({
        viewport: { width: s.w, height: s.h },
        deviceScaleFactor: s.dpr,
        reducedMotion: "reduce",
        isMobile: s.w < 800,
        hasTouch: s.w < 800,
      });
      const page = await context.newPage();
      await page.goto(`${base}/`, { waitUntil: "networkidle" });
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: file(`${s.name}.png`) });
      if (s.w === 1440) {
        for (const y of [620, 1150]) {
          await page.evaluate((top) => window.scrollTo({ top, behavior: "instant" }), y);
          await wait(400);
          await page.waitForLoadState("networkidle");
          await page.screenshot({ path: file(`gallery-desktop-scroll${y}.png`) });
        }
      }
      await context.close();
      console.log(`  still ${s.name}.png`);
    }
  },

  async opening() {
    const warm = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await (await warm.newPage()).goto(`${base}/`, { waitUntil: "networkidle" });
    await warm.close();
    const v = await videoContext("opening-1440x900", { width: 1440, height: 900 });
    await v.page.goto(`${base}/`, { waitUntil: "commit" });
    await wait(4200);
    await v.save();
  },

  async gallery() {
    const v = await videoContext("gallery-scroll-1440x900", { width: 1440, height: 900 });
    await v.page.goto(`${base}/`);
    await settled(v.page);
    await v.page.mouse.move(1180, 520);
    await wait(500);
    for (let i = 0; i < 40; i++) {
      await v.page.mouse.wheel(0, 90);
      await wait(70);
    }
    await wait(1200);
    await v.save();
  },

  async cursor() {
    const v = await videoContext("cursor-1440x900", { width: 1440, height: 900 });
    const { page } = v;
    await page.goto(`${base}/`);
    await settled(page);
    // Gentle curves over the ivory cover and the photograph.
    await glide(page, [180, 640], [700, 600], 40, -140);
    await glide(page, [700, 600], [1080, 760], 34, 120);
    // Fast flicks (straight-line artefacts would show here).
    await glide(page, [1080, 760], [260, 420], 6);
    await wait(300);
    await glide(page, [260, 420], [1200, 300], 5);
    await wait(400);
    // Hover navigation links.
    const links = await page.locator("header nav a").all();
    for (const link of links.slice(0, 3)) {
      const b = await link.boundingBox();
      if (b) await glide(page, [b.x - 60, b.y + 70], [b.x + b.width / 2, b.y + b.height / 2], 14, -30);
      await wait(350);
    }
    // Leave the window and re-enter elsewhere.
    await page.mouse.move(720, -40);
    await wait(500);
    await page.mouse.move(400, 500);
    await glide(page, [400, 500], [640, 520], 14, 40);
    // Scroll with a stationary pointer, then move on the dark chapter.
    await page.evaluate(() => document.getElementById("architecture")?.scrollIntoView({ behavior: "instant" }));
    await wait(700);
    await glide(page, [640, 520], [1100, 360], 34, -110);
    await glide(page, [1100, 360], [360, 640], 34, 140);
    await wait(700);
    await v.save();
  },

  async footer() {
    const v = await videoContext("footer-1440x900", { width: 1440, height: 900 });
    const { page } = v;
    await page.goto(`${base}/#contact`);
    await page.waitForLoadState("load");
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
    await wait(1000);
    const box = await page.locator('footer svg[role="img"]').boundingBox();
    const y = box.y + box.height * 0.55;
    await page.mouse.move(box.x - 40, y);
    await wait(400);
    // Slow sweep left to right with a gentle wave.
    await glide(page, [box.x, y], [box.x + box.width * 0.7, y], 110, box.height * 0.18);
    // Rest over one letter.
    await wait(1200);
    // Faster reverse.
    await glide(page, [box.x + box.width * 0.7, y - box.height * 0.15], [box.x + box.width * 0.25, y], 40);
    // Vertical pass through a letter.
    await glide(page, [box.x + box.width * 0.25, box.y - 20], [box.x + box.width * 0.25, box.y + box.height + 20], 30);
    // Exit upward, wait for decay, re-enter from the right.
    await glide(page, [box.x + box.width * 0.25, box.y + box.height + 20], [box.x + box.width * 0.3, box.y - 220], 12);
    await wait(1300);
    await glide(page, [box.x + box.width + 30, y], [box.x + box.width * 0.62, y - 10], 50, -40);
    await wait(1200);
    await v.save();
  },
};

for (const [name, run] of Object.entries(scenarios)) {
  if (only && !only.includes(name)) continue;
  console.log(`${name}…`);
  await run();
}
await browser.close();
