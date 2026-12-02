import { EditorialImage } from "@/components/media/EditorialImage";
import { ArrowLink } from "@/components/ui/ArrowLink";
import { ChapterLabel } from "@/components/ui/ChapterLabel";
import { furniture } from "@/content/site";
import { photos } from "@/content/photos";
import { cx } from "@/lib/cx";

import styles from "./FurnitureCollection.module.css";

const layout = [
  { ratio: "2 / 3", sizes: "(max-width: 760px) 74vw, 30vw", drift: 0 },
  { ratio: "3 / 4", sizes: "(max-width: 760px) 70vw, 22vw", drift: 0.1 },
  { ratio: "5 / 4", sizes: "(max-width: 760px) 100vw, 31vw", drift: 0.04 },
] as const;

/** Curated furniture preview: three pieces at different scales and heights. */
export function FurnitureCollection() {
  return (
    <section id="furniture" className={styles.section} aria-labelledby="furniture-title">
      <div className={cx("page-grid", styles.grid)}>
        <div className={styles.head}>
          <ChapterLabel index={furniture.index} label={furniture.label} />
          <h2 id="furniture-title" className={cx(styles.title, "type-display-l")} data-reveal="lines">
            {furniture.title}
          </h2>
        </div>
        <p className={cx(styles.intro, "type-lead")}>{furniture.intro}</p>

        <ol className={styles.items}>
          {furniture.items.map((item, i) => {
            const l = layout[i];
            return (
              <li key={item.name} className={styles.item}>
                <EditorialImage
                  photo={photos[item.photo]}
                  ratio={l.ratio}
                  sizes={l.sizes}
                  className={styles.media}
                  reveal="bottom"
                  drift={l.drift || undefined}
                />
                <div className={styles.meta}>
                  <span className={cx(styles.num, "type-index")}>{String(i + 1).padStart(2, "0")}</span>
                  <div>
                    <h3 className={cx(styles.name, "type-display-s")}>{item.name}</h3>
                    <p className={cx(styles.material, "type-small")}>{item.material}</p>
                    <p className={styles.actions}>
                      <span className="type-label">Sample piece</span>
                      <a className={cx(styles.enquire, "type-label")} href="#consultation">
                        Enquire<span className="sr-only"> about the {item.name}</span>
                      </a>
                    </p>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>

        <div className={styles.footer}>
          <ArrowLink href={furniture.link.href}>{furniture.link.label}</ArrowLink>
        </div>
      </div>
    </section>
  );
}
