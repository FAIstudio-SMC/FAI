"use client";

import { useEffect } from "react";

import { gsap, ScrollTrigger } from "@/lib/gsap";

/*
 * The way into Architecture (the owner, 2026-12-16, after Capezzone's change of light): as the
 * floor plan chapter passes, the whole screen turns espresso. It is not a dark chapter rising from
 * below: the light itself changes. The floor plan's sheet and its ink turn together with the
 * Architecture chapter's ground once the chapter's top crosses the lower third of the screen.
 * Scrolling back turns them back.
 *
 * Each chapter mixes its colours from one variable, --wash (0 light, 1 espresso), eased here
 * over a little over a second. Arriving already past the line (a deep link, Back from a story)
 * starts in espresso, without the change. Without script each chapter keeps its own ground.
 */
const LINE = "top 65%";

export function EspressoWash() {
  useEffect(() => {
    const plan = document.getElementById("whole-design");
    const arch = document.getElementById("architecture");
    if (!plan || !arch) return;
    const both = [plan, arch];
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    let on: boolean | null = null;

    const wash = (next: boolean, instant: boolean) => {
      if (next === on) return;
      on = next;
      gsap.to(both, {
        "--wash": next ? 1 : 0,
        duration: instant ? 0 : reduce.matches ? 0.35 : 1.1,
        ease: "power2.inOut",
        overwrite: true,
      });
      // While it is espresso the floor plan's tail reads as dark (the header, the cursor, focus).
      if (next) plan.dataset.tone = "dark";
      else delete plan.dataset.tone;
    };

    const line = ScrollTrigger.create({
      trigger: arch,
      start: LINE,
      end: "max",
      onUpdate: (self) => wash(self.progress > 0, false),
      onRefresh: (self) => wash(self.scroll() > self.start, true),
    });

    return () => {
      line.kill();
      gsap.killTweensOf(both);
      both.forEach((el) => el.style.removeProperty("--wash"));
      delete plan.dataset.tone;
    };
  }, []);

  return null;
}
