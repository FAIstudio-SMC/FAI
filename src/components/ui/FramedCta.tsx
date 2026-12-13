import { cx } from "@/lib/cx";

import styles from "./FramedCta.module.css";

interface FramedCtaProps {
  href: string;
  label: string;
  /** On walnut ("dark") or on ivory ("light"). */
  tone?: "dark" | "light";
  className?: string;
}

/**
 * "Begin a project", framed as a small drawing sheet: a hairline border with a cross at each
 * corner, as at the close of the floor plan (whose own copy is left as approved). On hover or
 * focus it fills with the brand gold (#c19a5b) from its foot, and the arrow lifts.
 */
export function FramedCta({ href, label, tone = "dark", className }: FramedCtaProps) {
  return (
    <a href={href} className={cx(styles.cta, className)} data-tone-cta={tone}>
      <span className={styles.frame} aria-hidden="true">
        <span className={styles.side} data-side="top" />
        <span className={styles.side} data-side="right" />
        <span className={styles.side} data-side="bottom" />
        <span className={styles.side} data-side="left" />
        <span className={styles.cross} data-corner="tl" />
        <span className={styles.cross} data-corner="tr" />
        <span className={styles.cross} data-corner="br" />
        <span className={styles.cross} data-corner="bl" />
      </span>
      <span>{label}</span>
      <svg className={styles.arrow} viewBox="0 0 12 12" aria-hidden="true" focusable="false">
        <path d="M2.5 9.5 9.5 2.5M3.9 2.5h5.6v5.6" />
      </svg>
    </a>
  );
}
