"use client";

import { useEffect, useId, useRef } from "react";

import { gsap, prefersReducedMotion } from "@/lib/gsap";
import { getPointer, subscribePointer } from "@/lib/pointer";

import styles from "./FooterWordmark.module.css";

/*
 * The footer's wordmark. The homepage uses "The Living Wordmark" (`living`), restored by the
 * owner on 2026-12-12 after a day set solid. Without `living` it is set solid in the brand gold,
 * as the hero's masthead is; that version is kept should it be wanted again.
 *
 * "The Living Wordmark".
 * Two identical SVG <text> runs share one geometry: an outline that is always
 * visible, and a champagne fill revealed only through a luminance mask. The
 * mask holds irregular "ink" stamps laid along the recent pointer path; each
 * stamp ages, shrinks and fades, so older trail returns to outline while a
 * small patch stays under a resting pointer. The fill is clipped by the glyphs
 * themselves, so colour never spills outside letters or into counters.
 */

const WORD = "FAI STUDIO";
const FONT_SIZE = 100; // user units; the viewBox scales it to the page width
/** Optical word gap added to the narrow text-size space (matches the masthead). */
const WORD_GAP = 9;
const PAD = 2;
// Ink bounds of "FAI STUDIO" in Ivar Fine Light at 100 units (HarfBuzz-measured),
// used for first paint; refined from the live font after it loads.
const DEFAULT_BOX = { x: 1.7 - PAD, y: -71.4 - PAD, w: 471.5 + WORD_GAP + 2 * PAD, h: 72.8 + 2 * PAD };

const POOL = 140;
/* V2 tuning (closer to the Heron reference): a strong patch under the pointer,
   a slimmer trail that stays at full strength briefly, then fades and shrinks
   slowly, so the path reads clearly without flooding several letters at once. */
const TRAIL_RADIUS = 26; // diameter ~0.75 of the 70-unit cap height
const HEAD_RADIUS = 33;
const LIFE_MS = 780;
const PLATEAU = 0.22; // fraction of the life at full strength
/** Small offset "bleed" stamps per main stamp, for ragged ink-like edges. */
const SATELLITES = 1;
const BLOB_VARIANTS = 6;

/** Deterministic PRNG so server and client render identical blob paths. */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Closed, organically irregular unit blob (radius ~1) as a smooth cubic path:
 * a broad lobe (low octave) plus fine jagged variation (high octave), so the
 * union of overlapping stamps has an ink-like, uneven boundary.
 */
function blobPath(seed: number, points = 26): string {
  const rand = mulberry32(seed);
  const phase = rand() * Math.PI * 2;
  const lobes = 2 + Math.floor(rand() * 2);
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < points; i++) {
    const a = (i / points) * Math.PI * 2;
    const r =
      1 +
      Math.sin(a * lobes + phase) * 0.11 + // broad lobes
      (rand() - 0.5) * 0.26 + // fine, jagged variation
      (i % 2 === 0 ? 0.04 : -0.04); // alternating micro-notches
    pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  const f = (n: number) => n.toFixed(3);
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 0; i < points; i++) {
    const p0 = pts[(i - 1 + points) % points];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % points];
    const p3 = pts[(i + 2) % points];
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += `C${f(c1x)} ${f(c1y)} ${f(c2x)} ${f(c2y)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return `${d}Z`;
}

const BLOBS = Array.from({ length: BLOB_VARIANTS }, (_, i) => blobPath(101 + i * 37));

interface Stamp {
  el: SVGUseElement;
  x: number;
  y: number;
  r: number;
  rot: number;
  /** Elliptical stretch (x scale relative to y), for less uniform edges. */
  stretch: number;
  born: number;
  active: boolean;
}

export function FooterWordmark({ living = false }: { living?: boolean }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const svgRef = useRef<SVGSVGElement>(null);
  const outlineRef = useRef<SVGTextElement>(null);
  const maskRef = useRef<SVGMaskElement>(null);
  const maskRectRef = useRef<SVGRectElement>(null);
  const stampsRef = useRef<SVGGElement>(null);

  const viewBox = `${DEFAULT_BOX.x} ${DEFAULT_BOX.y} ${DEFAULT_BOX.w} ${DEFAULT_BOX.h}`;

  /* Fit the viewBox to the live font's ink bounds (no layout shift: same font). */
  useEffect(() => {
    const svg = svgRef.current;
    const text = outlineRef.current;
    if (!svg || !text) return;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");

    const measure = () => {
      if (!ctx) return;
      const cs = getComputedStyle(text);
      ctx.font = `${cs.fontWeight} ${FONT_SIZE}px ${cs.fontFamily}`;
      const m = ctx.measureText(WORD); // canvas word spacing stays 0: add the gap here
      const left = -m.actualBoundingBoxLeft;
      const right = m.actualBoundingBoxRight + WORD_GAP;
      const top = -m.actualBoundingBoxAscent;
      const bottom = m.actualBoundingBoxDescent;
      if (!(right > left) || !(bottom > top)) return;
      const box = { x: left - PAD, y: top - PAD, w: right - left + 2 * PAD, h: bottom - top + 2 * PAD };
      svg.setAttribute("viewBox", `${box.x.toFixed(2)} ${box.y.toFixed(2)} ${box.w.toFixed(2)} ${box.h.toFixed(2)}`);
      const big = { x: box.x - 200, y: box.y - 200, w: box.w + 400, h: box.h + 400 };
      for (const el of [maskRef.current, maskRectRef.current]) {
        el?.setAttribute("x", String(big.x));
        el?.setAttribute("y", String(big.y));
        el?.setAttribute("width", String(big.w));
        el?.setAttribute("height", String(big.h));
      }
    };

    measure();
    document.fonts?.ready.then(measure);
    document.fonts?.addEventListener("loadingdone", measure);
    return () => document.fonts?.removeEventListener("loadingdone", measure);
  }, []);

  /* Pointer-driven reveal (fine pointers with motion allowed only; the living wordmark only). */
  useEffect(() => {
    if (!living) return;
    const svg = svgRef.current;
    const group = stampsRef.current;
    if (!svg || !group) return;
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)");
    if (!fine.matches || prefersReducedMotion()) return;

    const NS = "http://www.w3.org/2000/svg";
    const make = () => {
      const el = document.createElementNS(NS, "use");
      el.setAttribute("opacity", "0");
      group.appendChild(el);
      return el;
    };
    const head = make();
    head.setAttribute("href", `#${uid}-b0`);
    const pool: Stamp[] = Array.from({ length: POOL }, () => ({
      el: make(),
      x: 0,
      y: 0,
      r: 0,
      rot: 0,
      stretch: 1,
      born: 0,
      active: false,
    }));
    let next = 0;
    let headAlpha = 0;
    let headX = 0;
    let headY = 0;
    let lastX = 0;
    let lastY = 0;
    let hasLast = false;
    let inView = false;
    let running = false;
    let lastTime = performance.now();
    const rand = mulberry32(7);

    const place = (x: number, y: number, r: number, now: number) => {
      const s = pool[next];
      next = (next + 1) % POOL;
      s.x = x;
      s.y = y;
      s.r = r;
      s.rot = rand() * 360;
      s.stretch = 0.82 + rand() * 0.36;
      s.born = now;
      s.active = true;
      s.el.setAttribute("href", `#${uid}-b${Math.floor(rand() * BLOB_VARIANTS)}`);
    };

    const emit = (x: number, y: number, now: number) => {
      const r = TRAIL_RADIUS * (0.84 + rand() * 0.32);
      place(x + (rand() - 0.5) * 6, y + (rand() - 0.5) * 6, r, now);
      // Small bleed stamps near the edge make the boundary ragged, like ink in paper.
      for (let i = 0; i < SATELLITES; i++) {
        const a = rand() * Math.PI * 2;
        const d = r * (0.72 + rand() * 0.3);
        place(x + Math.cos(a) * d, y + Math.sin(a) * d, r * (0.24 + rand() * 0.16), now - rand() * 60);
      }
    };

    const clearAll = () => {
      pool.forEach((s) => {
        s.active = false;
        s.el.setAttribute("opacity", "0");
      });
      headAlpha = 0;
      head.setAttribute("opacity", "0");
      hasLast = false;
    };

    const tick = () => {
      try {
        step();
      } catch (error) {
        // Decorative effect: on any failure, fall back to the static outline.
        console.warn("[FAI] Wordmark reveal disabled after an error.", error);
        stop();
        clearAll();
        unsubscribe();
      }
    };

    const step = () => {
      const now = performance.now();
      const dt = Math.min(64, now - lastTime);
      lastTime = now;
      const p = getPointer();
      const rect = svg.getBoundingClientRect();
      const inside =
        inView &&
        p.inside &&
        p.hasPosition &&
        p.type !== "touch" &&
        p.x >= rect.left &&
        p.x <= rect.right &&
        p.y >= rect.top - 6 &&
        p.y <= rect.bottom + 6;

      if (inside) {
        const ctm = svg.getScreenCTM();
        if (ctm) {
          const pt = new DOMPoint(p.x, p.y).matrixTransform(ctm.inverse());
          if (!hasLast) {
            lastX = pt.x;
            lastY = pt.y;
            hasLast = true;
            emit(pt.x, pt.y, now);
          } else {
            const dx = pt.x - lastX;
            const dy = pt.y - lastY;
            const dist = Math.hypot(dx, dy);
            const spacing = TRAIL_RADIUS * 0.34;
            if (dist >= spacing) {
              // Interpolate between sampled positions so fast moves stay continuous.
              const n = Math.min(28, Math.floor(dist / spacing));
              for (let i = 1; i <= n; i++) emit(lastX + (dx * i) / n, lastY + (dy * i) / n, now - (n - i) * 2);
              lastX = pt.x;
              lastY = pt.y;
            }
          }
          headX = pt.x;
          headY = pt.y;
        }
      } else {
        hasLast = false;
      }

      // Head: holds under a resting pointer, fades within ~0.6s after leaving.
      const tau = inside ? 70 : 190;
      headAlpha += ((inside ? 1 : 0) - headAlpha) * (1 - Math.exp(-dt / tau));
      if (headAlpha > 0.003) {
        // The head patch turns slowly with position, so its edge never looks stamped.
        const turn = ((headX * 0.9 + headY * 0.6) % 360).toFixed(1);
        head.setAttribute(
          "transform",
          `translate(${headX.toFixed(2)} ${headY.toFixed(2)}) rotate(${turn}) scale(${HEAD_RADIUS})`,
        );
        head.setAttribute("opacity", headAlpha.toFixed(3));
      } else {
        head.setAttribute("opacity", "0");
      }

      let alive = 0;
      for (const s of pool) {
        if (!s.active) continue;
        const k = (now - s.born) / LIFE_MS;
        if (k >= 1) {
          s.active = false;
          s.el.setAttribute("opacity", "0");
          continue;
        }
        alive++;
        // Full strength for a moment, then a smooth (smoothstep) fade while shrinking.
        const u = k < PLATEAU ? 0 : (k - PLATEAU) / (1 - PLATEAU);
        const a = 1 - u * u * (3 - 2 * u);
        const sc = s.r * (1 - 0.45 * k);
        s.el.setAttribute(
          "transform",
          `translate(${s.x.toFixed(2)} ${s.y.toFixed(2)}) rotate(${s.rot.toFixed(1)}) scale(${(sc * s.stretch).toFixed(2)} ${sc.toFixed(2)})`,
        );
        s.el.setAttribute("opacity", Math.max(0, a).toFixed(3));
      }

      if (!inside && alive === 0 && headAlpha <= 0.003) stop();
    };

    const start = () => {
      if (running || !inView) return;
      running = true;
      lastTime = performance.now();
      gsap.ticker.add(tick);
    };
    const stop = () => {
      if (!running) return;
      running = false;
      gsap.ticker.remove(tick);
    };

    const io = new IntersectionObserver(
      ([entry]) => {
        inView = entry.isIntersecting;
        if (!inView) {
          stop();
          clearAll();
        }
      },
      { rootMargin: "64px 0px" },
    );
    io.observe(svg);

    const unsubscribe = subscribePointer((kind) => {
      if (kind === "hidden") {
        stop();
        clearAll();
        return;
      }
      if (inView) start();
    });

    return () => {
      unsubscribe();
      io.disconnect();
      stop();
      group.replaceChildren();
    };
  }, [uid, living]);

  return (
    <div className={styles.wrap}>
      <svg
        ref={svgRef}
        className={styles.svg}
        viewBox={viewBox}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label="FAI STUDIO"
      >
        {living ? (
          <>
            <defs>
              {BLOBS.map((d, i) => (
                <path key={d} id={`${uid}-b${i}`} d={d} />
              ))}
              <mask
                ref={maskRef}
                id={`${uid}-m`}
                maskUnits="userSpaceOnUse"
                x={DEFAULT_BOX.x - 200}
                y={DEFAULT_BOX.y - 200}
                width={DEFAULT_BOX.w + 400}
                height={DEFAULT_BOX.h + 400}
              >
                <rect
                  ref={maskRectRef}
                  x={DEFAULT_BOX.x - 200}
                  y={DEFAULT_BOX.y - 200}
                  width={DEFAULT_BOX.w + 400}
                  height={DEFAULT_BOX.h + 400}
                  fill="black"
                />
                <g ref={stampsRef} fill="white" />
              </mask>
            </defs>
            <text className={styles.fill} x="0" y="0" mask={`url(#${uid}-m)`}>
              {WORD}
            </text>
            <text ref={outlineRef} className={styles.outline} x="0" y="0">
              {WORD}
            </text>
          </>
        ) : (
          <text ref={outlineRef} className={styles.solid} x="0" y="0">
            {WORD}
          </text>
        )}
      </svg>
    </div>
  );
}
