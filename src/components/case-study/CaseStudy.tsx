import Image from "next/image";
import type { CSSProperties } from "react";

import { BrandLogo } from "@/components/brand/BrandLogo";
import { FramedCta } from "@/components/ui/FramedCta";
import { ThresholdGlyph } from "@/components/ui/ThresholdGlyph";
import type { ArchitectureProject, Crop } from "@/content/architecture-projects";
import { photos } from "@/content/photos";
import { pageHref } from "@/lib/base-path";
import { cx } from "@/lib/cx";

import styles from "./CaseStudy.module.css";

/*
 * A house's story (/architecture/<slug>), reached through its opening in the homepage's
 * Architecture chapter. Clicking that opening steps through it into daylight: an ivory page,
 * the same opening now large at its centre. Where the browser can, the opening carries across
 * (a cross-document view transition, named per house).
 *
 * The story is told in four parts (the site, the idea, the making, living in it). "Begin a
 * project" stays in the bar throughout. The page closes on the next house and the invitation,
 * so it never ends in a dead end.
 */
const NUMERALS = ["I", "II", "III", "IV", "V", "VI"];

function CropFigure({ crop, ratio, sizes, className }: { crop: Crop; ratio: string; sizes: string; className?: string }) {
  const photo = photos[crop.photo];
  const style = { "--ratio": ratio, "--tone": photo.tone, "--focus": crop.focus, "--zoom": crop.zoom ?? 1 } as CSSProperties;
  return (
    <figure className={cx(styles.crop, className)} style={style}>
      <div className={styles.cropFrame} data-reveal="image" data-reveal-from="bottom">
        <div className={styles.cropInner}>
          <Image src={photo.src} alt={photo.alt} fill sizes={sizes} quality={80} className={styles.cropImg} />
        </div>
      </div>
      {crop.caption ? <figcaption className={cx(styles.caption, "type-label")}>{crop.caption}</figcaption> : null}
    </figure>
  );
}

/** The idea of the Courtyard House: four wings around one courtyard, every room turned to the tree. */
function CourtyardPlan() {
  return (
    <figure className={styles.drawingFigure}>
      <div className={styles.drawingSheet}>
        <svg viewBox="72 48 660 370" fill="none" className={styles.drawingSvg} role="img" aria-label="Plan: four wings of rooms around a square courtyard with one tree at its centre; lines from the tree reach every room.">
          <g stroke="rgb(41 38 34 / .78)" strokeWidth="2">
            <path d="M232 70H572V380H232Z" />
            <path d="M312 150H492V300H312Z" strokeWidth="1.2" />
          </g>
          <g stroke="rgb(41 38 34 / .45)" strokeWidth="1">
            <path d="M232 150H312M232 300H312M492 150H572M492 300H572M402 70V150M402 300V380" />
            <path d="M352 380v-80M452 380v-80" />
          </g>
          <circle cx="402" cy="225" r="46" stroke="rgb(125 97 57 / .8)" strokeWidth="1.2" />
          <circle cx="402" cy="225" r="3" fill="rgb(125 97 57 / .9)" />
          <g stroke="rgb(125 97 57 / .5)" strokeDasharray="2 5">
            <path d="M402 225 232 70M402 225 572 70M402 225 232 380M402 225 572 380M402 225 402 70M402 225 402 380M402 225 232 225M402 225 572 225" />
          </g>
          <path d="M330 404h144M330 399v10M474 399v10" stroke="rgb(41 38 34 / .5)" />
        </svg>
      </div>
      <figcaption className={cx(styles.caption, "type-label")}>Ground floor: every room turned to the tree</figcaption>
    </figure>
  );
}

export function CaseStudy({ project: p, next }: { project: ArchitectureProject; next: ArchitectureProject }) {
  const hero = photos[p.photo];
  const nextPhoto = photos[next.photo];
  return (
    <div className={styles.page}>
      <header className={styles.bar}>
        {/* Plain links (full loads), deliberately: the homepage decides its opening on load, and a house's opening carries across only on a document navigation. */}
        <a href={pageHref("/")} className={styles.home} aria-label="FAI STUDIO, home">
          <BrandLogo label={null} className={styles.logo} />
        </a>
        <a href={pageHref("/#architecture")} className={cx(styles.crumb, "type-nav")}>
          Architecture
        </a>
        <FramedCta href={pageHref("/#consultation")} label="Begin a project" tone="light" className={styles.barCta} />
      </header>

      <main id="main" tabIndex={-1}>
        <article>
          <section className={styles.hero} aria-labelledby="case-title">
            <p className={cx(styles.kicker, "type-label")}>
              {p.kind} · {p.year}
            </p>
            <h1 id="case-title" className={styles.name}>
              {p.name}
            </h1>
            <div className={styles.heroGrid}>
              <div
                className={styles.frame}
                data-threshold={p.threshold}
                style={{ "--tone": hero.tone, viewTransitionName: `threshold-${p.slug}` } as CSSProperties}
              >
                <Image src={hero.src} alt={hero.alt} fill priority sizes="(max-width: 899px) 90vw, 48vw" quality={80} className={styles.heroImg} style={{ objectPosition: p.focus }} />
              </div>
              <div className={styles.facts}>
                {p.placeholder ? (
                  <p className={cx(styles.factsNote, "type-label")}>
                    Sample project <span className="placeholder-tag">Placeholder</span>
                  </p>
                ) : null}
                <dl>
                {p.facts.map((f) => (
                  <div key={f.label} className={styles.fact}>
                    <dt className="type-label">{f.label}</dt>
                    <dd>{f.value}</dd>
                  </div>
                ))}
                </dl>
              </div>
              <div className={styles.aside}>
                <p className={styles.lead}>{p.lead}</p>
                <nav aria-label="The story" className={styles.parts}>
                  <ol>
                    {p.story.map((part, i) => (
                      <li key={part.part}>
                        <a href={`#part-${i + 1}`} className={styles.partLink}>
                          <span className={styles.numeral}>{NUMERALS[i]}</span>
                          <span className="type-label">{part.part}</span>
                        </a>
                      </li>
                    ))}
                  </ol>
                </nav>
              </div>
            </div>
          </section>

          {p.story.map((part, i) => {
            const visual = part.drawing ? "drawing" : part.image ? "image" : "none";
            return (
              <section
                key={part.part}
                id={`part-${i + 1}`}
                className={styles.part}
                data-visual={visual}
                data-side={i % 2 === 0 ? "left" : "right"}
                aria-labelledby={`part-${i + 1}-title`}
              >
                <p className={cx(styles.partLabel, "type-label")}>
                  <span className={styles.numeral}>{NUMERALS[i]}</span>
                  {part.part}
                </p>
                <div className={styles.partText}>
                  <h2 id={`part-${i + 1}-title`} className={styles.partHeading}>
                    {part.heading}
                  </h2>
                  <p className={cx(styles.partBody, "type-body")}>{part.body}</p>
                </div>
                {part.drawing === "courtyard-plan" ? <CourtyardPlan /> : null}
                {part.image ? (
                  <CropFigure crop={part.image} ratio={i % 2 === 0 ? "4 / 3" : "4 / 5"} sizes="(max-width: 899px) 90vw, 46vw" className={styles.partVisual} />
                ) : null}
              </section>
            );
          })}
        </article>

        <section className={styles.close} data-tone="dark" aria-label="Next">
          <a href={pageHref(`/architecture/${next.slug}`)} className={styles.next}>
            <span
              className={styles.nextOpening}
              data-threshold={next.threshold}
              style={{ "--tone": nextPhoto.tone, viewTransitionName: `threshold-${next.slug}` } as CSSProperties}
            >
              <Image src={nextPhoto.src} alt="" fill sizes="160px" quality={75} className={styles.heroImg} style={{ objectPosition: next.focus }} />
            </span>
            <span className={styles.nextText}>
              <span className={cx(styles.nextLabel, "type-label")}>
                <ThresholdGlyph threshold={next.threshold} className={styles.nextGlyph} />
                Next house
              </span>
              <span className={styles.nextName}>{next.name}</span>
              <span className={cx(styles.nextMore, "type-nav")}>
                Step inside
                <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false">
                  <path d="M1.5 6h9M7 2.5 10.5 6 7 9.5" />
                </svg>
              </span>
            </span>
          </a>
          <div className={styles.ask}>
            <p className={cx(styles.askKicker, "type-label")}>Your site, your house</p>
            <p className={styles.askLine}>Every house here began with a walk around a piece of land. Yours can begin the same way.</p>
            <FramedCta href={pageHref("/#consultation")} label="Begin a project" className={styles.askCta} />
          </div>
          <a href={pageHref("/#architecture")} className={cx(styles.back, "type-nav")}>
            All architecture
          </a>
        </section>
      </main>
    </div>
  );
}
