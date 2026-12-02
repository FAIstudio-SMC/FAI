"use client";

import { useEffect, useRef } from "react";

import { gsap } from "@/lib/gsap";
import { getPointer, subscribePointer } from "@/lib/pointer";

import styles from "./CustomCursor.module.css";

/*
 * "The Bronze Thread" — a small theme-coloured pointer head followed by a fine,
 * curved, fading trail. The head is drawn at the latest pointer position every
 * frame (no easing), only the trail lags and decays. The native arrow is hidden
 * only after this overlay has a real position on a fine, hovering pointer, and
 * is restored on touch, reduced motion, errors and teardown.
 */

const TRAIL_MS = 200;
const MAX_POINTS = 56;
const HEAD_RADIUS = 3; // 6px dot
const HOVER_RADIUS = 7.5;
const INTERACTIVE = 'a[href], button:not([disabled]), [role="button"], summary, label[for], select, [data-cursor="interactive"]';
const TEXT_ENTRY =
  'input:not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]), textarea, [contenteditable="true"]';

type RGB = [number, number, number];
const LIGHT_HEAD: RGB = [125, 97, 57]; // bronze-ink on ivory
const LIGHT_TRAIL: RGB = [148, 115, 67]; // bronze
const DARK_HEAD: RGB = [226, 208, 172]; // light champagne on walnut
const DARK_TRAIL: RGB = [205, 178, 131];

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

    const pts: Array<{ x: number; y: number; t: number }> = [];
    let enabled = false;
    let running = false;
    let w = 0;
    let h = 0;
    let lastVersion = -1;
    let lastFrame = performance.now();
    let needsHitTest = false;
    let hover = 0;
    let hoverTarget = 0;
    let tone = 0;
    let toneTarget = 0;
    let alpha = 0;
    let hiddenOverText = false;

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
      hiddenOverText = !!el.closest(TEXT_ENTRY) || !!document.querySelector("dialog[open]");
    };

    const draw = (hx: number, hy: number) => {
      const trail = mix(LIGHT_TRAIL, DARK_TRAIL, tone);
      const head = mix(LIGHT_HEAD, DARK_HEAD, tone);
      const n = pts.length;

      if (n > 2) {
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        // Quadratic smoothing through midpoints; alpha and width taper to the tail.
        for (let i = 1; i < n - 1; i++) {
          const a = pts[i - 1];
          const b = pts[i];
          const c = pts[i + 1];
          const f = i / (n - 1);
          ctx.strokeStyle = `rgba(${trail},${(Math.pow(f, 1.5) * 0.9 * alpha).toFixed(3)})`;
          ctx.lineWidth = 0.5 + 0.9 * f;
          ctx.beginPath();
          ctx.moveTo((a.x + b.x) / 2, (a.y + b.y) / 2);
          ctx.quadraticCurveTo(b.x, b.y, (b.x + c.x) / 2, (b.y + c.y) / 2);
          ctx.stroke();
        }
        const p = pts[n - 2];
        const q = pts[n - 1];
        ctx.strokeStyle = `rgba(${trail},${(0.9 * alpha).toFixed(3)})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo((p.x + q.x) / 2, (p.y + q.y) / 2);
        ctx.lineTo(hx, hy);
        ctx.stroke();
      }

      // Head: a solid dot that opens into a fine ring over interactive elements.
      const r = HEAD_RADIUS + (HOVER_RADIUS - HEAD_RADIUS) * hover;
      ctx.fillStyle = `rgba(${head},${(alpha * (1 - 0.82 * hover)).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(hx, hy, r, 0, Math.PI * 2);
      ctx.fill();
      if (hover > 0.02) {
        ctx.strokeStyle = `rgba(${head},${(alpha * hover).toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = `rgba(${head},${(alpha * hover).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(hx, hy, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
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
        if (p.version !== lastVersion) {
          lastVersion = p.version;
          pts.push({ x: p.x, y: p.y, t: now });
          if (pts.length > MAX_POINTS) pts.shift();
        }
        while (pts.length && now - pts[0].t > TRAIL_MS) pts.shift();

        const alphaTarget = p.inside && !hiddenOverText ? 1 : 0;
        const ease = (tau: number) => 1 - Math.exp(-dt / tau);
        alpha += (alphaTarget - alpha) * ease(alphaTarget ? 30 : 80);
        hover += (hoverTarget - hover) * ease(85);
        tone += (toneTarget - tone) * ease(140);

        ctx.clearRect(0, 0, w, h);
        if (alpha > 0.01) draw(p.x, p.y);

        const settled =
          pts.length <= 1 &&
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
      pts.length = 0;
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
          wake(); // fades out
          break;
        case "hidden":
          pts.length = 0;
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

  return <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />;
}
