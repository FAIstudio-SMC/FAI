import { ArrowLink } from "@/components/ui/ArrowLink";
import { ChapterLabel } from "@/components/ui/ChapterLabel";
import { consultation } from "@/content/site";
import { cx } from "@/lib/cx";

import styles from "./Consultation.module.css";

/** Consultation and delivery: a typographic sequence on fine rules. */
export function Consultation() {
  return (
    <section id="consultation" className={styles.section} aria-labelledby="consultation-title">
      <div className={cx("page-grid", styles.grid)}>
        <ChapterLabel index={consultation.index} label={consultation.label} className={styles.label} />
        <h2 id="consultation-title" className={cx(styles.title, "type-display-l")} data-reveal="lines">
          {consultation.title}
        </h2>
        <p className={cx(styles.lead, "type-lead")}>{consultation.lead}</p>

        <ol className={styles.steps}>
          {consultation.steps.map((step) => (
            <li key={step.n} className={styles.step}>
              <span className={styles.rule} data-reveal="rule" aria-hidden="true" />
              <span className={cx(styles.n, "type-index")}>{step.n}</span>
              <h3 className={cx(styles.stepTitle, "type-display-s")}>{step.title}</h3>
              <p className={cx(styles.stepText, "type-body")}>{step.text}</p>
            </li>
          ))}
        </ol>

        <div className={styles.cta}>
          <ArrowLink href={consultation.link.href}>{consultation.link.label}</ArrowLink>
        </div>
      </div>
    </section>
  );
}
