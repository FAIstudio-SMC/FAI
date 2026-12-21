"use client";

import Image from "next/image";
import type { CSSProperties } from "react";
import { useRef } from "react";

import { ChapterLabel } from "@/components/ui/ChapterLabel";
import { objects } from "@/content/objects";
import { furniture } from "@/content/site";
import { cx } from "@/lib/cx";
import { FULL_MOTION, gsap, ScrollTrigger, useGSAP } from "@/lib/gsap";

import styles from "./ObjectsToKeep.module.css";

/** The staged version: a wide, landscape screen with motion (else the plates follow each other, and the row is swiped). */
const PLAY = `(min-width: 900px) and (orientation: landscape) and ${FULL_MOTION}`;

const pad = (n: number) => String(n).padStart(2, "0");

/*
 * Objects to keep — the furniture chapter.
 *
 * Two pieces are met alone first: each appears as a specimen on the bare page, nothing beside it,
 * then steps aside while the room it belongs to rises next to it. After them the collection opens
 * sideways: four further pieces in one even rhythm, each photograph drifting slightly inside its frame and
 * standing in a slight warm glow, the piece in the middle of the screen the one fully lit. The row
 * follows the scroll freely and ends on its last photograph. Then the page turns down again into a
 * short coda: one line, and the way into the whole collection.
 *
 * Like the homepage's other scored chapters, every scroll length is set in CSS (sticky screens in tall
 * tracks), so the page has its final length from the first paint and anchor jumps land where they aim.
 */
export function ObjectsToKeep() {
  const root = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(PLAY, () => {
        const section = root.current!;

        // Specimens: the piece alone, then it steps aside and its room rises.
        gsap.utils.toArray<HTMLElement>("[data-stage]", section).forEach((stage) => {
          const spec = stage.querySelector<HTMLElement>("[data-spec]")!;
          const room = stage.querySelector<HTMLElement>("[data-room]")!;
          const roomImg = room.querySelector("img")!;
          const card = stage.querySelector<HTMLElement>("[data-card]")!;
          const anchor = stage.querySelector<HTMLElement>("[data-anchor]")!;
          const scene = stage.parentElement!;
          // The specimen comes to rest in the anchor's box (bottom left), scaled down from its centred size.
          const to = () => {
            const s = spec.getBoundingClientRect();
            const a = anchor.getBoundingClientRect();
            return { x: a.left - s.left, y: a.bottom - s.bottom, scale: Math.min(a.height / s.height, a.width / s.width) };
          };
          gsap
            .timeline({
              defaults: { ease: "none" },
              scrollTrigger: { trigger: scene, start: "top top", end: "bottom bottom", scrub: 0.7, invalidateOnRefresh: true },
            })
            .set(spec, { transformOrigin: "0% 100%" })
            .to(spec, { x: () => to().x, y: () => to().y, scale: () => to().scale, ease: "power2.inOut", duration: 0.5 }, 0.16)
            .fromTo(room, { clipPath: "inset(100% 0% 0% 0%)" }, { clipPath: "inset(0% 0% 0% 0%)", ease: "power2.inOut", duration: 0.5 }, 0.3)
            .fromTo(roomImg, { scale: 1.14 }, { scale: 1, ease: "power2.out", duration: 0.62 }, 0.3)
            .fromTo(card, { autoAlpha: 0, y: 24 }, { autoAlpha: 1, y: 0, ease: "power2.out", duration: 0.22 }, 0.64)
            .to({}, { duration: 0.12 });
        });

        // The collection: the row travels sideways; inside each frame the photograph drifts the other way.
        const gallery = section.querySelector<HTMLElement>("[data-gallery]")!;
        const track = gallery.querySelector<HTMLElement>("[data-track]")!;
        const items = gsap.utils.toArray<HTMLElement>("[data-piece]", gallery);
        const captions = items.map((item) => item.querySelector<HTMLElement>("[data-caption]")!);
        const glows = items.map((item) => item.querySelector<HTMLElement>("[data-glow]")!);
        // The row's own box (its last glow spills past it): ends with the last photograph at the page margin.
        const distance = () => Math.max(1, track.offsetWidth - window.innerWidth);
        // The piece nearest the middle of the screen has its caption fully lit and its glow at its warmest.
        // Each frame reads only the row's offset: the pieces' places in it are measured once per refresh.
        let centres: number[] = [];
        const measure = () => {
          centres = items.map((item) => item.offsetLeft + item.offsetWidth / 2);
        };
        const light = () => {
          const x = Number(gsap.getProperty(track, "x"));
          const mid = window.innerWidth / 2;
          const reach = window.innerWidth * 0.42;
          centres.forEach((c, i) => {
            const d = Math.min(1, Math.abs(c + x - mid) / reach);
            captions[i].style.opacity = String(1 - 0.62 * d);
            glows[i].style.opacity = String(1 - 0.45 * d);
          });
        };
        const travel = gsap.to(track, {
          x: () => -distance(),
          ease: "none",
          // Measured as the row actually moves (the scrub glides on after the scroll stops).
          onUpdate: light,
          scrollTrigger: {
            trigger: gallery,
            start: "top top",
            end: "bottom bottom",
            scrub: 0.5,
            invalidateOnRefresh: true,
            onRefresh: () => {
              measure();
              light();
            },
          },
        });
        gsap.utils.toArray<HTMLElement>("[data-drift]", gallery).forEach((img) =>
          gsap.fromTo(
            img,
            { xPercent: -6, scale: 1.14 },
            {
              xPercent: 6,
              scale: 1.14,
              ease: "none",
              scrollTrigger: { trigger: img.parentElement, containerAnimation: travel, start: "left right", end: "right left", scrub: true },
            },
          ),
        );
        measure();
        light();

        return () => {
          captions.forEach((caption) => caption.style.removeProperty("opacity"));
          glows.forEach((glow) => glow.style.removeProperty("opacity"));
        };
      });

      // The row's photographs are fetched before it arrives, not as each one slides into view mid-scroll.
      const gallery = root.current!.querySelector<HTMLElement>("[data-gallery]")!;
      const ahead = ScrollTrigger.create({
        trigger: gallery,
        start: "top 300%",
        once: true,
        onEnter: () => gallery.querySelectorAll("img").forEach((img) => (img.loading = "eager")),
      });

      return () => {
        ahead.kill();
        mm.revert();
      };
    },
    { scope: root },
  );

  const { specimens, collection, coda } = objects;

  return (
    <section ref={root} id="furniture" className={styles.section} aria-labelledby="furniture-title">
      <div className={styles.head}>
        <ChapterLabel index={furniture.index} label={furniture.label} className={styles.chapter} />
        <h2 id="furniture-title" className={styles.title} data-reveal="lines">
          {furniture.title}
        </h2>
        <p className={cx(styles.lead, "type-lead")}>{objects.intro}</p>
      </div>

      <ol className={styles.scenes}>
        {specimens.map((p, i) => (
          <li
            key={p.name}
            style={{ "--sar": p.cutout.src.width / p.cutout.src.height, "--rar": p.photo.src.width / p.photo.src.height } as CSSProperties}
          >
            <div className={styles.stage} data-stage>
              <span className={styles.anchor} data-anchor aria-hidden="true" />
              <Image
                className={styles.spec}
                data-spec
                src={p.cutout.src}
                alt={p.cutout.alt}
                quality={80}
                sizes="(min-width: 900px) 46vw, 92vw"
              />
              <figure className={styles.room} data-room>
                <Image src={p.photo.src} alt={p.photo.alt} sizes="(min-width: 900px) 46vw, 92vw" />
              </figure>
              <div className={styles.card} data-card>
                <p className={styles.no}>{pad(i + 1)}</p>
                <h3 className={styles.name}>{p.name}</h3>
                <p className="type-small">{p.material}</p>
                <p className={cx(styles.made, "type-label")}>{objects.made}</p>
                <a className={cx(styles.link, "type-label")} href={objects.enquireHref}>
                  {objects.enquire} <span aria-hidden="true">↗</span>
                  <span className="sr-only"> about the {p.name}</span>
                </a>
              </div>
            </div>
          </li>
        ))}
      </ol>

      <div className={styles.gallery} data-gallery style={{ "--pieces": collection.pieces.length } as CSSProperties}>
        <div className={styles.galleryStage}>
          <div className={styles.track} data-track>
            <div className={styles.opening}>
              <p className={cx(styles.kicker, "type-label")}>{collection.label}</p>
              <p className={styles.statement}>{collection.statement}</p>
            </div>

            <ul className={styles.row}>
              {collection.pieces.map((piece, i) => (
                <li key={piece.name} className={styles.piece} data-piece>
                  <div className={styles.plate}>
                    <span className={styles.glow} data-glow aria-hidden="true" />
                    <div className={styles.frame}>
                      <Image data-drift src={piece.photo.src} alt={piece.photo.alt} sizes="(min-width: 900px) 34vw, 72vw" />
                    </div>
                  </div>
                  <div className={styles.caption} data-caption>
                    <p className={styles.pieceName}>
                      <span className={styles.no}>{pad(specimens.length + i + 1)}</span> {piece.name}
                    </p>
                    <p className="type-small">{piece.material}</p>
                    <a className={cx(styles.link, "type-label")} href={objects.enquireHref}>
                      {objects.enquire} <span aria-hidden="true">↗</span>
                      <span className="sr-only"> about the {piece.name}</span>
                    </a>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      <div className={styles.coda}>
        <p className={cx(styles.kicker, "type-label")}>{coda.label}</p>
        <p className={styles.codaLine}>{coda.line}</p>
        <a className={cx(styles.button, "type-label")} href={coda.button.href}>
          <span>{coda.button.label}</span>
          <svg className={styles.buttonArrow} viewBox="0 0 12 12" aria-hidden="true" focusable="false">
            <path d="M2.5 9.5 9.5 2.5M3.9 2.5h5.6v5.6" />
          </svg>
        </a>
      </div>
    </section>
  );
}
