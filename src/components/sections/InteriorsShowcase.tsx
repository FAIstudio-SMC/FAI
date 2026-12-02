import { EditorialImage } from "@/components/media/EditorialImage";
import { ArrowLink } from "@/components/ui/ArrowLink";
import { ChapterLabel } from "@/components/ui/ChapterLabel";
import { interiors } from "@/content/site";
import { photos } from "@/content/photos";
import { cx } from "@/lib/cx";

import styles from "./InteriorsShowcase.module.css";

/** Light chapter: room and material detail, the title crossing into the photograph. */
export function InteriorsShowcase() {
  return (
    <section id="interiors" className={styles.section} aria-labelledby="interiors-title">
      <div className={cx("page-grid", styles.grid)}>
        <EditorialImage
          photo={photos.int01Room}
          className={styles.room}
          ratio="4 / 5"
          sizes="(max-width: 760px) 100vw, 46vw"
          reveal="top"
          innerParallax={7}
          caption={interiors.captions.room}
        />

        <div className={styles.head}>
          <ChapterLabel index={interiors.index} label={interiors.label} />
          <h2 id="interiors-title" className={cx(styles.title, "type-display-xl")}>
            {interiors.title}
          </h2>
        </div>

        <div className={styles.text}>
          <p className={cx(styles.lead, "type-display-s")} data-reveal="lines">
            {interiors.lead}
          </p>
          <p className={cx(styles.body, "type-body", "measure")}>{interiors.body}</p>
          <ArrowLink href={interiors.link.href}>{interiors.link.label}</ArrowLink>
        </div>

        <EditorialImage
          photo={photos.int01Detail}
          className={styles.detail}
          ratio="1.13"
          sizes="(max-width: 760px) 80vw, 28vw"
          reveal="left"
          innerParallax={6}
          drift={0.06}
          caption={interiors.captions.detail}
        />

        <div className={styles.materials}>
          <p className={cx(styles.materialsLabel, "type-label")}>Material palette</p>
          <ul className={styles.materialList}>
            {interiors.materials.map((m, i) => (
              <li key={m}>
                <span className={cx(styles.materialIndex, "type-label")}>{String(i + 1).padStart(2, "0")}</span>
                <span className="type-display-s">{m}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
