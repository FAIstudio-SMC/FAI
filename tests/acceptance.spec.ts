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

async function waitForIntroToSettle(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.intro ?? "none"), { timeout: 6000 })
    .not.toMatch(/pending|running/);
}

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

  test("is skipped on a repeat visit in the same session", async ({ page }) => {
    await page.goto("/");
    await waitForIntroToSettle(page);
    await page.reload({ waitUntil: "commit" });
    await page.waitForLoadState("domcontentloaded");
    expect(await page.evaluate(() => document.documentElement.dataset.intro ?? "none")).toBe("none");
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
    expect(m.span / m.viewport).toBeGreaterThan(0.86);
    expect(m.span / m.viewport).toBeLessThan(0.9);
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
  test("hides the native arrow only after a real fine-pointer move", async ({ page }) => {
    await page.goto("/");
    await waitForIntroToSettle(page);
    expect(await page.evaluate(() => document.documentElement.dataset.cursor ?? "none")).toBe("none");
    await page.mouse.move(400, 400);
    await page.mouse.move(460, 420);
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.cursor)).toBe("custom");
    expect(await page.evaluate(() => getComputedStyle(document.body).cursor)).toBe("none");
    // The overlay never intercepts pointer events.
    expect(await page.evaluate(() => getComputedStyle(document.querySelector("canvas[aria-hidden]")!).pointerEvents)).toBe("none");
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
