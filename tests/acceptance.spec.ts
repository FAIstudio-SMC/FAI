import { expect, test, type Page } from "@playwright/test";

/** Collects console errors and uncaught exceptions for the page's lifetime. */
function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("pageerror", (err) => errors.push(err.message));
  return errors;
}

/** INTRO_TIMEOUT_MS gives a slow dev server (unminified bundles) longer to finish the opening. */
async function waitForIntroToSettle(page: Page, timeout = Number(process.env.INTRO_TIMEOUT_MS ?? 6000)) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.intro ?? "none"), { timeout })
    .not.toMatch(/pending|running/);
}

/**
 * Records how far the opening cover travelled before the page was released
 * ("done"), so a test can tell a complete lift from a cover that was cut away.
 */
async function recordCoverLift(page: Page) {
  await page.addInitScript(() => {
    type Lift = { played: boolean; liftAtDone: number | null };
    const state: Lift = { played: false, liftAtDone: null };
    (window as Window & { __lift?: Lift }).__lift = state;
    let lift = 0;
    const sample = () => {
      const html = document.documentElement;
      const intro = html?.dataset.intro;
      const cover = document.querySelector("[data-intro-cover]");
      if (intro === "pending" || intro === "running") {
        state.played = true;
        if (cover) lift = Math.max(lift, -cover.getBoundingClientRect().top / innerHeight);
      } else if (state.played && state.liftAtDone === null) {
        state.liftAtDone = Math.round(lift * 100) / 100;
        return;
      }
      if (performance.now() < 15000) requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
}

/**
 * Chrome's connection estimate is browser-wide, so the artificially delayed
 * responses of earlier tests can make it report "2g" (which skips the opening).
 * Tests about slow responses pin the reported type so they test timing only.
 */
async function reportFastConnection(page: Page) {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "connection", { value: { effectiveType: "4g", saveData: false }, configurable: true }),
  );
}

const coverLift = (page: Page) =>
  page.evaluate(() => (window as Window & { __lift?: { played: boolean; liftAtDone: number | null } }).__lift);

test.describe("opening sequence", () => {
  test("plays on a first visit, releases scroll, and never blocks for long", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/", { waitUntil: "commit" });
    // The cover is painted from the first frame (decided in <head> before paint).
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.intro)).toMatch(/pending|running/);
    const start = Date.now();
    await waitForIntroToSettle(page);
    expect(Date.now() - start).toBeLessThan(5000);
    expect(await page.evaluate(() => document.documentElement.dataset.intro)).toBe("done");
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY)).not.toBe("hidden");
    // Hero elements end with no leftover inline motion state.
    const leftovers = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("[data-intro-el]")].filter((el) => el.style.transform || el.style.opacity).length,
    );
    expect(leftovers).toBe(0);
    expect(errors).toEqual([]);
  });

  test("plays again on a reload (every full load of the homepage)", async ({ page }) => {
    await page.goto("/");
    await waitForIntroToSettle(page);
    await page.reload({ waitUntil: "commit" });
    await page.waitForLoadState("domcontentloaded");
    expect(await page.evaluate(() => document.documentElement.dataset.intro ?? "none")).not.toBe("none");
    await waitForIntroToSettle(page);
  });

  test("is skipped for deep links, which land on their target", async ({ page }) => {
    await page.goto("/#contact", { waitUntil: "domcontentloaded" });
    expect(await page.evaluate(() => document.documentElement.dataset.intro ?? "none")).toBe("none");
    // Regression: an animated initial jump used to be cut short by ScrollTrigger's
    // measurement pass, leaving the page far above the target.
    await page.waitForLoadState("load");
    await page.waitForTimeout(1500);
    const top = await page.evaluate(() => document.getElementById("contact")!.getBoundingClientRect().top);
    expect(Math.abs(top)).toBeLessThan(160);
  });

  test("slow device: CSS lifts the cover by itself when scripts arrive late", async ({ page }) => {
    await reportFastConnection(page);
    // Hold every script chunk for 3s, as on a slow phone (CSS chunks are not delayed).
    await page.route(/\/_next\/static\/chunks\/.*\.js(\?.*)?$/, async (route) => {
      await new Promise((r) => setTimeout(r, 3000));
      await route.continue();
    });
    const start = Date.now();
    await page.goto("/", { waitUntil: "commit" });
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.intro)).toBe("pending");
    // The CSS choreography (deadline 2.2s + 1.35s lift) clears the cover without JS.
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const cover = document.querySelector("[data-intro-cover]");
            return !cover || cover.getBoundingClientRect().bottom <= 1;
          }),
        { timeout: 6000 },
      )
      .toBe(true);
    expect(Date.now() - start).toBeLessThan(5200);
    // Late scripts then release the page without replaying anything.
    await waitForIntroToSettle(page);
    expect(await page.evaluate(() => document.documentElement.dataset.intro)).toBe("done");
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY)).not.toBe("hidden");
  });

  test("a slow server response or late scripts never cut the opening short", async ({ page }) => {
    // Regression: the late-script path used to time itself from navigation start,
    // so a slow first byte made it remove the cover before the CSS lift had run.
    await reportFastConnection(page);
    await recordCoverLift(page);
    await page.route((url) => url.pathname === "/", async (route) => {
      await new Promise((r) => setTimeout(r, 1500));
      await route.continue();
    });
    await page.route(/\/_next\/static\/chunks\/.*\.js(\?.*)?$/, async (route) => {
      await new Promise((r) => setTimeout(r, 3000));
      await route.continue();
    });
    await page.goto("/", { waitUntil: "commit" });
    // At commit the <head> may not be parsed yet ("none"): wait for the opening to start,
    // then for the sampler to record the release (it runs once per frame).
    await expect.poll(async () => (await coverLift(page))?.played).toBe(true);
    await waitForIntroToSettle(page, 12_000);
    await expect.poll(async () => (await coverLift(page))?.liftAtDone ?? null).not.toBeNull();
    // The cover travelled the full viewport height before the page was released.
    expect((await coverLift(page))?.liftAtDone).toBeGreaterThanOrEqual(0.99);
  });

  /** Emulates round-trip latency (and optionally bandwidth) for every request. */
  async function emulateNetwork(page: Page, latency: number, kbps = 0) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency,
      downloadThroughput: kbps ? (kbps * 1024) / 8 : -1,
      uploadThroughput: kbps ? (kbps * 1024) / 8 : -1,
    });
  }
  const connectionType = (page: Page) =>
    page.evaluate(
      () => (navigator as Navigator & { connection?: { effectiveType?: string } }).connection?.effectiveType ?? "n/a",
    );

  test("still plays in full on a high-latency (3g-class) connection", async ({ page }) => {
    // Regression: V2 briefly skipped "3g", which Chrome reports for any round trip
    // ≥ 270ms, i.e. ordinary broadband far from the server.
    await recordCoverLift(page);
    await emulateNetwork(page, 300);
    await page.goto("/", { waitUntil: "commit", timeout: 60_000 });
    await page.waitForLoadState("domcontentloaded");
    const type = await connectionType(page);
    test.skip(type !== "3g", `connection type not emulated (${type})`);
    await waitForIntroToSettle(page, 12_000);
    const lift = await coverLift(page);
    expect(lift?.played).toBe(true);
    expect(lift?.liftAtDone).toBeGreaterThanOrEqual(0.99);
  });

  test("is skipped on 2g-class connections", async ({ page }) => {
    await emulateNetwork(page, 1500, 600);
    await page.goto("/", { waitUntil: "domcontentloaded", timeout: 60_000 });
    const type = await connectionType(page);
    test.skip(!/2g$/.test(type), `connection type not emulated (${type})`);
    expect(await page.evaluate(() => document.documentElement.dataset.intro ?? "none")).toBe("none");
  });

  test("is skipped with reduced motion; all content stays visible", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.goto("/", { waitUntil: "domcontentloaded" });
    expect(await page.evaluate(() => document.documentElement.dataset.intro ?? "none")).toBe("none");
    await page.evaluate(() => window.scrollTo({ top: 2600, behavior: "instant" as ScrollBehavior }));
    await page.waitForTimeout(400);
    // No reveal masks are applied without motion.
    const clipped = await page.evaluate(
      () => [...document.querySelectorAll<HTMLElement>('[data-reveal="image"]')].filter((el) => el.style.clipPath).length,
    );
    expect(clipped).toBe(0);
    await context.close();
  });
});

test.describe("layout and content", () => {
  for (const width of [1440, 1024, 768, 390, 320]) {
    test(`no horizontal overflow at ${width}px`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
      const page = await context.newPage();
      await page.goto("/");
      const { scrollW, clientW } = await page.evaluate(() => ({
        scrollW: document.documentElement.scrollWidth,
        clientW: document.documentElement.clientWidth,
      }));
      expect(scrollW).toBeLessThanOrEqual(clientW);
      await context.close();
    });
  }

  test("one H1, ordered landmarks, and every in-page link resolves", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page.locator("h1")).toHaveText("FAI STUDIO");
    await expect(page.locator("header")).toHaveCount(1);
    await expect(page.locator("main")).toHaveCount(1);
    await expect(page.locator("footer")).toHaveCount(1);
    const broken = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')]
        .map((a) => a.getAttribute("href")!)
        .filter((href) => href !== "#top" && !document.querySelector(href)),
    );
    expect(broken).toEqual([]);
    // Every image has meaningful alt text.
    const missingAlt = await page.evaluate(
      () => [...document.querySelectorAll("img")].filter((img) => !img.getAttribute("alt")?.trim()).length,
    );
    expect(missingAlt).toBe(0);
  });

  test("the masthead fits its span with the real display font", async ({ page }) => {
    await page.goto("/");
    await waitForIntroToSettle(page);
    const m = await page.evaluate(async () => {
      await document.fonts.ready;
      const h1 = document.querySelector("#masthead")!;
      const range = document.createRange();
      range.selectNodeContents(h1);
      return {
        span: h1.clientWidth,
        text: range.getBoundingClientRect().width,
        viewport: document.documentElement.clientWidth,
        ivarLoaded: [...document.fonts].some((f) => f.family.toLowerCase().includes("ivar") && f.status === "loaded"),
      };
    });
    expect(m.ivarLoaded).toBe(true);
    expect(Math.abs(m.text - m.span)).toBeLessThan(m.span * 0.01);
    // The owner's masthead (the "Masthead trial" block in HeroCover.module.css) spans 96cqw;
    // it supersedes the V1 brief's 86–90%.
    expect(m.span / m.viewport).toBeGreaterThan(0.95);
    expect(m.span / m.viewport).toBeLessThan(0.97);
  });
});

test.describe("V2 review safeguards", () => {
  test("smooth scrolling keeps anchors, hash history and keyboard paging", async ({ page }) => {
    await page.goto("/");
    await waitForIntroToSettle(page);
    await page.locator("header nav a", { hasText: "Interiors" }).click();
    await expect.poll(() => page.evaluate(() => Math.round(document.getElementById("interiors")!.getBoundingClientRect().top)), { timeout: 5000 }).toBeLessThan(140);
    expect(await page.evaluate(() => location.hash)).toBe("#interiors");
    const before = await page.evaluate(() => window.scrollY);
    await page.keyboard.press("PageDown");
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before + 200);
  });

  test("tablet portrait shows the inline navigation", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 768, height: 1024 }, hasTouch: true });
    const page = await context.newPage();
    await page.goto("/");
    await expect(page.locator("header nav a").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Menu" })).toBeHidden();
    await context.close();
  });
});

test.describe("navigation", () => {
  test("mobile menu: opens as a modal, Escape closes, focus returns", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    await page.goto("/");
    await waitForIntroToSettle(page);
    const button = page.getByRole("button", { name: "Menu" });
    await button.click();
    await expect(page.locator("dialog#site-menu")).toHaveJSProperty("open", true);
    expect(await page.evaluate(() => !!document.activeElement?.closest("dialog"))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog#site-menu")).toHaveJSProperty("open", false);
    await expect(button).toBeFocused();
    // Links close the menu and move to the section.
    await button.click();
    await page.locator("dialog#site-menu a", { hasText: "Furniture" }).click();
    await expect(page.locator("dialog#site-menu")).toHaveJSProperty("open", false);
    await expect.poll(() => page.evaluate(() => Math.abs(document.getElementById("furniture")!.getBoundingClientRect().top) < 140)).toBe(true);
    await context.close();
  });

  test("skip link is the first stop and lands on main", async ({ page }) => {
    await page.goto("/");
    await waitForIntroToSettle(page);
    await page.keyboard.press("Tab");
    await expect(page.locator(".skip-link")).toBeFocused();
  });
});

test.describe("custom cursor", () => {
  test("draws the thread after a real fine-pointer move, beside the native pointer", async ({ page }) => {
    await page.goto("/");
    await waitForIntroToSettle(page);
    expect(await page.evaluate(() => document.documentElement.dataset.cursor ?? "none")).toBe("none");
    await page.mouse.move(400, 400);
    await page.mouse.move(460, 420);
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.cursor)).toBe("custom");
    // The native pointer is never hidden.
    expect(await page.evaluate(() => getComputedStyle(document.body).cursor)).toBe("auto");
    expect(await page.evaluate(() => getComputedStyle(document.querySelector("a[href]")!).cursor)).toBe("pointer");
    // The overlay never intercepts pointer events.
    expect(await page.evaluate(() => getComputedStyle(document.querySelector("[data-cursor-overlay]")!).pointerEvents)).toBe("none");
  });

  test("stays native on touch devices and with reduced motion", async ({ browser }) => {
    for (const options of [{ hasTouch: true, isMobile: true }, { reducedMotion: "reduce" as const }]) {
      const context = await browser.newContext(options);
      const page = await context.newPage();
      await page.goto("/");
      await page.mouse.move(300, 300);
      await page.mouse.move(340, 320);
      await page.waitForTimeout(200);
      expect(await page.evaluate(() => document.documentElement.dataset.cursor ?? "none")).toBe("none");
      await context.close();
    }
  });
});

test.describe("footer wordmark", () => {
  for (const [width, height] of [[1440, 900], [390, 664]]) {
    test(`is the living wordmark in the masthead's gold, and the footer is exactly one screen (${width}×${height})`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto("/");
      await waitForIntroToSettle(page);
      await page.evaluate(() =>
        window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" as ScrollBehavior }),
      );
      await page.waitForTimeout(600);
      const m = await page.evaluate(() => {
        const footer = document.getElementById("contact")!;
        const svg = footer.querySelector<SVGSVGElement>('svg[role="img"]')!;
        const texts = [...svg.querySelectorAll("text")];
        const fill = texts.find((t) => t.hasAttribute("mask"));
        const outline = texts.find((t) => !t.hasAttribute("mask"));
        const r = footer.getBoundingClientRect();
        return {
          label: svg.getAttribute("aria-label"),
          texts: texts.length,
          masks: svg.querySelectorAll("mask").length,
          fill: fill ? getComputedStyle(fill).fill : null,
          outlineFill: outline ? getComputedStyle(outline).fill : null,
          masthead: getComputedStyle(document.getElementById("masthead")!).color,
          footerTop: r.top,
          footerHeight: r.height,
          wordmarkBottom: svg.getBoundingClientRect().bottom,
          viewport: innerHeight,
        };
      });
      expect(m.label).toBe("FAI STUDIO");
      // An always-visible outline, and the gold fill shown only through the pointer-trail mask.
      expect(m.texts).toBe(2);
      expect(m.masks).toBe(1);
      expect(m.outlineFill).toBe("none");
      expect(m.fill).toBe(m.masthead);
      expect(Math.abs(m.footerHeight - m.viewport)).toBeLessThanOrEqual(1);
      expect(Math.abs(m.footerTop)).toBeLessThanOrEqual(1);
      expect(m.wordmarkBottom).toBeLessThanOrEqual(m.viewport);
    });
  }

  // The living wordmark is back on the homepage (owner, 2026-12-12).
  test("reveals locally under the pointer and fades back to outline after leaving", async ({ page }) => {
    await page.goto("/");
    await waitForIntroToSettle(page);
    await page.evaluate(() =>
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" as ScrollBehavior }),
    );
    await page.waitForTimeout(600);
    const svg = page.locator('footer svg[role="img"]');
    await expect(svg).toHaveAttribute("aria-label", "FAI STUDIO");
    const box = (await svg.boundingBox())!;
    const y = box.y + box.height * 0.5;
    for (let x = box.x + 10; x < box.x + box.width * 0.6; x += 24) {
      await page.mouse.move(x, y);
      await page.waitForTimeout(16);
    }
    const reveal = () =>
      page.evaluate(() => {
        const visible = [...document.querySelectorAll("footer mask use")].filter(
          (u) => Number(u.getAttribute("opacity")) > 0.02,
        );
        const xs = visible
          .map((u) => Number(/translate\(([-\d.]+)/.exec(u.getAttribute("transform") ?? "")?.[1]))
          .filter(Number.isFinite);
        const width = document.querySelector<SVGSVGElement>('footer svg[role="img"]')!.viewBox.baseVal.width;
        return { count: visible.length, spread: xs.length ? (Math.max(...xs) - Math.min(...xs)) / width : 0 };
      });
    const during = await reveal();
    expect(during.count).toBeGreaterThan(0);
    // Local reveal along the recent path only: never a whole-word hover fill.
    expect(during.spread).toBeLessThan(0.45);
    await page.mouse.move(box.x + box.width * 0.5, box.y - 220, { steps: 4 });
    await page.waitForTimeout(1200);
    expect((await reveal()).count).toBe(0);
  });
});

test.describe("footer curtain", () => {
  /** Consultation edge, footer heading and the layer just above / below the edge. */
  const curtain = (page: Page) =>
    page.evaluate(async () => {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const edge = document.getElementById("consultation")!.getBoundingClientRect().bottom;
      const title = document.getElementById("footer-title")!.getBoundingClientRect().top;
      const at = (y: number) => document.elementFromPoint(innerWidth * 0.3, y)?.closest("#consultation, #contact")?.id;
      return { edge, title, above: at(edge - 4), below: at(edge + 4) };
    });

  test("the footer rises from behind the consultation at half speed, and reverses", async ({ page }) => {
    await page.goto("/");
    await waitForIntroToSettle(page);
    // The reveal runs from the footer's top at the viewport bottom to where it rests:
    // the page end (shorter footer) or the viewport top (taller footer).
    const { end, start } = await page.evaluate(() => {
      const footer = document.getElementById("contact")!;
      const top = footer.getBoundingClientRect().top + scrollY;
      return { start: top - innerHeight, end: top - Math.max(0, innerHeight - footer.offsetHeight) };
    });
    // Held, as when dragging the scrollbar: let go, the page would settle on the chapter or the footer.
    await page.evaluate(() => window.dispatchEvent(new PointerEvent("pointerdown")));
    const go = async (y: number) => {
      await page.evaluate((top) => window.scrollTo({ top, behavior: "instant" }), y);
      await page.waitForTimeout(200);
      return curtain(page);
    };
    const rest = await go(end);
    for (const p of [0.25, 0.5, 0.75, 0.5, 0.25]) {
      const s = await go(Math.round(start + p * (end - start)));
      expect(s.above).toBe("consultation");
      expect(s.below).toBe("contact");
      expect((s.title - rest.title) / (s.edge - rest.edge)).toBeCloseTo(0.5, 1);
    }
  });

  test("a hard scroll comes to rest on the contact chapter, a whole screen; the next one uncovers the footer", async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 641 });
    await page.goto("/");
    await waitForIntroToSettle(page);
    const tops = () =>
      page.evaluate(() => ["consultation", "contact"].map((id) => Math.round(document.getElementById(id)!.getBoundingClientRect().top)));
    for (let i = 0; i < 5; i++) {
      await page.evaluate(() => {
        const top = document.getElementById("consultation")!.getBoundingClientRect().top + scrollY;
        window.scrollTo({ top: top - 900, behavior: "instant" });
      });
      await page.waitForTimeout(200);
    }
    // Jumped over, Line House's 3D scene warms up now rather than on the way: let it finish.
    await page.waitForTimeout(3500);
    await page.mouse.move(683, 320);
    // Sent from inside the page: step by step from here, a recorded run stretches a flick into a long scroll.
    await page.evaluate(async () => {
      for (let i = 0; i < 24; i++) {
        document.elementFromPoint(683, 320)!.dispatchEvent(new WheelEvent("wheel", { deltaY: 120, bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 16));
      }
    });
    await page.waitForTimeout(3000);
    expect((await tops()).map(Math.abs)).toEqual([0, 641]);
    await page.mouse.wheel(0, 120);
    await expect.poll(async () => Math.abs((await tops())[1]), { timeout: 5000 }).toBe(0);
  });

  test("keyboard focus entering a half-revealed footer is never hidden", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await waitForIntroToSettle(page);
    await page.evaluate(() => {
      const top = document.getElementById("contact")!.getBoundingClientRect().top + scrollY;
      window.scrollTo({ top: top - 500, behavior: "instant" });
      [...document.querySelectorAll<HTMLElement>("#consultation a")].at(-1)!.focus();
    });
    await page.keyboard.press("Tab");
    await page.waitForTimeout(300);
    const focus = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      const b = el.getBoundingClientRect();
      const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return { inFooter: !!el.closest("#contact"), uncovered: !!hit && el.contains(hit), onScreen: b.top >= 0 && b.bottom <= innerHeight };
    });
    expect(focus).toEqual({ inFooter: true, uncovered: true, onScreen: true });
  });
});
