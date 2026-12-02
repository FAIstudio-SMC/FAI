import { cx } from "@/lib/cx";

import styles from "./ChapterLabel.module.css";

interface ChapterLabelProps {
  index: string;
  label: string;
  className?: string;
}

/** Editorial chapter marker, e.g. "(02) — Architecture". */
export function ChapterLabel({ index, label, className }: ChapterLabelProps) {
  return (
    <p className={cx(styles.label, className)}>
      <span className={cx(styles.index, "type-index")}>({index})</span>
      <span className={styles.rule} aria-hidden="true" />
      <span className="type-label">{label}</span>
    </p>
  );
}
