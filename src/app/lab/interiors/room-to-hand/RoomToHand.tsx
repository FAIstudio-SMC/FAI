"use client";

import { useRef } from "react";
import type { CSSProperties } from "react";

import { ArrowLink } from "@/components/ui/ArrowLink";
import { ChapterLabel } from "@/components/ui/ChapterLabel";
import { cx } from "@/lib/cx";
import { FULL_MOTION, gsap, useGSAP } from "@/lib/gsap";

import { chapter, hd, rooms } from "../interiors-content";
import type { Room } from "../interiors-content";
import styles from "./room-to-hand.module.css";

/*
 * Demo B, "Room to hand": from seeing a room to standing close enough to touch it.
 *
 * Each room holds still as a framed plate (never the whole screen), then the scroll carries the view
 * in, toward the material the room is remembered by, until its grain fills the frame. The material is
 * named as you arrive; a readout under the plate counts the magnification. Then the next room.
 * The view moves within the image only (it never shows past its edges). Scroll lengths are CSS.
 * On a phone, or with reduced motion: each room, then its close-up beside it, still.
 */
const PLAY = `(min-width: 900px) and (orientation: landscape) and ${FULL_MOTION}`;

const signatureOf = (r: Room) => r.materials.find((m) => m.id === r.signature.id)!;

export function RoomToHand() {
  const root = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(PLAY, () => {
        const scenes = gsap.utils.toArray<HTMLElement>("[data-scene]", root.current);
        scenes.forEach((scene, i) => {
          const r = rooms[i];
          const focus = r.signature.focus ?? signatureOf(r).focus;
          const frame = scene.querySelector<HTMLElement>("[data-frame]")!;
          const img = scene.querySelector<HTMLElement>("[data-view]")!;
          const readout = scene.querySelector<HTMLElement>("[data-readout]")!;
          const roomText = scene.querySelector<HTMLElement>("[data-room-text]")!;
          const matText = scene.querySelector<HTMLElement>("[data-material-text]")!;
          const lines = scene.querySelectorAll<HTMLElement>("[data-line]");
          const view = { e: 0 };
          const zoom = r.signature.zoom;

          // The view's scale grows evenly (geometrically) and its centre travels from the room's middle
          // to the material, held so the frame never shows past the image's edges.
          const place = () => {
            const W = frame.clientWidth;
            const H = frame.clientHeight;
            const s = Math.pow(zoom, view.e);
            const fx = (focus[0] / 100) * W;
            const fy = (focus[1] / 100) * H;
            const cx = W / 2 + (fx - W / 2) * view.e;
            const cy = H / 2 + (fy - H / 2) * view.e;
            const hx = W / (2 * s);
            const hy = H / (2 * s);
            const x = Math.min(W - hx, Math.max(hx, cx));
            const y = Math.min(H - hy, Math.max(hy, cy));
            img.style.transform = `translate3d(${W / 2 - s * x}px, ${H / 2 - s * y}px, 0) scale(${s})`;
            readout.textContent = `×${s.toFixed(1)}`;
          };

          const tl = gsap.timeline({
            defaults: { ease: "none" },
            scrollTrigger: { trigger: scene, start: "top top", end: "bottom bottom", scrub: 0.6, invalidateOnRefresh: true, onRefresh: place },
          });
          tl.to(view, { e: 1, duration: 0.6, ease: "power2.inOut", onUpdate: place }, 0.14)
            .to(roomText, { autoAlpha: 0.28, duration: 0.2 }, 0.5)
            .fromTo(matText, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.14 }, 0.62)
            .fromTo(lines, { yPercent: 100 }, { yPercent: 0, duration: 0.18, stagger: 0.03, ease: "power2.out" }, 0.62)
            .to({}, { duration: 0.16 });
          place();
        });
        return () => {
          scenes.forEach((scene) => {
            const img = scene.querySelector<HTMLElement>("[data-view]");
            if (img) img.style.removeProperty("transform");
          });
        };
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  return (
    <section ref={root} className={styles.section} aria-labelledby="interiors-title">
      <div className={styles.head}>
        <ChapterLabel index={chapter.index} label={chapter.label} className={styles.chapter} />
        <h2 id="interiors-title" className={styles.title}>
          {chapter.title}
        </h2>
        <div className={styles.intro}>
          <p className={cx(styles.lead, "type-display-s")}>{chapter.lead}</p>
          <p className={cx(styles.body, "type-body")}>{chapter.body}</p>
        </div>
      </div>

      <ol className={styles.scenes}>
        {rooms.map((r) => {
          const sig = signatureOf(r);
          const others = r.materials.filter((m) => m.id !== sig.id).map((m) => m.name);
          return (
            <li key={r.key} className={styles.scene} data-scene style={{ "--ar": r.w / r.h } as CSSProperties}>
              <div className={styles.stage}>
                <figure className={styles.plate}>
                  <div className={styles.frame} data-frame>
                    {/* eslint-disable-next-line @next/next/no-img-element -- lab demo: prepared web copies */}
                    <img className={styles.view} data-view src={hd(r.key)} width={r.w} height={r.h} alt={r.alt} loading="lazy" decoding="async" />
                  </div>
                  <figcaption className={cx(styles.caption, "type-label")}>
                    <span data-readout>×1.0</span>
                    {r.visual && <span>Visualisation</span>}
                  </figcaption>
                </figure>

                {/* The close-up (a phone, or reduced motion): the same material, near. */}
                <div className={styles.close} aria-hidden="true">
                  <div
                    className={styles.closeFrame}
                    style={
                      {
                        "--fxn": (r.signature.focus ?? sig.focus)[0],
                        "--fyn": (r.signature.focus ?? sig.focus)[1],
                        "--z": r.signature.zoom,
                      } as CSSProperties
                    }
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- lab demo: prepared web copies */}
                    <img className={styles.closeImg} src={hd(r.key)} width={r.w} height={r.h} alt="" loading="lazy" decoding="async" />
                  </div>
                </div>

                <div className={styles.text}>
                  <div className={styles.roomText} data-room-text>
                    <p className={cx(styles.kind, "type-label")}>{r.kind}</p>
                    <h3 className={styles.roomTitle}>{r.title}</h3>
                    <p className={cx(styles.roomLine, "type-body")}>{r.line}</p>
                  </div>

                  <div className={styles.materialText} data-material-text>
                    <p className={cx(styles.closer, "type-label")}>Up close</p>
                    <p className={styles.materialName}>
                      <span className={styles.mask}>
                        <span data-line>{sig.name}</span>
                      </span>
                    </p>
                    <p className={cx(styles.materialLine, "type-lead")}>
                      <span className={styles.mask}>
                        <span data-line>{r.signature.line}</span>
                      </span>
                    </p>
                    <p className={cx(styles.others, "type-small")}>
                      <span className={styles.mask}>
                        <span data-line>Also in this room: {others.join(", ").toLowerCase()}.</span>
                      </span>
                    </p>
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      <div className={styles.end}>
        <ArrowLink href={chapter.link.href}>{chapter.link.label}</ArrowLink>
      </div>
    </section>
  );
}
