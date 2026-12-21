"use client";

import { useEffect, useRef } from "react";

import { gsap } from "@/lib/gsap";
import { getPointer, subscribePointer } from "@/lib/pointer";

import styles from "./CustomCursor.module.css";

/*
 * "The Bronze Thread" (V2) — a small, softly rounded square head that eases
 * after the pointer (a slight, unhurried follow), trailed by a fine thread.
 *
 * The thread is a short rope of nodes anchored at the head: each node chases the
 * one before it, so the thread curves on every change of direction, tapers from
 * 1.5px at the head to a hairline, fades along its length and folds back into
 * the head within ~300ms when the pointer rests. Segment lengths are capped (no
 * long straight lines after fast flicks) and the rope snaps to the head after a
 * jump (re-entry, focus return) instead of drawing a connecting line.
 *
 * The native pointer stays visible; the head and thread are drawn alongside it
 * on a fine, hovering pointer (html[data-cursor="custom"] marks the overlay as
 * live). The overlay stands down on touch, reduced motion, text entry, an open
 * modal, errors and teardown.
 */

const NODES = 18;
/** The head's easing towards the pointer: it arrives within ~3 x this. */
const HEAD_TAU_MS = 80;
/** Per-node chase time constant; NODES x TAU ≈ thread history (~290ms). */
const TAU_MS = 16;
/** Maximum length of one rope segment: caps the whole thread at ~135px, so a fast
    flick leaves a short fading stroke rather than a long straight connector. */
const SEGMENT_MAX = 8;
/** A pointer movement larger than this in one frame is treated as a jump, not a stroke. */
const JUMP_PX = 260;
const HEAD = 8; // CSS px, square
const HEAD_HOVER = 10.5; // CSS px, square rotated 45deg (diamond)
const INTERACTIVE = 'a[href], button:not([disabled]), [role="button"], summary, label[for], select, [data-cursor="interactive"]';
const TEXT_ENTRY =
  'input:not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]), textarea, [contenteditable="true"]';

type RGB = [number, number, number];
const LIGHT_HEAD: RGB = [125, 97, 57]; // bronze-ink on ivory
const LIGHT_TRAIL: RGB = [140, 108, 62]; // bronze, a touch deeper for a visible hairline
const DARK_HEAD: RGB = [228, 211, 176]; // light champagne on walnut
const DARK_TRAIL: RGB = [210, 184, 138];

const mix = (a: RGB, b: RGB, t: number) => a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(",");

export function CustomCursor() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const html = document.documentElement;
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const canRun = () => fine.matches && !reduce.matches;

    const xs = new Float32Array(NODES);
    const ys = new Float32Array(NODES);
    let seeded = false;
    let enabled = false;
    let running = false;
    let w = 0;
    let h = 0;
    let lastFrame = performance.now();
    let needsHitTest = false;
    let hover = 0;
    let hoverTarget = 0;
    let tone = 0;
    let toneTarget = 0;
    let alpha = 0;
    let hiddenOverText = false;
    let headX = 0;
    let headY = 0;
    let lastPx = 0;
    let lastPy = 0;

    const snapTo = (x: number, y: number) => {
      xs.fill(x);
      ys.fill(y);
      seeded = true;
    };

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const rect = canvas.getBoundingClientRect();
      w = rect.width;
      h = rect.height;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      wake();
    };

    const classify = (el: Element | null) => {
      if (!el) return;
      hoverTarget = el.closest(INTERACTIVE) ? 1 : 0;
      toneTarget = el.closest("[data-tone]")?.getAttribute("data-tone") === "dark" ? 1 : 0;
      // Also where something else is the cursor (data-cursor="none": the Interiors sample card).
      hiddenOverText = !!el.closest(TEXT_ENTRY) || !!el.closest('[data-cursor="none"]') || !!document.querySelector("dialog[open]");
    };

    /** Advances the rope towards the head; returns the thread's current length. */
    const step = (hx: number, hy: number, dt: number, jumped: boolean) => {
      if (jumped) snapTo(hx, hy);
      xs[0] = hx;
      ys[0] = hy;
      const k = 1 - Math.exp(-dt / TAU_MS);
      let length = 0;
      for (let i = 1; i < NODES; i++) {
        xs[i] += (xs[i - 1] - xs[i]) * k;
        ys[i] += (ys[i - 1] - ys[i]) * k;
        let dx = xs[i] - xs[i - 1];
        let dy = ys[i] - ys[i - 1];
        const d = Math.hypot(dx, dy);
        if (d > SEGMENT_MAX) {
          dx *= SEGMENT_MAX / d;
          dy *= SEGMENT_MAX / d;
          xs[i] = xs[i - 1] + dx;
          ys[i] = ys[i - 1] + dy;
        }
        length += Math.min(d, SEGMENT_MAX);
      }
      return length;
    };

    const draw = (hx: number, hy: number, length: number) => {
      const trail = mix(LIGHT_TRAIL, DARK_TRAIL, tone);
      const head = mix(LIGHT_HEAD, DARK_HEAD, tone);

      if (length > 3) {
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        // Tail to head, so the strongest segments are painted last. Quadratic
        // curves through segment midpoints keep the thread smooth.
        for (let i = NODES - 2; i >= 0; i--) {
          const f = i / (NODES - 1); // 0 at the head, 1 at the tail
          const strength = Math.pow(1 - f, 1.35);
          ctx.strokeStyle = `rgba(${trail},${(0.8 * strength * alpha).toFixed(3)})`;
          ctx.lineWidth = 0.3 + 1.2 * Math.pow(1 - f, 0.8);
          const ax = i === 0 ? hx : (xs[i] + xs[i - 1]) / 2;
          const ay = i === 0 ? hy : (ys[i] + ys[i - 1]) / 2;
          const bx = (xs[i] + xs[i + 1]) / 2;
          const by = (ys[i] + ys[i + 1]) / 2;
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.quadraticCurveTo(xs[i], ys[i], bx, by);
          ctx.stroke();
        }
      }

      // Head: a softly rounded square; over interactive elements it turns into a
      // slightly larger diamond (shape change instead of a ring).
      const size = HEAD + (HEAD_HOVER - HEAD) * hover;
      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate((Math.PI / 4) * hover);
      ctx.fillStyle = `rgba(${head},${alpha.toFixed(3)})`;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(-size / 2, -size / 2, size, size, 1.5);
      else ctx.rect(-size / 2, -size / 2, size, size);
      ctx.fill();
      ctx.restore();
    };

    const frame = () => {
      try {
        const now = performance.now();
        const dt = Math.min(64, now - lastFrame);
        lastFrame = now;
        const p = getPointer();

        if (needsHitTest && p.hasPosition) {
          needsHitTest = false;
          classify(document.elementFromPoint(p.x, p.y));
        }

        const alphaTarget = p.inside && !hiddenOverText ? 1 : 0;
        const ease = (tau: number) => 1 - Math.exp(-dt / tau);
        // The head eases after the pointer; a jump (first frame, re-entry, focus return) lands at once.
        const jumped = !seeded || alpha < 0.05 || Math.hypot(p.x - lastPx, p.y - lastPy) > JUMP_PX;
        lastPx = p.x;
        lastPy = p.y;
        if (jumped) {
          headX = p.x;
          headY = p.y;
        } else {
          const kh = ease(HEAD_TAU_MS);
          headX += (p.x - headX) * kh;
          headY += (p.y - headY) * kh;
        }
        const length = step(headX, headY, dt, jumped);
        alpha += (alphaTarget - alpha) * ease(alphaTarget ? 28 : 80);
        hover += (hoverTarget - hover) * ease(70);
        tone += (toneTarget - tone) * ease(140);

        ctx.clearRect(0, 0, w, h);
        if (alpha > 0.01) draw(headX, headY, length);

        const settled =
          length < 0.5 &&
          Math.hypot(p.x - headX, p.y - headY) < 0.3 &&
          Math.abs(alpha - alphaTarget) < 0.01 &&
          Math.abs(hover - hoverTarget) < 0.01 &&
          Math.abs(tone - toneTarget) < 0.01;
        if (settled) stop(); // last frame (the resting head) stays painted
      } catch {
        disable(); // never leave the page without a visible pointer
      }
    };

    function wake() {
      if (running || !enabled) return;
      running = true;
      lastFrame = performance.now();
      gsap.ticker.add(frame);
    }

    function stop() {
      if (!running) return;
      running = false;
      gsap.ticker.remove(frame);
    }

    const enable = () => {
      if (enabled) return;
      enabled = true;
      html.dataset.cursor = "custom";
    };

    function disable() {
      enabled = false;
      stop();
      delete html.dataset.cursor;
      seeded = false;
      alpha = 0;
      ctx?.clearRect(0, 0, w, h);
    }

    const unsubscribe = subscribePointer((kind, event) => {
      if (!canRun()) return;
      const pe = event as PointerEvent | null;
      switch (kind) {
        case "move":
          if (pe?.pointerType === "touch") return disable();
          classify(pe?.target instanceof Element ? pe.target : null);
          enable();
          wake();
          break;
        case "down":
          if (pe?.pointerType === "touch") disable();
          break;
        case "scroll":
          // A stationary pointer can end up over different content while scrolling.
          needsHitTest = true;
          wake();
          break;
        case "leave":
        case "blur":
          wake(); // fades out; the rope snaps on re-entry
          break;
        case "hidden":
          seeded = false;
          alpha = 0;
          stop();
          ctx.clearRect(0, 0, w, h);
          break;
      }
    });

    const onMedia = () => {
      if (!canRun()) disable();
    };
    fine.addEventListener("change", onMedia);
    reduce.addEventListener("change", onMedia);
    window.addEventListener("resize", resize);
    resize();

    return () => {
      unsubscribe();
      fine.removeEventListener("change", onMedia);
      reduce.removeEventListener("change", onMedia);
      window.removeEventListener("resize", resize);
      disable();
    };
  }, []);

  return <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" data-cursor-overlay />;
}
