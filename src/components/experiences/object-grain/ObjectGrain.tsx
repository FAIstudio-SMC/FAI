"use client";

import Image from "next/image";
import { useEffect, useRef, type CSSProperties } from "react";

import { ArrowLink } from "@/components/ui/ArrowLink";
import { ChapterLabel } from "@/components/ui/ChapterLabel";
import { cx } from "@/lib/cx";
import { FULL_MOTION, gsap, ScrollTrigger } from "@/lib/gsap";

import { objectGrain, type Piece } from "./object-grain-content";
import type { PieceElements } from "./object-grain-exhibit";
import styles from "./ObjectGrain.module.css";

/** The exhibition needs a screen of some height; shorter ones keep the page layout. */
const EXHIBIT_QUERY = `${FULL_MOTION} and (min-height: 520px)`;

const all = <T extends Element>(root: ParentNode, selector: string) => [...root.querySelectorAll<T>(selector)];

/** The page layout frames each piece's own region of its photograph (its form). */
const regionVars = ({ body, photo }: Piece) =>
  ({
    "--rx": body.x,
    "--ry": body.y,
    "--rw": body.w,
    "--rh": body.h,
    "--ar": (body.w * photo.src.width) / (body.h * photo.src.height),
  }) as CSSProperties;

/*
 * Object & Grain — the furniture collection.
 *
 * Each piece is met three times, at three distances: in its room (the
 * photograph as found), as a form (its frame takes the piece's own geometry:
 * the hoop chair's circle, the armchair's swept corner, the sofa's long low
 * line), and as grain (the object steps back while two of its materials are
 * lifted out of the photograph and named). Between pieces the collection is
 * rearranged: the piece just seen returns to the index, the next comes
 * forward. At the end the collection is listed again, each piece now in its
 * own form, with the invitation to request the catalogue.
 *
 * The page holds the same content as an editorial sequence (reduced motion, no
 * script, short screens): each piece in its form, its label and its two
 * details. With motion, a sticky stage arranges those same elements scene by
 * scene (object-grain-exhibit.ts).
 */
export function ObjectGrain() {
  const rootRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    const track = trackRef.current;
    const stage = stageRef.current;
    if (!root || !track || !stage) return;

    const mm = gsap.matchMedia();
    mm.add(EXHIBIT_QUERY, () => {
      let disposed = false;
      let exhibit: { dispose: () => void } | undefined;

      const start = async () => {
        try {
          const { createExhibit } = await import("./object-grain-exhibit");
          // Labels are measured: wait for the final fonts.
          await document.fonts?.ready;
          if (disposed) return;
          root.dataset.mode = "exhibit";
          const els: PieceElements[] = all<HTMLElement>(root, "[data-og-piece]").map((piece) => ({
            frame: piece.querySelector<HTMLElement>("[data-og-frame]")!,
            image: piece.querySelector<HTMLElement>("[data-og-frame] img")!,
            marks: all<SVGRectElement>(piece, "[data-og-mark]"),
            label: piece.querySelector<HTMLElement>("[data-og-label]")!,
            material: piece.querySelector<HTMLElement>("[data-og-material]")!,
            parts: all<HTMLElement>(piece, "[data-og-part]"),
            separator: piece.querySelector<HTMLElement>("[data-og-separator]")!,
            plates: all<HTMLElement>(piece, "[data-og-plate]").map((plate) => ({
              root: plate,
              window: plate.querySelector<HTMLElement>("[data-og-window]")!,
              caption: plate.querySelector<HTMLElement>("[data-og-caption]")!,
            })),
          }));
          exhibit = createExhibit({
            root,
            track,
            stage,
            pieces: objectGrain.pieces,
            els,
            cover: root.querySelector<HTMLElement>("[data-og-cover]")!,
            exit: root.querySelector<HTMLElement>("[data-og-exit]")!,
            rail: root.querySelector<HTMLElement>("[data-og-rail]")!,
            railBoxes: all<HTMLElement>(root, "[data-og-rail-box]"),
            railLinks: all<HTMLElement>(root, "[data-og-rail-link]"),
            markers: all<HTMLElement>(root, "[data-og-marker]"),
          });
          // The track has grown: everything after it moves down.
          ScrollTrigger.refresh();
        } catch (error) {
          delete root.dataset.mode;
          console.warn("[FAI] Object & Grain stays in its page layout.", error);
        }
      };
      void start();

      return () => {
        disposed = true;
        exhibit?.dispose();
        delete root.dataset.mode;
        ScrollTrigger.refresh();
      };
    });
    return () => mm.revert();
  }, []);

  const { pieces } = objectGrain;

  return (
    <section ref={rootRef} className={styles.og} aria-labelledby="object-grain-title">
      <div ref={trackRef} className={styles.track}>
        {/* Where each piece is on show, for the index's links (motion only). */}
        {pieces.map((piece) => (
          <span key={piece.key} id={`object-grain-${piece.key}`} className={styles.marker} data-og-marker />
        ))}

        <div ref={stageRef} className={styles.stage}>
          <ChapterLabel index={objectGrain.index} label={objectGrain.label} className={styles.chapter} />

          <header className={styles.cover} data-og-cover>
            <h2 id="object-grain-title" className={cx(styles.title, "type-display-xl")}>
              <span>Object</span> <span className={styles.amp}>&amp; Grain</span>
            </h2>
            <p className={cx(styles.intro, "type-lead")}>{objectGrain.intro}</p>
          </header>

          {pieces.map((piece) => (
            <article
              key={piece.key}
              className={styles.piece}
              style={regionVars(piece)}
              data-og-piece={piece.key}
              data-form={piece.form}
              aria-labelledby={`object-grain-${piece.key}-name`}
            >
              <figure className={styles.frame} style={{ backgroundColor: piece.photo.tone }} data-og-frame>
                <Image
                  src={piece.photo.src}
                  alt={piece.photo.alt}
                  sizes="(max-aspect-ratio: 1/1) 120vw, 90vw"
                  quality={80}
                  className={styles.photo}
                />
                <svg className={styles.marks} aria-hidden="true">
                  {piece.details.map((detail) => (
                    <rect key={detail.caption} className={styles.mark} data-og-mark />
                  ))}
                </svg>
              </figure>

              <div className={styles.label} data-og-label>
                <span className={cx(styles.number, "type-index")}>{piece.index}</span>
                <h3 id={`object-grain-${piece.key}-name`} className={cx(styles.name, "type-display-s")}>
                  {piece.name}
                </h3>
                <p className={cx(styles.material, "type-label")} data-og-material>
                  <span className={styles.part} data-og-part>
                    {piece.materials[0]}
                  </span>
                  <span data-og-separator>, </span>
                  <span className={styles.part} data-og-part>
                    {piece.materials[1]}
                  </span>
                </p>
              </div>

              {piece.details.map((detail, d) => (
                <figure key={detail.caption} className={styles.plate} data-detail={d} data-og-plate>
                  <div className={styles.window} style={{ backgroundColor: detail.tone }} data-og-window>
                    <Image
                      src={detail.src}
                      alt={detail.alt}
                      sizes="(max-aspect-ratio: 1/1) 56vw, 34vw"
                      quality={80}
                      className={styles.detail}
                    />
                  </div>
                  <figcaption className={cx(styles.caption, "type-label")} data-og-caption>
                    {detail.caption}
                  </figcaption>
                </figure>
              ))}
            </article>
          ))}

          <footer className={styles.exit} data-og-exit>
            <p className={cx(styles.closing, "type-display-m")}>{objectGrain.closing}</p>
            <ArrowLink href={objectGrain.link.href} className={styles.cta}>
              {objectGrain.link.label}
            </ArrowLink>
            <p className={cx(styles.note, "type-caption")}>{objectGrain.note}</p>
          </footer>

          <nav className={styles.rail} aria-label="The collection" data-og-rail>
            <ol className={styles.railList}>
              {pieces.map((piece) => (
                <li key={piece.key}>
                  <a href={`#object-grain-${piece.key}`} className={styles.railLink} data-og-rail-link>
                    <span className={styles.railBox} data-og-rail-box aria-hidden="true" />
                    <span className={cx(styles.railIndex, "type-label")}>{piece.index}</span>
                    <span className="sr-only">{piece.name}</span>
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        </div>
      </div>
    </section>
  );
}
