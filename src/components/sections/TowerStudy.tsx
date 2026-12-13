"use client";

import { useRef } from "react";

import { studioInkPath } from "@/components/motion/studio-ink";
import { cx } from "@/lib/cx";
import { FULL_MOTION, gsap, useGSAP } from "@/lib/gsap";

import { StudioModel } from "./StudioModel";
import styles from "./StudioStatement.module.css";

const LINES = ["Deep fins catch", "the afternoon light.", "The colonnade", "holds the shade."];
/** The drawing fully inked (the clip path's resting shape, as StudioModel declares it). */
const FULL_INK = "M0 0H1V1H0Z";

/*
 * The tower study: a line drawing of the graphite tower, inked by the scroll while
 * its headline fills, line by line. It stood on the homepage after the studio
 * statement until Line House took its place (2026-12-11), and is kept whole here,
 * markup and scroll sequence together, so it can be placed on another page as it is.
 * Its styles stay in StudioStatement.module.css (shared with StudioModel); smooth
 * scrolling still eases the wheel over #tower-study (SmoothScroll).
 *
 * The sequence is the homepage's, unchanged: scrubbed from the moment the model's
 * centre reaches the bottom of the screen, over 53% of its height; on narrow
 * screens the headline fills with its own scroll. Reduced motion: drawn and inked.
 */
export function TowerStudy() {
  const sectionRef = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const section = sectionRef.current;
      if (!section) return;
      const mm = gsap.matchMedia();
      mm.add(FULL_MOTION, () => {
        const modelFront = section.querySelector<HTMLElement>("[data-ink-front]");
        const inkEdge = section.querySelector("[data-ink-edge]");
        const lines = section.querySelectorAll("[data-tower-line]");
        if (!modelFront || !inkEdge) return;

        const sequence = gsap.timeline({
          scrollTrigger: {
            trigger: modelFront,
            start: "center bottom",
            end: () => "+=" + Math.round((modelFront.clientHeight || innerHeight) * 0.53),
            scrub: 0.18,
          },
        });
        const textFill = gsap.matchMedia();
        textFill.add("(min-width: 681px)", () => {
          sequence.fromTo(lines, { "--ink": "0%" }, { "--ink": "100%", duration: 0.34, stagger: 0.2, ease: "none" }, 0);
        });
        textFill.add("(max-width: 680px)", () => {
          gsap.fromTo(lines, { "--ink": "0%" }, {
            "--ink": "100%",
            stagger: 0.2,
            ease: "none",
            scrollTrigger: { trigger: section.querySelector("#tower-title"), start: "top 90%", end: "bottom 55%", scrub: 0.18 },
          });
        });
        const ink = { progress: 0 };
        inkEdge.setAttribute("d", studioInkPath(0));
        sequence.to(ink, {
          progress: 1,
          duration: 1,
          ease: "none",
          onUpdate: () => inkEdge.setAttribute("d", studioInkPath(ink.progress)),
        }, 0);

        return () => {
          textFill.revert();
          inkEdge.setAttribute("d", FULL_INK);
        };
      });
      return () => mm.revert();
    },
    { scope: sectionRef },
  );

  return (
    <section ref={sectionRef} id="tower-study" className={styles.stage} aria-labelledby="tower-title">
      <div className={styles.model}>
        <StudioModel />
      </div>
      <div className={styles.towerCopy}>
        <h2 id="tower-title" className={cx(styles.towerTitle, "type-display-l")}>
          {LINES.map((line) => (
            <span className={styles.line} key={line}>
              <span data-tower-line>{line}</span>{" "}
            </span>
          ))}
        </h2>
        <p className={styles.towerNote}>
          At street level, the fins give way to a sheltered walk. A limestone landing extends beyond the steps to a pair
          of courtyard trees.
        </p>
      </div>
    </section>
  );
}
