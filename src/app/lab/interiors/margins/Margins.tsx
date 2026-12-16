"use client";

import { useRef, useState } from "react";
import type { CSSProperties } from "react";

import { ArrowLink } from "@/components/ui/ArrowLink";
import { ChapterLabel } from "@/components/ui/ChapterLabel";
import { withBase } from "@/lib/base-path";
import { cx } from "@/lib/cx";
import { FULL_MOTION, gsap, useGSAP } from "@/lib/gsap";

import details from "../../../../../public/lab/interiors/details.json";
import { chapter, plate, rooms } from "../interiors-content";
import type { Room } from "../interiors-content";
import styles from "./margins.module.css";

/*
 * Demo C, "Margins": the rooms as the spreads of a monograph.
 *
 * Each room is a plate, set with its two details in the margins: close-ups cut from the room itself at
 * full resolution. Printer's crop marks on the plate show where each detail was taken; pointing at a
 * detail (or tapping it) lights its place in the room and names it there. The materials are named in
 * one sentence beside the room. As a spread arrives, its crop marks are drawn and each detail comes in
 * from the room's scale to its own. The spreads differ in their composition, as pages do.
 */
const PLAY = `(min-width: 900px) and (orientation: landscape) and ${FULL_MOTION}`;

type Detail = (typeof details)["int1"][number];

const sentence = (r: Room) => {
  const names = r.materials.map((m) => m.name.toLowerCase());
  const text = `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}.`;
  return text.charAt(0).toUpperCase() + text.slice(1);
};

export function Margins() {
  const root = useRef<HTMLElement>(null);
  const [lit, setLit] = useState<string | null>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(PLAY, () => {
        gsap.utils.toArray<HTMLElement>("[data-spread]", root.current).forEach((spread) => {
          const frame = spread.querySelector<HTMLElement>("[data-frame]")!;
          gsap.fromTo(
            spread.querySelectorAll("[data-corner]"),
            { scale: 0 },
            { scale: 1, ease: "none", stagger: 0.015, scrollTrigger: { trigger: frame, start: "top 78%", end: "top 30%", scrub: 0.5 } },
          );
          spread.querySelectorAll<HTMLElement>("[data-detail]").forEach((detail, j) => {
            const img = detail.querySelector<HTMLElement>("[data-zoom]")!;
            gsap.fromTo(
              img,
              { scale: Number(img.dataset.from) },
              { scale: 1, ease: "none", scrollTrigger: { trigger: detail, start: "top bottom", end: "center 45%", scrub: 0.6 } },
            );
            const depth = j === 0 ? 36 : 84;
            gsap.fromTo(detail, { y: depth }, { y: -depth, ease: "none", scrollTrigger: { trigger: spread, start: "top bottom", end: "bottom top", scrub: true } });
          });
        });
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

      <div className={styles.spreads}>
        {rooms.map((r, i) => {
          const ds = (details as Record<string, Detail[]>)[r.key];
          const nameOf = (id: string) => r.materials.find((m) => m.id === id)!;
          return (
            <article key={r.key} className={styles.spread} data-spread data-layout={"abcd"[i]} aria-labelledby={`room-${r.key}`}>
              <figure className={styles.plate}>
                <div className={styles.frame} data-frame style={{ "--ar": r.w / r.h } as CSSProperties}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- lab demo: prepared web copies */}
                  <img src={plate(r.key)} width={r.w} height={r.h} alt={r.alt} loading="lazy" decoding="async" />
                  {ds.map((d) => (
                    <span
                      key={d.id}
                      className={styles.crop}
                      data-lit={lit === `${r.key}:${d.id}` || undefined}
                      style={{ left: `${d.crop[0]}%`, top: `${d.crop[1]}%`, width: `${d.crop[2]}%`, height: `${d.crop[3]}%` }}
                      aria-hidden="true"
                    >
                      {(["tl", "tr", "br", "bl"] as const).map((c) => (
                        <i key={c} className={styles.corner} data-corner={c} />
                      ))}
                      <span className={styles.cropName}>{nameOf(d.id).name}</span>
                    </span>
                  ))}
                </div>
                {r.visual && <figcaption className={cx(styles.caption, "type-label")}>Visualisation</figcaption>}
              </figure>

              <div className={styles.text}>
                <p className={cx(styles.kind, "type-label")}>{r.kind}</p>
                <h3 id={`room-${r.key}`} className={styles.roomTitle}>
                  {r.title}
                </h3>
                <p className={cx(styles.roomLine, "type-body")}>{r.line}</p>
                <p className={cx(styles.materials, "type-small")}>{sentence(r)}</p>
              </div>

              {ds.map((d, j) => {
                const m = nameOf(d.id);
                const key = `${r.key}:${d.id}`;
                const [ex, ey, ew, eh] = d.inE;
                return (
                  <figure
                    key={d.id}
                    className={styles.detail}
                    data-detail
                    data-n={j}
                    data-lit={lit === key || undefined}
                    onPointerEnter={(e) => e.pointerType === "mouse" && setLit(key)}
                    onPointerLeave={(e) => e.pointerType === "mouse" && setLit(null)}
                    onClick={() => setLit((v) => (v === key ? null : key))}
                  >
                    <div className={styles.hang}>
                    <div className={styles.detailFrame} style={{ "--dar": d.ar } as CSSProperties}>
                      {/* eslint-disable-next-line @next/next/no-img-element -- lab demo: prepared web copies */}
                      <img
                        data-zoom
                        data-from={(ew / 100).toFixed(3)}
                        src={withBase(`/lab/interiors/${d.file}`)}
                        width={d.w}
                        height={d.h}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        style={{
                          width: `${(100 / ew) * 100}%`,
                          left: `${(-ex / ew) * 100}%`,
                          top: `${(-ey / eh) * 100}%`,
                          transformOrigin: `${ex + ew / 2}% ${ey + eh / 2}%`,
                        }}
                      />
                    </div>
                    <figcaption className={styles.detailCaption}>
                      <span className={styles.detailName}>{m.name}</span>
                      <span className="type-small">{m.note}</span>
                    </figcaption>
                    </div>
                  </figure>
                );
              })}
            </article>
          );
        })}
      </div>

      <div className={styles.end}>
        <ArrowLink href={chapter.link.href}>{chapter.link.label}</ArrowLink>
      </div>
    </section>
  );
}
