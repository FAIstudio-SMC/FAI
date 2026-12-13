"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type CSSProperties } from "react";

import { paletteToRoom as c, PLATE, VELVET } from "./palette-to-room-content";
import type { VelvetTouch } from "./velvet-touch";
import styles from "./PaletteToRoom.module.css";

/*
 * Palette to Room, still life I: one campaign plate, its headline painted on the plaster (behind the
 * objects, through the render's wall mask) and the velvet answering the hand. Static first: without
 * WebGL the plate and its type stand alone, and the touch hint is not offered.
 */

const pct = (v: number, of: number) => `${(v / of) * 100}%`;

// The demonstration stroke (the hint, or keyboard): down the cushion with the pile, then back against it.
const DEMO: [number, number][] = [
  [0.2, 0.32],
  [0.36, 0.5],
  [0.52, 0.62],
  [0.66, 0.66],
  [0.72, 0.52],
  [0.58, 0.4],
  [0.42, 0.34],
];

export function PaletteToRoom() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const touchRef = useRef<VelvetTouch | null>(null);
  const [state, setState] = useState<"static" | "ready" | "touched">("static");

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const abort = new AbortController();
    import("./velvet-touch")
      .then(({ createVelvetTouch }) =>
        createVelvetTouch({
          canvas,
          ...c.velvet,
          nap: [0.35, 1],
          radius: 0.07,
          halfLife: 10,
          onFirstTouch: () => setState("touched"),
          signal: abort.signal,
        }),
      )
      .then((touch) => {
        if (abort.signal.aborted) return touch.dispose();
        touchRef.current = touch;
        setState((s) => (s === "static" ? "ready" : s));
      })
      .catch((error) => {
        if (error?.name !== "AbortError") console.warn("[FAI] Palette to Room stays a still image.", error);
      });
    return () => {
      abort.abort();
      touchRef.current?.dispose();
      touchRef.current = null;
    };
  }, []);

  const velvetBox: CSSProperties = {
    left: pct(VELVET.x, PLATE.width),
    top: pct(VELVET.y, PLATE.height),
    width: pct(VELVET.width, PLATE.width),
    height: pct(VELVET.height, PLATE.height),
  };

  return (
    <section className={styles.ptr} data-state={state} aria-labelledby="ptr-title">
      <div className={styles.frame}>
        <div className={styles.plate}>
          <Image
            className={styles.image}
            src={c.plate.src}
            width={PLATE.width}
            height={PLATE.height}
            alt={c.plate.alt}
            sizes="max(100vw, 160svh)"
            quality={80}
            priority
          />
          <div className={styles.wall} style={{ "--wall-mask": `url(${c.wallMask})` } as CSSProperties}>
            <h1 id="ptr-title" className={styles.title}>
              <span className={styles.line}>{c.title[0]}</span>
              <span className={styles.line}>{c.title[1]}</span>
            </h1>
          </div>
          <canvas ref={canvasRef} className={styles.velvet} style={velvetBox} aria-hidden="true" data-cursor="interactive" />
          <button
            type="button"
            className={styles.hint}
            onClick={() => {
              touchRef.current?.demo(DEMO, 1.6);
              setState("touched");
            }}
          >
            <span className={styles.dot} aria-hidden="true" />
            <span aria-live="polite">{state === "touched" ? c.hint.after : c.hint.before}</span>
          </button>
        </div>

        <p className={`${styles.label} type-label`}>
          <span>FAI STUDIO</span>
          <span className={styles.sep} aria-hidden="true" />
          <span>{c.label}</span>
        </p>
        <p className={`${styles.index} type-label`}>{c.index}</p>

        <ol className={styles.legend} aria-label="Materials">
          {c.materials.map((m, i) => (
            <li key={m} className="type-caption">
              <span className={styles.num}>{String(i + 1).padStart(2, "0")}</span>
              {m}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
