import { EditorialImage } from "@/components/media/EditorialImage";
import { DimensionLink } from "@/components/ui/DimensionLink";
import { photos } from "@/content/photos";
import { studio } from "@/content/site";
import { cx } from "@/lib/cx";

import styles from "./StudioStatement.module.css";

/**
 * Studio introduction, set as a spread: a tall photograph of a space on the left, and on the right
 * the statement with its written "Design", the body, a short gold rule and the three disciplines.
 * On narrow screens the words come first and the photograph follows.
 */
export function StudioStatement() {
  return (
    <>
    <section id="studio" className={styles.section} aria-labelledby="studio-title">
      <div className={styles.spread}>
        <div className={styles.copy}>
          {/* <ChapterLabel index={studio.index} label={studio.label} className={styles.label} /> */}
          {/* (The short rule that stood above the statement was removed by the owner, 2026-12-12.) */}
          <h2 id="studio-title" className={cx(styles.statement, "type-display-l")} data-studio-heading
            aria-label={studio.statementLines.join(" ") + " Design"}>
            {studio.statementLines.map(line => (
              <span key={line} className={styles.line} aria-hidden="true">
                <span data-studio-line>{line}</span>
              </span>
            ))}
            <svg className={styles.signature} viewBox="0 0 226 85" fill="none" aria-hidden="true">
              <g stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
                <path pathLength="1" d="M7 52 C21 55 46 25 56 12 C52 20 37 44 28 58 M15 38 C-1 39 17 14 43 9 C71 3 86 13 77 30 C68 47 38 64 18 60 C8 58 16 50 30 48" />
                <path pathLength="1" d="M58 55 C69 53 89 41 85 38 C79 33 65 48 68 54 C71 61 88 51 98 42 C103 37 107 32 105 34 C98 39 107 48 98 54 C91 59 88 54 94 52 C101 51 111 47 118 41 C113 47 105 57 112 55 C117 54 124 48 130 43" />
                <path pathLength="1" d="M146 40 C139 34 120 48 122 54 C126 60 141 45 147 39 C141 51 125 75 113 78 C103 80 111 66 133 57 C144 52 153 47 160 40 L151 54 C160 46 170 37 173 40 C174 43 160 56 168 54 C181 51 198 37 218 37" />
                <path pathLength="1" d="M121 33 l2 -2" />
              </g>
            </svg>
          </h2>
          <p className={cx(styles.body, "type-lead")}>{studio.body}</p>
          <span className={styles.rule} data-reveal="rule" aria-hidden="true" />
          {/* The three disciplines, in a row: links on to their chapters, each with an arrow. On hover a
              dimension line is ruled over the underline, as if measuring the word on the drawing. */}
          <ul className={styles.disciplines} aria-label="Disciplines">
            {studio.disciplines.map((d) => (
              <li key={d.href}>
                <DimensionLink href={d.href}>{d.label}</DimensionLink>
              </li>
            ))}
          </ul>
        </div>
        <EditorialImage
          photo={photos.studioArch}
          ratio="5 / 6"
          sizes="(min-width: 900px) 43vw, 100vw"
          className={styles.figure}
          innerParallax={5}
        />
      </div>
    </section>
    {/* The tower study that followed here is kept whole as <TowerStudy /> (./TowerStudy.tsx), for another
        page; on the homepage Line House (LineToPlaceMotion, app/page.tsx) took its place. */}
    </>
  );
}
