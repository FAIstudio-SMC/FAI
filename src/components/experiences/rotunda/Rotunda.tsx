"use client";

import Image, { getImageProps } from "next/image";
import { useEffect, useRef } from "react";

import { ChapterLabel } from "@/components/ui/ChapterLabel";
import { cx } from "@/lib/cx";
import { FULL_MOTION, gsap, ScrollTrigger } from "@/lib/gsap";

import { rotunda } from "./rotunda-content";
import { HANG } from "./rotunda-installation";
import type { RotundaFrame, RotundaScene } from "./rotunda-scene";
import styles from "./Rotunda.module.css";

const pad = (n: number) => String(n).padStart(2, "0");

/** "50% 60%" → [0.5, 0.6] */
const parseFocus = (focus = "50% 50%"): [number, number] => {
  const [x, y] = focus.split(/\s+/).map((v) => parseFloat(v) / 100);
  return [Number.isFinite(x) ? x : 0.5, Number.isFinite(y) ? y : 0.5];
};

/** 7.62 → "07:40": to the nearest ten minutes, so the clock settles rather than flickers. */
const formatHour = (hour: number) => {
  const minutes = Math.round((hour * 60) / 10) * 10;
  return `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;
};

const daypart = (hour: number) =>
  hour < 7 ? "First light" : hour < 11 ? "Morning" : hour < 14 ? "Midday" : hour < 17.5 ? "Afternoon" : hour < 20 ? "Evening" : "Dusk";

/** Key plan: a point on the wall (θ in radians, 0 at the top, clockwise), in room radii. */
const onWall = (theta: number, r = 1) => [Math.sin(theta) * r, -Math.cos(theta) * r] as const;
const DOOR_HALF = (10 * Math.PI) / 180;
const [doorLeftX, doorLeftY] = onWall(Math.PI + DOOR_HALF);
const [doorRightX, doorRightY] = onWall(Math.PI - DOOR_HALF);
const WALL_PATH = `M${doorLeftX.toFixed(3)} ${doorLeftY.toFixed(3)}A1 1 0 1 1 ${doorRightX.toFixed(3)} ${doorRightY.toFixed(3)}`;

/** Photograph widths available to the optimiser, for the installation's textures. */
const TEXTURE_WIDTHS = [828, 1080, 1200, 1920];

/*
 * The Rotunda — interiors as one day of light inside a round room.
 *
 * The page holds a plain, accessible column of photographs with captions. With
 * motion allowed and WebGL available, it becomes an installation: an arched
 * door cut into the page (the chapter's title set beside it like an exhibition
 * entrance), a limewashed room where one patch of sunlight travels around the
 * walls from morning to evening, and a way back out at dusk. A gallery label
 * names the room in the light; a clock and a key plan keep time and place.
 * Without WebGL, with reduced motion or on any error, the editorial column
 * remains.
 */
export function Rotunda() {
  const rootRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const facadeRef = useRef<HTMLElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const partRef = useRef<HTMLSpanElement>(null);
  const eyeRef = useRef<SVGCircleElement>(null);
  const viewRef = useRef<SVGPathElement>(null);
  const sunRef = useRef<SVGCircleElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    const track = trackRef.current;
    const canvas = canvasRef.current;
    const facade = facadeRef.current;
    const overlay = overlayRef.current;
    if (!root || !track || !canvas || !facade || !overlay) return;

    const mm = gsap.matchMedia();
    mm.add(FULL_MOTION, () => {
      let disposed = false;
      let scene: RotundaScene | undefined;
      const labels = [...root.querySelectorAll<HTMLElement>("[data-room-label]")];

      let room = -2;
      let shownTime = "";
      let shownPart = "";
      const onFrame = (frame: RotundaFrame) => {
        const { x, y, k, opacity } = frame.facade;
        facade.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${k.toFixed(4)})`;
        facade.style.opacity = opacity.toFixed(3);
        facade.style.pointerEvents = opacity < 0.5 ? "none" : "";
        overlay.style.opacity = frame.inside.toFixed(3);

        const time = formatHour(frame.hour);
        if (time !== shownTime && timeRef.current) timeRef.current.textContent = shownTime = time;
        const part = daypart(frame.hour);
        if (part !== shownPart && partRef.current) partRef.current.textContent = shownPart = part;

        const plan = frame.plan;
        eyeRef.current?.setAttribute("cx", plan.x.toFixed(3));
        eyeRef.current?.setAttribute("cy", plan.z.toFixed(3));
        const reach = 0.46;
        const [ax, ay] = [plan.x + Math.sin(plan.yaw - plan.halfFov) * reach, plan.z - Math.cos(plan.yaw - plan.halfFov) * reach];
        const [bx, by] = [plan.x + Math.sin(plan.yaw + plan.halfFov) * reach, plan.z - Math.cos(plan.yaw + plan.halfFov) * reach];
        viewRef.current?.setAttribute(
          "d",
          `M${plan.x.toFixed(3)} ${plan.z.toFixed(3)}L${ax.toFixed(3)} ${ay.toFixed(3)}L${bx.toFixed(3)} ${by.toFixed(3)}Z`,
        );
        const [sx, sy] = onWall(plan.sun, 0.86);
        sunRef.current?.setAttribute("cx", sx.toFixed(3));
        sunRef.current?.setAttribute("cy", sy.toFixed(3));
        sunRef.current?.style.setProperty("opacity", plan.sunAmount.toFixed(3));

        if (frame.room !== room) {
          room = frame.room;
          labels.forEach((label, i) => label.toggleAttribute("data-active", i === room));
        }
      };

      const start = async () => {
        try {
          const { createRotundaScene } = await import("./rotunda-scene");
          if (disposed) return;
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const created = await createRotundaScene({
            canvas,
            track,
            facade,
            onFrame,
            images: rotunda.rooms.map((item) => {
              const aspect = item.photo.src.width / item.photo.src.height;
              // The tallest a print is ever drawn, in device pixels, picks the rendition.
              const want = window.innerHeight * dpr * 0.85 * aspect * 0.9;
              const width = TEXTURE_WIDTHS.find((w) => w >= want) ?? TEXTURE_WIDTHS[TEXTURE_WIDTHS.length - 1];
              // getImageProps' src is the 2x candidate, so ask for half (same pipeline as next/image).
              const { props } = getImageProps({ src: item.photo.src, alt: "", width: width / 2, quality: 80 });
              return { url: props.src, aspect, focus: parseFocus(item.focus ?? item.photo.focus) };
            }),
          });
          if (disposed) return created.dispose();
          scene = created;
          root.dataset.mode = "webgl";
          created.start();
          ScrollTrigger.refresh();
        } catch (error) {
          console.warn("[FAI] Rotunda stays in its static layout.", error);
        }
      };

      // Load three.js and the photographs only as the installation approaches.
      const io = new IntersectionObserver(
        ([entry]) => {
          if (!entry.isIntersecting) return;
          io.disconnect();
          void start();
        },
        { rootMargin: "100% 0px" },
      );
      io.observe(root);

      return () => {
        disposed = true;
        io.disconnect();
        scene?.dispose();
        facade.style.removeProperty("pointer-events");
        overlay.style.removeProperty("opacity");
        delete root.dataset.mode;
        ScrollTrigger.refresh();
      };
    });
    return () => mm.revert();
  }, []);

  const total = pad(rotunda.rooms.length);

  return (
    <section ref={rootRef} className={styles.rotunda} aria-labelledby="rotunda-title">
      <div ref={trackRef} className={styles.installation}>
        <div className={styles.stage}>
          <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />

          {/* The chapter's entrance text: above the column, or on the page beside the door. */}
          <header ref={facadeRef} className={cx("page-grid", styles.intro)}>
            <ChapterLabel index={rotunda.index} label={rotunda.label} className={styles.chapter} />
            <h2 id="rotunda-title" className={cx(styles.title, "type-display-l")}>
              {rotunda.title}
            </h2>
            <p className={cx(styles.lead, "type-lead")}>{rotunda.lead}</p>
          </header>

          {/* Inside the room: the gallery label, the hour and a key plan (decorative). */}
          <div ref={overlayRef} className={styles.overlay} aria-hidden="true">
            <div className={styles.labels}>
              {rotunda.rooms.map((item, i) => (
                <div key={item.name} className={styles.label} data-room-label>
                  <p className={cx(styles.count, "type-index")}>
                    {pad(i + 1)} <span className={styles.countRule} /> {total}
                  </p>
                  <p className={cx(styles.name, "type-display-m")}>{item.name}</p>
                  <p className={cx(styles.note, "type-small")}>{item.note}</p>
                  <p className={cx(styles.materials, "type-label")}>{item.materials.join(" · ")}</p>
                </div>
              ))}
            </div>
            <div className={styles.key}>
              <p className={styles.clock}>
                <span ref={timeRef} className={styles.time}>
                  06:30
                </span>
                <span ref={partRef} className={cx(styles.daypart, "type-label")}>
                  First light
                </span>
              </p>
              <svg className={styles.plan} viewBox="-1.25 -1.25 2.5 2.5">
                <path className={styles.planWall} d={WALL_PATH} />
                {HANG.map((hang) => {
                  // Fixed precision, so server and client render identical attributes.
                  const theta = (hang.theta * Math.PI) / 180;
                  const [x1, y1] = onWall(theta, 0.97).map((v) => v.toFixed(3));
                  const [x2, y2] = onWall(theta, 0.82).map((v) => v.toFixed(3));
                  return <line key={hang.theta} className={styles.planWork} x1={x1} y1={y1} x2={x2} y2={y2} />;
                })}
                <path ref={viewRef} className={styles.planView} />
                <circle ref={sunRef} className={styles.planSun} r={0.09} cx={0} cy={-0.86} />
                <circle ref={eyeRef} className={styles.planEye} r={0.05} cx={0} cy={2} />
              </svg>
            </div>
          </div>
        </div>

        <ol className={styles.column}>
          {rotunda.rooms.map((item, i) => (
            <li key={item.name} className={styles.room}>
              <figure className={styles.figure}>
                <div className={styles.print} style={{ background: item.photo.tone }}>
                  <Image
                    src={item.photo.src}
                    alt={item.photo.alt}
                    fill
                    sizes="(max-width: 760px) 60vw, (max-width: 1100px) 34vw, 22vw"
                    quality={80}
                    className={styles.image}
                    style={{ objectPosition: item.focus ?? item.photo.focus ?? "50% 50%" }}
                  />
                </div>
                <figcaption className={styles.caption}>
                  <span className={cx(styles.count, "type-index")}>
                    {pad(i + 1)} / {total}
                  </span>
                  <span className={cx(styles.captionName, "type-display-s")}>{item.name}</span>
                  <span className={cx(styles.note, "type-small")}>{item.note}</span>
                  <span className={cx(styles.materials, "type-label")}>{item.materials.join(" · ")}</span>
                </figcaption>
              </figure>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
