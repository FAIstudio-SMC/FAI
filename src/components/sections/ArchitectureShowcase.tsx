import Image from "next/image";
import type { CSSProperties } from "react";

import { ThresholdGlyph } from "@/components/ui/ThresholdGlyph";
import { architectureChapter as c, architectureProjects as projects } from "@/content/architecture-projects";
import { photos } from "@/content/photos";
import { FramedCta } from "@/components/ui/FramedCta";
import { pageHref } from "@/lib/base-path";
import { cx } from "@/lib/cx";

import styles from "./ArchitectureShowcase.module.css";
import { EspressoWash } from "./EspressoWash";
import { ThresholdBehaviour } from "./ThresholdBehaviour";

/*
 * Architecture: a wall with a way into each house (2026-12-13).
 *
 * The walnut chapter is a wall with an opening cut into it for each house. Each opening takes
 * its house's own shape (an arch, a slot, a band of glazing, a window). Doors stand on the
 * ground line; windows sit on their sills.
 * - Pointing at an opening (or focusing it) takes you nearer: the view moves deeper, its name
 *   turns gold, the light on the floor brightens, and the house's own line takes the place of
 *   the introduction.
 * - Each opening leads to the house's story (/architecture/<slug>).
 * - A short close follows: a blank sheet in an opening of its own, a line still being drawn,
 *   and the way to begin.
 * - The chapter is kept short (the owner: the dark should not run on).
 * - On a phone the openings are a row to swipe, each with its line beneath.
 */
function NorthEast({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      <path d="M2.5 9.5 9.5 2.5M3.9 2.5h5.6v5.6" />
    </svg>
  );
}

export function ArchitectureShowcase() {
  return (
    <section
      id="architecture"
      className={cx(styles.section, "chapter-dark")}
      data-tone="dark"
      aria-labelledby="architecture-title"
      data-threshold-root
    >
      <span className={cx("chapter-plate", styles.plate)} aria-hidden="true" />

      <div className={styles.wall} data-wall>
        <div className={styles.head}>
          <h2 id="architecture-title" className={styles.title}>
            {c.title}
          </h2>
          <div className={styles.notes}>
            <p className={cx(styles.intro, "type-body")} data-note="intro">
              {c.intro}
            </p>
            {projects.map((p, i) => (
              <div key={p.slug} className={styles.note} data-note={i} aria-hidden="true">
                <p className={cx(styles.kind, "type-label")}>
                  {p.kind} · {p.year}
                </p>
                <p className={styles.hook}>{p.hook}</p>
                <span className={cx(styles.more, "type-nav")}>
                  Read the story <NorthEast className={styles.ne} />
                </span>
              </div>
            ))}
          </div>
        </div>

        <ul className={styles.doors} data-doors>
          {projects.map((p, i) => {
            const photo = photos[p.photo];
            return (
              <li key={p.slug} className={styles.door} data-threshold={p.threshold} data-door={i}>
                <a href={pageHref(`/architecture/${p.slug}`)} className={styles.link} aria-label={`${p.name}, ${p.kind}, ${p.year}. Read the story`}>
                  <span className={styles.opening}>
                    <span className={styles.cut} data-reveal="image" data-reveal-from="bottom" style={{ "--tone": photo.tone } as CSSProperties} data-cut={p.slug}>
                      <span className={styles.inner}>
                        <Image
                          src={photo.src}
                          alt={photo.alt}
                          fill
                          sizes="(max-width: 899px) 80vw, (orientation: portrait) 80vw, 34vw"
                          quality={80}
                          className={styles.img}
                          style={{ objectPosition: p.focus }}
                        />
                      </span>
                    </span>
                  </span>
                  <span className={cx(styles.name, "type-label")}>{p.name}</span>
                  {/* Beneath each opening on a phone (on a wider screen, the line takes the introduction's place). */}
                  <span className={styles.card}>
                    <span className={cx(styles.kind, "type-label")}>
                      {p.kind} · {p.year}
                    </span>
                    <span className={styles.hook}>{p.hook}</span>
                    <span className={cx(styles.more, "type-nav")}>
                      Read the story <NorthEast className={styles.ne} />
                    </span>
                  </span>
                </a>
              </li>
            );
          })}
        </ul>

        {/* Where you are in the row, on a phone: each house by its own way in. */}
        <div className={styles.whereabouts} aria-hidden="true">
          {projects.map((p, i) => (
            <ThresholdGlyph key={p.slug} threshold={p.threshold} className={styles.glyph} data-glyph={i} />
          ))}
        </div>
      </div>

      <div className={styles.close} data-close>
        <div className={styles.sheetStand}>
          <div className={styles.sheet} aria-hidden="true" data-sheet>
            <svg className={styles.drawing} viewBox="0 0 230 330" fill="none" focusable="false">
              <path className={styles.axis} d="M115 14V326" />
              <path className={styles.springLine} d="M0 118H230" />
              <path className={styles.mark} d="M110 118h10M115 113v10" />
              <path className={styles.line} data-line pathLength={1} d="M176 262H54V172a61 61 0 0 1 122 0V216" />
              <path className={styles.toCome} data-to-come d="M176 218v44" />
              <g className={styles.pencil} data-pencil transform="translate(176 216) rotate(-52)">
                <path d="M0 0l6 -2v4z" fill="#3a332c" />
                <rect x="6" y="-2" width="56" height="4" fill="#c19a5b" />
                <rect x="62" y="-2" width="7" height="4" fill="#8c7b63" />
              </g>
            </svg>
          </div>
        </div>
        <div className={styles.ask}>
          <p className={cx(styles.askKicker, "type-label")}>{c.close.kicker}</p>
          <h3 className={styles.askTitle}>
            <span>{c.close.title[0]}</span> <span>{c.close.title[1]}</span>
          </h3>
          <p className={cx(styles.askBody, "type-body")}>{c.close.body}</p>
          <FramedCta href={c.close.link.href} label={c.close.link.label} className={styles.cta} />
        </div>
      </div>

      <ThresholdBehaviour />
      <EspressoWash />
    </section>
  );
}
