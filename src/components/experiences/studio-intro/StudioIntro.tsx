"use client";

import { useEffect, useRef } from "react";

import { ChapterLabel } from "@/components/ui/ChapterLabel";
import { cx } from "@/lib/cx";
import { FULL_MOTION, gsap, ScrollTrigger } from "@/lib/gsap";

import { studioIntro } from "./studio-intro-content";
import styles from "./StudioIntro.module.css";

const pad = (n: number) => String(n).padStart(2, "0");

/** 5.62 → "05:40": to the nearest ten minutes, so the clock settles rather than flickers. */
const formatHour = (hour: number) => {
  const minutes = Math.round((hour * 60) / 10) * 10;
  return `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;
};

/** The light needs the whole statement on one screen; very short screens keep the page layout. */
const LIGHT_QUERY = `${FULL_MOTION} and (min-height: 480px)`;

/*
 * Studio introduction — the studio's way of working, as one sentence.
 *
 * "We design from the light inwards: first the light, then the space it
 * reveals, the surfaces it falls on, and last, the objects you keep." Each step
 * is set smaller than the last and further along the page, the order of the
 * studio's attention drawn as a cascade, with a note in the margin of each step
 * and a short paragraph on the studio.
 *
 * With motion allowed, the spread holds still while the wall dims to the hour
 * before sunrise and the first light of the day moves down the cascade (see
 * studio-intro-light.ts), ending in daylight at 06:30, where the Rotunda's day
 * begins. Otherwise (reduced motion, no script, very short screens) the same
 * composition stands on the page as it is.
 */
export function StudioIntro() {
  const rootRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const partRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    const track = trackRef.current;
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!root || !track || !stage || !canvas) return;

    const mm = gsap.matchMedia();
    mm.add(LIGHT_QUERY, () => {
      let disposed = false;
      let dawn: { dispose: () => void } | undefined;
      let shownTime = "";
      let shownPart = "";

      const onHour = (hour: number, sunUp: boolean) => {
        const time = formatHour(hour);
        if (time !== shownTime && timeRef.current) timeRef.current.textContent = shownTime = time;
        const part = sunUp ? studioIntro.dawn.after : studioIntro.dawn.before;
        if (part !== shownPart && partRef.current) partRef.current.textContent = shownPart = part;
      };

      const start = async () => {
        try {
          const { createDawn } = await import("./studio-intro-light");
          // Measure with the final fonts: the patch is placed on the set lines.
          await document.fonts?.ready;
          if (disposed) return;
          root.dataset.mode = "light";
          const steps = [...root.querySelectorAll<HTMLElement>("[data-intro-phrase]")].map((phrase, i) => ({
            phrase,
            note: root.querySelector<HTMLElement>(`[data-intro-note="${i}"]`) ?? phrase,
          }));
          dawn = createDawn({ root, track, stage, canvas, steps, onHour });
          // The track has grown: everything after it moves down.
          ScrollTrigger.refresh();
        } catch (error) {
          delete root.dataset.mode;
          console.warn("[FAI] Studio introduction stays in its page layout.", error);
        }
      };
      void start();

      return () => {
        disposed = true;
        dawn?.dispose();
        delete root.dataset.mode;
        ScrollTrigger.refresh();
      };
    });
    return () => mm.revert();
  }, []);

  const { kicker, steps } = studioIntro;

  return (
    <section ref={rootRef} className={styles.intro} aria-labelledby="studio-intro-title">
      <div ref={trackRef} className={styles.track}>
        <div ref={stageRef} className={styles.stage}>
          <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />

          <div className={styles.head}>
            <ChapterLabel index={studioIntro.index} label={studioIntro.label} className={styles.chapter} />
            {/* The hour of the light on the wall (decorative; shown with the light only). */}
            <p className={styles.clock} aria-hidden="true">
              <span ref={timeRef} className={styles.time}>
                05:30
              </span>
              <span ref={partRef} className="type-label">
                {studioIntro.dawn.before}
              </span>
            </p>
          </div>

          <div className={styles.composition}>
            {/* The letters' shadows: a copy of the statement, offset along the light. */}
            <div className={cx(styles.cascade, styles.shadow)} aria-hidden="true">
              <span className={cx(styles.kicker, "type-display-m")}>{kicker}</span>
              {steps.map((step, i) => (
                <span key={step.term} className={cx(styles.phrase, "type-display-m")} data-step={i}>
                  {step.phrase}
                </span>
              ))}
            </div>

            <h2 id="studio-intro-title" className={cx(styles.cascade, styles.statement)}>
              <span className={cx(styles.kicker, "type-display-m")}>{kicker}</span>
              {steps.map((step, i) => (
                <span key={step.term} className={cx(styles.phrase, "type-display-m")} data-step={i} data-intro-phrase>
                  {" "}
                  {step.phrase}
                </span>
              ))}
            </h2>

            <dl className={cx(styles.cascade, styles.notes)}>
              {steps.map((step, i) => (
                <div key={step.term} className={styles.note} data-step={i} data-intro-note={i}>
                  <dt className={cx(styles.term, "type-label")}>{step.term}</dt>
                  <dd className={cx(styles.noteText, "type-caption")}>{step.note}</dd>
                </div>
              ))}
            </dl>

            <p className={cx(styles.paragraph, "type-body")}>{studioIntro.paragraph}</p>
          </div>
        </div>
      </div>

      {/* Portrait screens: the paragraph follows the spread instead of crowding it. */}
      <div className={styles.coda}>
        <p className={cx(styles.codaText, "type-body")}>{studioIntro.paragraph}</p>
      </div>
    </section>
  );
}
