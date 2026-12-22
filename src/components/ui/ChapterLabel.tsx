import { cx } from "@/lib/cx";

import styles from "./ChapterLabel.module.css";

interface ChapterLabelProps {
  label: string;
  className?: string;
}

/** A chapter's small eyebrow, e.g. "Furniture". Never numbered: the site is a visit, not an indexed book. */
export function ChapterLabel({ label, className }: ChapterLabelProps) {
  return <p className={cx(styles.label, "type-label", className)}>{label}</p>;
}
