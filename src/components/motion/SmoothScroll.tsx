"use client";

import Lenis from "lenis";
import "lenis/dist/lenis.css";
import { useEffect } from "react";

import { gsap, REDUCED_MOTION, ScrollTrigger } from "@/lib/gsap";
import { setSmoothScroll } from "@/lib/smooth-scroll";

/*
 * Lenis smooth scrolling (V2 experiment), integrated with GSAP's single ticker
 * and ScrollTrigger. Desktop mouse/trackpad only: touch keeps native scrolling,
 * reduced motion disables it, keyboard scrolling stays native (Lenis follows it).
 * In-page anchors scroll smoothly, honour `scroll-margin`, add a history entry
 * and move focus to the target. Paused while the opening holds the page.
 */
export function SmoothScroll({ enabledByDefault }: { enabledByDefault: boolean }) {
  useEffect(() => {
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)");
    const reduce = window.matchMedia(REDUCED_MOTION);
    // `?smooth=0|1` overrides the default, for side-by-side evaluation.
    const param = new URLSearchParams(window.location.search).get("smooth");
    const enabled = param === null ? enabledByDefault : param === "1";
    if (!enabled || !fine.matches || reduce.matches) return;

    const html = document.documentElement;
    // The tower study (TowerStudy), wherever a page places it: the wheel slows over it.
    const tower = document.getElementById("tower-study");
    const lenis = new Lenis({
      autoRaf: false,
      // A soft, unhurried glide: each wheel step eases out over about three quarters of a second
      // (was 0.105), and travels a little less far, so the page moves with weight, not in jumps.
      lerp: 0.072,
      wheelMultiplier: 0.88,
      smoothWheel: true,
      virtualScroll(input) {
        if (tower && input.event.type === "wheel") {
          const { top, bottom } = tower.getBoundingClientRect();
          const visible = Math.max(0, Math.min(innerHeight, bottom) - Math.max(0, top));
          const weight = Math.min(1, visible / (innerHeight * .8));
          input.deltaY *= 1 - .14 * weight;
        }
        return true;
      },
      syncTouch: false,
      stopInertiaOnNavigate: true,
      // Keep the modal menu (and anything marked) on native scrolling.
      prevent: (node) => !!node.closest("dialog, [data-lenis-prevent]"),
    });

    setSmoothScroll(lenis);
    const offScroll = lenis.on("scroll", ScrollTrigger.update);
    const tick = (time: number) => lenis.raf(time * 1000);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);

    // Hold Lenis while the opening locks scrolling.
    const syncIntro = () => {
      const state = html.dataset.intro;
      if (state === "pending" || state === "running") lenis.stop();
      else lenis.start();
    };
    syncIntro();
    const observer = new MutationObserver(syncIntro);
    observer.observe(html, { attributes: true, attributeFilter: ["data-intro"] });

    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
      const link = (event.target as Element | null)?.closest?.<HTMLAnchorElement>('a[href^="#"]');
      if (!link || link.closest("dialog")) return;
      const hash = link.getAttribute("href") ?? "";
      const target = hash === "#top" || hash === "#" ? null : document.querySelector<HTMLElement>(hash);
      if (hash !== "#top" && !target) return;
      event.preventDefault();
      lenis.scrollTo(target ?? 0, {
        duration: 1.4,
        onComplete: () => {
          if (!target) return;
          if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
          target.focus({ preventScroll: true });
        },
      });
      if (location.hash !== hash) history.pushState(null, "", hash);
    };
    document.addEventListener("click", onClick);

    // Keyboard always wins: a scrolling key cancels any in-progress smooth scroll
    // (e.g. an anchor animation) so the browser's native key scroll is not overridden.
    const SCROLL_KEYS = new Set(["PageDown", "PageUp", "Home", "End", " ", "ArrowDown", "ArrowUp"]);
    const onKeyDown = (event: KeyboardEvent) => {
      if (!SCROLL_KEYS.has(event.key) || !lenis.isScrolling) return;
      lenis.scrollTo(window.scrollY, { immediate: true, force: true });
    };
    document.addEventListener("keydown", onKeyDown, true);

    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("click", onClick);
      observer.disconnect();
      offScroll();
      gsap.ticker.remove(tick);
      gsap.ticker.lagSmoothing(500, 33);
      setSmoothScroll(null);
      lenis.destroy();
    };
  }, [enabledByDefault]);

  return null;
}

