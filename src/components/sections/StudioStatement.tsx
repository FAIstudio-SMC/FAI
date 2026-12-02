import { ChapterLabel } from "@/components/ui/ChapterLabel";
import { studio } from "@/content/site";
import { cx } from "@/lib/cx";

import styles from "./StudioStatement.module.css";

/** Studio introduction: a single bold statement continuing the cover canvas. */
export function StudioStatement() {
  return (
    <section id="studio" className={styles.section} aria-labelledby="studio-title">
      <div className="page-grid">
        <ChapterLabel index={studio.index} label={studio.label} className={styles.label} />
        <h2 id="studio-title" className={cx(styles.statement, "type-display-l")} data-reveal="lines">
          {studio.statement}
        </h2>
        <div className={styles.body}>
          <p className="type-lead">{studio.body}</p>
          <ul className={styles.disciplines} aria-label="Disciplines">
            {studio.disciplines.map((d, i) => (
              <li key={d} className="type-label">
                <span className={styles.n}>{String(i + 1).padStart(2, "0")}</span>
                {d}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
