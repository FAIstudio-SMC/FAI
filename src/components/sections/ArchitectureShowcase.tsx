import { EditorialImage } from "@/components/media/EditorialImage";
import { ArrowLink } from "@/components/ui/ArrowLink";
import { ChapterLabel } from "@/components/ui/ChapterLabel";
import { architecture } from "@/content/site";
import { photos } from "@/content/photos";
import { cx } from "@/lib/cx";

import styles from "./ArchitectureShowcase.module.css";

/** Dark chapter: a drifting title over a wide elevation, a tall interior below. */
export function ArchitectureShowcase() {
  return (
    <section id="architecture" className={styles.section} data-tone="dark" aria-labelledby="architecture-title">
      <div className={cx("page-grid", styles.grid)}>
        <ChapterLabel index={architecture.index} label={architecture.label} className={styles.label} />

        <h2 id="architecture-title" className={cx(styles.title, "type-display-xl")} data-drift-x="-5">
          {architecture.title}
        </h2>

        {/* Panoramic, bottom-anchored crop: trims the blown-out sky band so no large
            white field sits inside the dark chapter, while keeping the roofline. */}
        <EditorialImage
          photo={photos.archi01}
          className={styles.wide}
          ratio="2.1 / 1"
          sizes="(max-width: 760px) 100vw, 66vw"
          reveal="right"
          innerParallax={5}
          focus="45% 100%"
          caption={architecture.captions.wide}
        />

        <EditorialImage
          photo={photos.archi02}
          className={styles.tall}
          ratio="3 / 4.2"
          sizes="(max-width: 760px) 72vw, 26vw"
          reveal="bottom"
          innerParallax={7}
          drift={0.08}
          caption={architecture.captions.tall}
        />

        <div className={styles.text}>
          <p className={cx(styles.lead, "type-display-s")}>{architecture.lead}</p>
          <p className={cx(styles.body, "type-body", "measure")}>{architecture.body}</p>
          <ul className={styles.scope} aria-label="Architecture services">
            {architecture.scope.map((item) => (
              <li key={item} className="type-small">
                {item}
              </li>
            ))}
          </ul>
          <ArrowLink href={architecture.link.href}>{architecture.link.label}</ArrowLink>
        </div>
      </div>
    </section>
  );
}
