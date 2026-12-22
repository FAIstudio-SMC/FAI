import type { AnchorHTMLAttributes } from "react";

import { cx } from "@/lib/cx";

import styles from "./RaceLink.module.css";

/**
 * "Begin a project" on the homepage (2026-12-21): the words in the logo's gold, led by two chevrons.
 * Pointed at or focused, the chevrons race off to the right and vanish while the words turn over
 * (the header's roll, kept in GT America capitals); let go, the chevrons come back in from the left
 * rather than running backwards. CSS only.
 */
export function RaceLink({ label, className, ...rest }: { label: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a {...rest} className={cx(styles.link, className)}>
      <span className={styles.chevrons} aria-hidden="true">
        {[0, 1].map((i) => (
          <span key={i} className={styles.run} data-chevron={i}>
            <svg className={styles.chevron} viewBox="0 0 6 10" focusable="false">
              <path d="M1 1l4 4-4 4" />
            </svg>
          </span>
        ))}
      </span>
      <span className={styles.roll}>
        <span className={styles.face}>{label}</span>
        <span className={styles.face} aria-hidden="true">
          {label}
        </span>
      </span>
    </a>
  );
}
