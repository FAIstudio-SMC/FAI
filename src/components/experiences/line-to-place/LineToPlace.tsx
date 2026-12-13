"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";

import { withBase } from "@/lib/base-path";
import { cx } from "@/lib/cx";

import type { Anchor, LineHouseScene, PlateKind } from "./line-house-scene";
import { GRID_BUBBLES, lineToPlace as c, type Note } from "./line-to-place-content";
import styles from "./LineToPlace.module.css";

const BASE = withBase("/lab/line-to-place/");

/*
 * Line to Place — static art direction for the architecture chapter.
 *
 * An original concept house (Line House, built procedurally in Blender) seen
 * four ways on one page: the cover reads the whole transformation along the
 * wall (drawing → white model → matter); then the plan, the white model and the
 * materials as separate plates; and finally the realised room, rendered in
 * Cycles from the same model. The three.js plates are live renders of the
 * Blender-authored GLB with its baked light. No scroll choreography yet: this
 * establishes the building, its light, its framing and its typography.
 */
export function LineToPlace() {
  const rootRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scaleRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    const canvas = canvasRef.current;
    if (!root || !canvas) return;
    let disposed = false;
    let scene: LineHouseScene | undefined;

    (async () => {
      try {
        const { createLineHouse } = await import("./line-house-scene");
        await document.fonts?.ready;
        if (disposed) return;
        const plates = [...root.querySelectorAll<HTMLElement>("[data-plate]")].map((plate) => {
          const view = plate.querySelector<HTMLElement>("[data-view]")!;
          const vec = (v?: string) => (v ? (v.split(",").map(Number) as Anchor["at"]) : undefined);
          const anchors: Anchor[] = [...view.querySelectorAll<HTMLElement>("[data-at]")].map((el) => {
            const { at, side, portraitAt, portraitSide } = el.dataset;
            const portrait = portraitAt || portraitSide ? { at: vec(portraitAt), side: portraitSide } : undefined;
            return { el, at: vec(at)!, side, portrait };
          });
          return { kind: plate.dataset.plate as PlateKind, view, anchors };
        });
        const created = await createLineHouse({
          canvas,
          host: root,
          plates,
          base: BASE,
          onPlanScale: (mpp, portrait) => {
            scaleRef.current?.style.setProperty("--ten-metres", `${(10 / mpp).toFixed(1)}px`);
            root.style.setProperty("--north", portrait ? "-90deg" : "0deg");
          },
        });
        if (disposed) created.dispose();
        else {
          scene = created;
          root.dataset.ready = "";
        }
      } catch (error) {
        root.dataset.fallback = "";
        console.warn("[FAI] Line to Place needs WebGL; the plates stay as text.", error);
      }
    })();

    return () => {
      disposed = true;
      scene?.dispose();
    };
  }, []);

  return (
    <section ref={rootRef} className={styles.ltp} aria-labelledby="ltp-title">
      <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />

      {/* Cover: the whole transformation in one image. */}
      <div className={styles.cover} data-plate="cover">
        <div className={styles.view} data-view aria-hidden="true">
          {c.coverNotes.map((n) => (
            <Pin key={n.text} note={n} className={styles.stage} />
          ))}
        </div>
        <p className={cx(styles.coverLabel, "type-label")}>{c.label}</p>
        <h1 id="ltp-title" className={styles.title}>
          <span className={cx(styles.titleLine, "type-display-xl")}>{c.title[0]}</span>{" "}
          <span className={cx(styles.titlePlace, "type-display-xl")}>{c.title[1]}</span>
        </h1>
        <div className={styles.coverFoot}>
          <p className={cx(styles.lead, "type-lead")}>{c.lead}</p>
          <p className={cx(styles.credit, "type-caption")}>{c.credit}</p>
        </div>
      </div>

      {/* I. The plan. */}
      <article className={cx(styles.plate, styles.planPlate)} data-plate="plan" aria-labelledby="ltp-plan">
        <header className={styles.text}>
          <p className={cx(styles.index, "type-index")}>{c.plan.index}.</p>
          <h2 id="ltp-plan" className={cx(styles.heading, "type-display-m")}>
            {c.plan.heading}
          </h2>
          <p className={cx(styles.body, "type-body")}>{c.plan.body}</p>
        </header>
        <div className={styles.view} data-view aria-hidden="true">
          {c.plan.rooms.map((n) => (
            <Pin key={n.text} note={n} className={styles.room} />
          ))}
          {c.plan.dimensions.map((n, i) => (
            <Pin key={`${n.text}-${i}`} note={n} className={styles.dimension} />
          ))}
          {GRID_BUBBLES.map((b) => (
            <span key={b.label} className={styles.bubble} data-at={b.at.join(",")}>
              <span>{b.label}</span>
            </span>
          ))}
          <div ref={scaleRef} className={styles.legend}>
            <svg className={styles.north} viewBox="-12 -16 24 32" aria-hidden="true">
              <circle r="9" fill="none" stroke="currentColor" strokeWidth="0.75" />
              <path d="M0 -13 L3.2 4 L0 1.8 L-3.2 4 Z" fill="currentColor" />
            </svg>
            <span className={cx(styles.northLabel, "type-label")}>N</span>
            <span className={styles.scale}>
              <span className={styles.scaleBar} />
              <span className={cx(styles.scaleText, "type-label")}>0</span>
              <span className={cx(styles.scaleText, "type-label")}>5</span>
              <span className={cx(styles.scaleText, "type-label")}>10 m</span>
            </span>
          </div>
          <p className={styles.sheet}>
            {c.plan.sheet.map((line) => (
              <span key={line} className="type-label">
                {line}
              </span>
            ))}
          </p>
        </div>
      </article>

      {/* II. The form. */}
      <article className={cx(styles.plate, styles.formPlate)} data-plate="form" aria-labelledby="ltp-form">
        <div className={styles.view} data-view aria-hidden="true">
          {c.form.notes.map((n) => (
            <Pin key={n.text} note={n} className={styles.callout} />
          ))}
        </div>
        <header className={styles.text}>
          <p className={cx(styles.index, "type-index")}>{c.form.index}.</p>
          <h2 id="ltp-form" className={cx(styles.heading, "type-display-m")}>
            {c.form.heading}
          </h2>
          <p className={cx(styles.body, "type-body")}>{c.form.body}</p>
        </header>
      </article>

      {/* III. Matter. */}
      <article className={cx(styles.plate, styles.matterPlate)} data-plate="matter" aria-labelledby="ltp-matter">
        <div className={styles.view} data-view aria-hidden="true">
          {c.matter.notes.map((n) => (
            <Pin key={n.text} note={n} className={styles.callout} />
          ))}
        </div>
        <header className={styles.text}>
          <p className={cx(styles.index, "type-index")}>{c.matter.index}.</p>
          <h2 id="ltp-matter" className={cx(styles.heading, "type-display-m")}>
            {c.matter.heading}
          </h2>
          <p className={cx(styles.body, "type-body")}>{c.matter.body}</p>
        </header>
      </article>

      {/* IV. The place: prerendered (Cycles), from the same model. */}
      <article className={cx(styles.plate, styles.placePlate)} aria-labelledby="ltp-place">
        <figure className={styles.placeFigure}>
          <Image
            src={c.place.image.src}
            width={c.place.image.width}
            height={c.place.image.height}
            alt={c.place.image.alt}
            sizes="(max-aspect-ratio: 9/10) 100vw, 72vw"
            quality={80}
            className={styles.placeImage}
          />
          <figcaption className={cx(styles.caption, "type-caption")}>{c.place.caption}</figcaption>
        </figure>
        <header className={styles.text}>
          <p className={cx(styles.index, "type-index")}>{c.place.index}.</p>
          <h2 id="ltp-place" className={cx(styles.heading, "type-display-m")}>
            {c.place.heading}
          </h2>
          <p className={cx(styles.body, "type-body")}>{c.place.body}</p>
        </header>
      </article>
    </section>
  );
}

/** A label pinned to a point of the model (positioned by the scene). */
function Pin({ note, className }: { note: Note; className: string }) {
  const portrait = note.portrait;
  return (
    <span
      className={cx(styles.pin, className)}
      data-at={note.at.join(",")}
      data-side={note.side ?? "below"}
      data-portrait-at={portrait ? portrait.at?.join(",") : undefined}
      data-portrait-side={portrait ? portrait.side : undefined}
      data-portrait-hidden={portrait === false ? "" : undefined}
    >
      <span className="type-label">{note.text}</span>
    </span>
  );
}
