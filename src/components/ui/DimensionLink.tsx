import type { AnchorHTMLAttributes, ReactNode } from "react";

import { cx } from "@/lib/cx";

import styles from "./DimensionLink.module.css";

interface DimensionLinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "children"> {
  href: string;
  children: ReactNode;
}

/**
 * A small capitals link with a fine diagonal arrow after it, standing on a hairline underline (so it
 * reads as a link, as in the studio's poster). On hover or focus a bronze dimension line, ticked at
 * both ends, is ruled over the underline as if measuring the word on the drawing; the word warms to
 * bronze and the arrow lifts towards its point. Used by the studio statement's disciplines and the
 * whole-design spread.
 */
export function DimensionLink({ href, children, className, ...rest }: DimensionLinkProps) {
  return (
    <a href={href} className={cx(styles.link, "type-label", className)} {...rest}>
      <span className={styles.label}>{children}</span>
      <svg className={styles.arrow} viewBox="0 0 12 12" aria-hidden="true" focusable="false">
        <path d="M2.5 9.5 9.5 2.5M3.9 2.5h5.6v5.6" />
      </svg>
    </a>
  );
}
